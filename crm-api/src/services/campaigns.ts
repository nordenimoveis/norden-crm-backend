import { and, asc, desc, eq, inArray, isNotNull, lt, lte, ne, notInArray, sql } from 'drizzle-orm';
import { env } from '../config.js';
import { db } from '../db/client.js';
import {
  campaignRecipients,
  campaigns,
  leads,
  users,
  whatsappTemplates,
  type Campaign,
  type WhatsappTemplate,
} from '../db/schema.js';
import { nextBusinessTime } from '../lib/business-hours.js';
import { badRequest, notFound, HttpError } from '../lib/errors.js';
import { fetchApprovedTemplates } from '../lib/meta-templates.js';
import { buildContext, renderTemplate } from '../lib/template.js';
import { businessWindow } from './cadence.js';
import { CAMPAIGN_SHELLS, buildShellCampaign, shellByName } from './campaign-shells.js';
import { chatwoot } from './chatwoot.js';
import { brokerToken, ensureConversation, loadBroker } from './conversation.js';
import { logEvent } from './timeline.js';

const STUCK_AFTER_MS = 15 * 60 * 1000;

/* ------------------------------ Catálogo de templates ------------------------------ */

export function listTemplates(): Promise<WhatsappTemplate[]> {
  return db.select().from(whatsappTemplates).orderBy(asc(whatsappTemplates.name));
}

/**
 * Lista os "modelos coringa" de campanha (mensagem personalizável + imagem +
 * botões) com a disponibilidade: só ficam utilizáveis depois de aprovados na Meta
 * e sincronizados (aparecem em whatsappTemplates, ativos).
 */
export async function listCampaignShells(): Promise<
  { name: string; label: string; buttons: string[]; image: boolean; templateId: string | null; available: boolean }[]
> {
  const names = CAMPAIGN_SHELLS.map((s) => s.name);
  const rows = await db
    .select({ id: whatsappTemplates.id, name: whatsappTemplates.name, active: whatsappTemplates.active })
    .from(whatsappTemplates)
    .where(inArray(whatsappTemplates.name, names));
  const byName = new Map(rows.map((r) => [r.name, r]));
  return CAMPAIGN_SHELLS.map((s) => {
    const row = byName.get(s.name);
    return {
      name: s.name,
      label: s.label,
      buttons: s.buttons,
      image: s.image,
      templateId: row?.id ?? null,
      available: Boolean(row?.active),
    };
  });
}

export async function assertTemplate(id: string): Promise<WhatsappTemplate> {
  const [t] = await db.select().from(whatsappTemplates).where(eq(whatsappTemplates.id, id));
  if (!t || !t.active) throw badRequest('Template inválido ou inativo');
  return t;
}

export async function createTemplate(input: {
  name: string;
  preview: string;
  paramSources?: string[];
  language?: string;
  category?: string;
  headerFormat?: string | null;
  headerMediaUrl?: string | null;
}): Promise<WhatsappTemplate> {
  const name = input.name.trim();
  const preview = input.preview.trim();
  if (!name) throw badRequest('Informe o nome do template');
  if (!preview) throw badRequest('Informe o texto do template');
  const [row] = await db
    .insert(whatsappTemplates)
    .values({
      name,
      preview,
      paramSources: input.paramSources ?? [],
      language: input.language?.trim() || 'pt_BR',
      category: input.category?.trim() || 'MARKETING',
      headerFormat: input.headerFormat ?? null,
      headerMediaUrl: input.headerMediaUrl?.trim() || null,
    })
    .returning();
  return row!;
}

export async function updateTemplate(
  id: string,
  patch: {
    name?: string;
    preview?: string;
    paramSources?: string[];
    active?: boolean;
    headerMediaUrl?: string | null;
  },
): Promise<WhatsappTemplate> {
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name.trim();
  if (patch.preview !== undefined) set.preview = patch.preview.trim();
  if (patch.paramSources !== undefined) set.paramSources = patch.paramSources;
  if (patch.active !== undefined) set.active = patch.active;
  // URL do cabeçalho: string vazia limpa; a detecção do formato vem da sincronização com a Meta.
  if (patch.headerMediaUrl !== undefined) set.headerMediaUrl = patch.headerMediaUrl?.trim() || null;
  const [row] = await db.update(whatsappTemplates).set(set).where(eq(whatsappTemplates.id, id)).returning();
  if (!row) throw notFound('Template');
  return row;
}

export async function deleteTemplate(id: string): Promise<void> {
  const deleted = await db.delete(whatsappTemplates).where(eq(whatsappTemplates.id, id)).returning();
  if (deleted.length === 0) throw notFound('Template');
}

export interface SyncResult {
  imported: number;
  updated: number;
  total: number;
}

/**
 * Sincroniza o catálogo de templates de campanha com os APROVADOS na Meta.
 * Faz upsert por nome+idioma: cria os que faltam, atualiza texto/variáveis dos
 * existentes e os reativa. Não mexe em templates que não vieram da Meta.
 */
export async function syncCampaignTemplates(): Promise<SyncResult> {
  const approved = await fetchApprovedTemplates();
  let imported = 0;
  let updated = 0;

  for (const t of approved) {
    const [existing] = await db
      .select()
      .from(whatsappTemplates)
      .where(and(eq(whatsappTemplates.name, t.name), eq(whatsappTemplates.language, t.language)));

    if (existing) {
      await db
        .update(whatsappTemplates)
        .set({
          preview: t.preview,
          paramSources: t.paramSources,
          category: t.category,
          // Atualiza o formato do cabeçalho detectado na Meta, mas NÃO mexe na
          // headerMediaUrl — essa URL é configurada pelo gestor e a Meta não a devolve.
          headerFormat: t.headerFormat,
          active: true,
          updatedAt: new Date(),
        })
        .where(eq(whatsappTemplates.id, existing.id));
      updated++;
    } else {
      await db.insert(whatsappTemplates).values({
        name: t.name,
        language: t.language,
        category: t.category,
        preview: t.preview,
        paramSources: t.paramSources,
        headerFormat: t.headerFormat,
      });
      imported++;
    }
  }

  return { imported, updated, total: approved.length };
}

/* ------------------------------ Público (audiência) ------------------------------ */

export interface AudienceFilters {
  stages?: string[];
  temperatures?: string[];
  sources?: string[];
  /** Campanhas de origem do Meta Ads (leads.campaign). */
  campaigns?: string[];
  brokerId?: string | null;
  includeOld?: boolean;
  /** Período de ENTRADA (data de conversão; cai para criação). Datas 'YYYY-MM-DD'. */
  convertedFrom?: string;
  convertedTo?: string;
  /** Pular quem já recebeu (ou está na fila d)este modelo (pelo nome do template). */
  skipTemplateName?: string;
  /** Teto de destinatários desta campanha (lote menor). */
  limit?: number;
  /** Ordem ao aplicar o teto: mais antigos (padrão) ou mais novos. */
  order?: 'oldest' | 'newest';
}

/** Data efetiva de entrada do lead (conversão do Imobzi ou criação no CRM). */
const effDate = sql`coalesce(${leads.convertedAt}, ${leads.createdAt})`;

function audienceConditions(f: AudienceFilters) {
  const conds = [isNotNull(leads.phone)]; // WhatsApp exige telefone
  if (f.stages?.length) conds.push(inArray(leads.stage, f.stages));
  if (f.temperatures?.length) conds.push(inArray(leads.temperature, f.temperatures as never));
  if (f.sources?.length) conds.push(inArray(leads.source, f.sources as never));
  if (f.campaigns?.length) conds.push(inArray(leads.campaign, f.campaigns));
  if (f.brokerId) conds.push(eq(leads.brokerId, f.brokerId));
  const wantsOld = f.includeOld || f.sources?.includes('BASE_ANTIGA');
  if (!wantsOld) conds.push(ne(leads.source, 'BASE_ANTIGA'));
  // Período de entrada (string 'YYYY-MM-DD' com cast ::date — nada de Date no sql).
  if (f.convertedFrom) conds.push(sql`coalesce(${leads.convertedAt}, ${leads.createdAt}) >= ${f.convertedFrom}::date`);
  if (f.convertedTo) conds.push(sql`coalesce(${leads.convertedAt}, ${leads.createdAt}) < (${f.convertedTo}::date + interval '1 day')`);
  // Pular quem já recebeu / está na fila deste modelo (por nome do template).
  if (f.skipTemplateName) {
    const sent = db
      .select({ leadId: campaignRecipients.leadId })
      .from(campaignRecipients)
      .innerJoin(campaigns, eq(campaigns.id, campaignRecipients.campaignId))
      .where(and(eq(campaigns.templateName, f.skipTemplateName), inArray(campaignRecipients.status, ['PENDENTE', 'PROCESSANDO', 'ENVIADO'])));
    conds.push(notInArray(leads.id, sent));
  }
  return and(...conds);
}

export async function previewAudience(f: AudienceFilters): Promise<number> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(leads).where(audienceConditions(f));
  return Number(n);
}

/* ------------------------------ Campanhas ------------------------------ */

function view(c: Campaign) {
  return {
    id: c.id,
    name: c.name,
    templateName: c.templateName,
    templatePreview: c.templatePreview,
    headerFormat: c.headerFormat,
    headerMediaUrl: c.headerMediaUrl,
    status: c.status,
    scheduledFor: c.scheduledFor,
    total: c.total,
    sent: c.sent,
    failed: c.failed,
    createdAt: c.createdAt,
  };
}

export async function listCampaigns() {
  const rows = await db.select().from(campaigns).orderBy(desc(campaigns.createdAt)).limit(100);
  return rows.map(view);
}

export async function getCampaign(id: string) {
  const [c] = await db.select().from(campaigns).where(eq(campaigns.id, id));
  if (!c) throw notFound('Campanha');
  const [{ pending }] = await db
    .select({ pending: sql<number>`count(*) filter (where ${campaignRecipients.status} = 'PENDENTE')::int` })
    .from(campaignRecipients)
    .where(eq(campaignRecipients.campaignId, id));
  return { ...view(c), pending: Number(pending) };
}

export interface CampaignRecipientView {
  leadId: string;
  leadName: string;
  leadPhone: string | null;
  brokerName: string | null;
  status: string;
  error: string | null;
  sentAt: Date | null;
  /** O cliente respondeu depois do envio (virou atendimento). */
  responded: boolean;
}

/** Lista os destinatários de uma campanha, com status e se o cliente respondeu. */
export async function listCampaignRecipients(id: string): Promise<CampaignRecipientView[]> {
  const [c] = await db.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.id, id));
  if (!c) throw notFound('Campanha');

  const rows = await db
    .select({
      leadId: campaignRecipients.leadId,
      status: campaignRecipients.status,
      error: campaignRecipients.error,
      sentAt: campaignRecipients.sentAt,
      leadName: leads.name,
      leadPhone: leads.phone,
      lastInboundAt: leads.lastInboundAt,
      brokerName: users.name,
    })
    .from(campaignRecipients)
    .innerJoin(leads, eq(leads.id, campaignRecipients.leadId))
    .leftJoin(users, eq(users.id, leads.brokerId))
    .where(eq(campaignRecipients.campaignId, id))
    .orderBy(asc(leads.name))
    .limit(2000);

  return rows.map((r) => ({
    leadId: r.leadId,
    leadName: r.leadName,
    leadPhone: r.leadPhone,
    brokerName: r.brokerName ?? null,
    status: r.status,
    error: r.error,
    sentAt: r.sentAt,
    responded: Boolean(r.sentAt && r.lastInboundAt && r.lastInboundAt.getTime() >= r.sentAt.getTime()),
  }));
}

/** Cria a campanha como RASCUNHO, CONGELANDO o público no momento. */
export async function createCampaign(
  input: { name: string; templateId: string; filters: AudienceFilters; message?: string; imageUrl?: string },
  userId: string,
) {
  const name = input.name.trim();
  if (!name) throw badRequest('Informe o nome da campanha');
  const template = await assertTemplate(input.templateId);

  // Valores que vão para a campanha — por padrão, os do template fixo.
  let templatePreview = template.preview;
  let paramSources = template.paramSources;
  let headerFormat = template.headerFormat;
  let headerMediaUrl = template.headerMediaUrl;

  const shellDef = shellByName(template.name);
  if (shellDef) {
    // Modelo coringa: a mensagem ({{2}}) é por campanha; a imagem só nos modelos com imagem.
    const message = (input.message ?? '').trim();
    if (!message) throw badRequest('Escreva a mensagem da campanha.');
    const built = buildShellCampaign(message);
    paramSources = built.paramSources;
    templatePreview = built.preview;
    if (shellDef.image) {
      const image = (input.imageUrl ?? '').trim();
      if (!image) throw badRequest('Defina a imagem da campanha.');
      headerFormat = template.headerFormat ?? 'IMAGE';
      headerMediaUrl = image;
    } else {
      // Modelo de texto puro: sem cabeçalho de mídia.
      headerFormat = null;
      headerMediaUrl = null;
    }
  } else if (template.headerFormat && !template.headerMediaUrl) {
    // Template fixo com cabeçalho de mídia exige a URL configurada antes do disparo.
    throw badRequest(
      `O template "${template.name}" tem cabeçalho de ${template.headerFormat.toLowerCase()} e ainda não tem uma imagem/URL configurada. Defina a mídia do cabeçalho antes de criar a campanha.`,
    );
  }

  // Ordena por data de entrada para o teto pegar os mais antigos (ou mais novos).
  const ordered = db
    .select({ id: leads.id })
    .from(leads)
    .where(audienceConditions(input.filters))
    .orderBy(input.filters.order === 'newest' ? desc(effDate) : asc(effDate));
  const audience = input.filters.limit && input.filters.limit > 0 ? await ordered.limit(input.filters.limit) : await ordered;
  if (audience.length === 0) throw badRequest('Nenhum lead corresponde aos filtros (público vazio).');

  return db.transaction(async (tx) => {
    const [campaign] = await tx
      .insert(campaigns)
      .values({
        name,
        templateName: template.name,
        templatePreview,
        paramSources,
        headerFormat,
        headerMediaUrl,
        filters: input.filters as Record<string, unknown>,
        total: audience.length,
        createdBy: userId,
      })
      .returning();
    await tx
      .insert(campaignRecipients)
      .values(audience.map((a) => ({ campaignId: campaign!.id, leadId: a.id })));
    return view(campaign!);
  });
}

/** Coloca a campanha para enviar (agora) ou agenda para o futuro. */
export async function launchCampaign(id: string, scheduledFor?: Date | null) {
  const [c] = await db.select().from(campaigns).where(eq(campaigns.id, id));
  if (!c) throw notFound('Campanha');
  if (c.status !== 'RASCUNHO' && c.status !== 'AGENDADA') {
    throw new HttpError(409, 'A campanha já foi enviada ou cancelada.');
  }
  const now = new Date();
  const future = scheduledFor && scheduledFor.getTime() > now.getTime();
  const [row] = await db
    .update(campaigns)
    .set({
      status: future ? 'AGENDADA' : 'ENVIANDO',
      scheduledFor: future ? scheduledFor : null,
      updatedAt: now,
    })
    .where(eq(campaigns.id, id))
    .returning();
  return view(row!);
}

export async function cancelCampaign(id: string) {
  const [c] = await db.select().from(campaigns).where(eq(campaigns.id, id));
  if (!c) throw notFound('Campanha');
  if (c.status === 'CONCLUIDA' || c.status === 'CANCELADA') return view(c);
  const [row] = await db
    .update(campaigns)
    .set({ status: 'CANCELADA', updatedAt: new Date() })
    .where(eq(campaigns.id, id))
    .returning();
  return view(row!);
}

export async function deleteCampaign(id: string): Promise<void> {
  const [c] = await db.select().from(campaigns).where(eq(campaigns.id, id));
  if (!c) throw notFound('Campanha');
  if (c.status === 'ENVIANDO') throw new HttpError(409, 'Cancele a campanha antes de excluí-la.');
  // Apaga os destinatários explicitamente (não depende do ON DELETE CASCADE do banco).
  await db.transaction(async (tx) => {
    await tx.delete(campaignRecipients).where(eq(campaignRecipients.campaignId, id));
    await tx.delete(campaigns).where(eq(campaigns.id, id));
  });
}

/* ------------------------------ Executor (n8n) ------------------------------ */

export interface CampaignRunResult {
  processed: number;
  sent: number;
  simulated: number;
  failed: number;
  skipped: number;
}

/**
 * Envia um lote de disparos pendentes. Chamado pelo n8n periodicamente.
 * Respeita o horário comercial, o modo simulado e um teto por execução.
 */
export async function runDueCampaigns(limit = env().CAMPAIGN_BATCH_SIZE, now = new Date()): Promise<CampaignRunResult> {
  const result: CampaignRunResult = { processed: 0, sent: 0, simulated: 0, failed: 0, skipped: 0 };

  // Promove campanhas agendadas cuja hora chegou.
  await db
    .update(campaigns)
    .set({ status: 'ENVIANDO', scheduledFor: null, updatedAt: now })
    .where(and(eq(campaigns.status, 'AGENDADA'), lte(campaigns.scheduledFor, now)));

  // Fora do horário comercial: não dispara marketing agora.
  if (nextBusinessTime(now, businessWindow()).getTime() !== now.getTime()) {
    return result;
  }

  // Recupera destinatários presos.
  await db
    .update(campaignRecipients)
    .set({ status: 'PENDENTE', claimedAt: null })
    .where(and(eq(campaignRecipients.status, 'PROCESSANDO'), lt(campaignRecipients.claimedAt, new Date(now.getTime() - STUCK_AFTER_MS))));

  const sending = await db.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.status, 'ENVIANDO'));
  if (sending.length === 0) return result;
  const sendingIds = sending.map((c) => c.id);

  const claimed = await db.transaction(async (tx) => {
    const due = await tx
      .select({ id: campaignRecipients.id })
      .from(campaignRecipients)
      .where(and(eq(campaignRecipients.status, 'PENDENTE'), inArray(campaignRecipients.campaignId, sendingIds)))
      .limit(limit)
      .for('update', { skipLocked: true });
    if (!due.length) return [] as { id: string }[];
    await tx
      .update(campaignRecipients)
      .set({ status: 'PROCESSANDO', claimedAt: now })
      .where(inArray(campaignRecipients.id, due.map((d) => d.id)));
    return due;
  });

  const dryRun = !env().CAMPAIGN_SEND_ENABLED;
  const touched = new Set<string>();

  for (const { id } of claimed) {
    result.processed++;
    const [rec] = await db.select().from(campaignRecipients).where(eq(campaignRecipients.id, id));
    if (!rec) continue;
    touched.add(rec.campaignId);
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, rec.campaignId));
    const [lead] = await db.select().from(leads).where(eq(leads.id, rec.leadId));
    if (!campaign || !lead) {
      await db.update(campaignRecipients).set({ status: 'FALHOU', error: 'lead/campanha ausente', claimedAt: null }).where(eq(campaignRecipients.id, id));
      result.failed++;
      continue;
    }

    try {
      const broker = await loadBroker(lead.brokerId);
      const ctx = buildContext(lead, broker);
      const params = campaign.paramSources.map((s) => renderTemplate(s, ctx));
      if (!dryRun) {
        const conversationId = await ensureConversation(lead, broker);
        await chatwoot().sendTemplate(
          conversationId,
          {
            name: campaign.templateName,
            params,
            headerFormat: campaign.headerFormat,
            headerMediaUrl: campaign.headerMediaUrl,
          },
          renderTemplate(campaign.templatePreview, ctx),
          brokerToken(broker),
        );
      }
      await db.transaction(async (tx) => {
        await tx.update(campaignRecipients).set({ status: 'ENVIADO', sentAt: now, claimedAt: null, error: dryRun ? 'simulado' : null }).where(eq(campaignRecipients.id, id));
        await tx.update(campaigns).set({ sent: sql`${campaigns.sent} + 1`, updatedAt: now }).where(eq(campaigns.id, campaign.id));
        await logEvent(tx, lead.id, dryRun ? 'campaign.simulated' : 'campaign.sent', { campaignId: campaign.id, name: campaign.name });
      });
      dryRun ? result.simulated++ : result.sent++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await db.transaction(async (tx) => {
        await tx.update(campaignRecipients).set({ status: 'FALHOU', error: message.slice(0, 500), claimedAt: null }).where(eq(campaignRecipients.id, id));
        await tx.update(campaigns).set({ failed: sql`${campaigns.failed} + 1`, updatedAt: now }).where(eq(campaigns.id, campaign.id));
      });
      result.failed++;
    }
  }

  // Fecha campanhas sem pendências.
  for (const campaignId of touched) {
    const [{ remaining }] = await db
      .select({ remaining: sql<number>`count(*) filter (where ${campaignRecipients.status} in ('PENDENTE','PROCESSANDO'))::int` })
      .from(campaignRecipients)
      .where(eq(campaignRecipients.campaignId, campaignId));
    if (Number(remaining) === 0) {
      await db.update(campaigns).set({ status: 'CONCLUIDA', updatedAt: now }).where(and(eq(campaigns.id, campaignId), eq(campaigns.status, 'ENVIANDO')));
    }
  }

  return result;
}
