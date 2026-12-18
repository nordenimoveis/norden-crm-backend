import { eq } from 'drizzle-orm';
import { env } from '../config.js';
import { db } from '../db/client.js';
import { leads, users, type Lead } from '../db/schema.js';
import {
  contactConvertedAt,
  contactEmail,
  contactName,
  contactPhone,
  dealContactEmail,
  dealContactPhone,
  dealConvertedAt,
  dealEmpreendimento,
  dealOwnerEmail,
  dealValueReais,
  fetchImobziContacts,
  fetchImobziDeals,
  isOwner,
  type ImobziDeal,
} from '../lib/imobzi-api.js';
import { ingestLead } from './leads.js';

/** Tag aplicada aos contatos que são proprietários/locadores. */
export const TAG_PROPRIETARIO = 'Proprietário';

export interface ImobziImportResult {
  pages: number;
  scanned: number;
  created: number;
  duplicate: number;
  semContato: number;
  owners: number;
  errors: number;
  done: boolean;
}

/**
 * Importa os Contatos do Imobzi como leads "Base Antiga" (sem régua, sem roleta,
 * fora do Kanban por padrão). Deduplica por telefone (via ingestLead). Repetível:
 * rodar de novo só traz os novos. Proprietários recebem a tag "Proprietário".
 *
 * - `dryRun`: não grava nada, só conta (útil para ver o total antes).
 * - `max`: limita quantos contatos processar (para importar em lotes).
 */
export async function importImobziContacts(opts: { max?: number; dryRun?: boolean } = {}): Promise<ImobziImportResult> {
  if (!env().IMOBZI_API_SECRET) {
    throw new Error('Importação do Imobzi desligada: defina IMOBZI_API_SECRET.');
  }
  const max = opts.max ?? Number.POSITIVE_INFINITY;
  const dryRun = opts.dryRun ?? false;
  const r: ImobziImportResult = { pages: 0, scanned: 0, created: 0, duplicate: 0, semContato: 0, owners: 0, errors: 0, done: false };

  let cursor: string | null = null;
  // Proteção contra laço infinito (1000 páginas cobrem dezenas de milhares de contatos).
  for (let guard = 0; guard < 1000; guard++) {
    const page = await fetchImobziContacts(cursor);
    r.pages++;

    for (const c of page.contacts) {
      if (r.scanned >= max) return r; // atingiu o lote; done=false (ainda há mais)
      r.scanned++;

      const phone = contactPhone(c);
      const email = contactEmail(c);
      if (!phone && !email) {
        r.semContato++;
        continue;
      }
      const owner = isOwner(c);
      if (dryRun) {
        if (owner) r.owners++;
        continue;
      }

      try {
        const { lead, created } = await ingestLead({
          name: contactName(c),
          phone,
          email,
          source: 'BASE_ANTIGA',
          externalId: c.contact_id != null ? String(c.contact_id) : c.code != null ? String(c.code) : null,
          campaign: c.media_source ?? undefined,
          notes: c.media_source ? `Importado do Imobzi · origem: ${c.media_source}` : 'Importado do Imobzi',
          skipCadence: true,
        });
        if (created) r.created++;
        else r.duplicate++;

        // Enriquecimento idempotente: data de conversão (quando entrou no Imobzi) e
        // etiqueta de proprietário. Só preenche a data se ainda estiver vazia.
        const patch: Record<string, unknown> = {};
        const convertedAt = contactConvertedAt(c);
        if (convertedAt && !lead.convertedAt) patch.convertedAt = convertedAt;
        if (owner) {
          if (created) r.owners++;
          const tags = Array.from(new Set([...(lead.tags ?? []), TAG_PROPRIETARIO]));
          patch.tags = tags;
        }
        if (Object.keys(patch).length > 0) {
          await db.update(leads).set(patch).where(eq(leads.id, lead.id));
        }
      } catch {
        r.errors++;
      }
    }

    cursor = page.cursor;
    if (!cursor) {
      r.done = true;
      break;
    }
  }

  return r;
}

/* ------------------------------------------------------------------ */
/* Importação de Negócios (deals) — funil do Imobzi                    */
/* ------------------------------------------------------------------ */

export interface ImobziDealsImportResult {
  pages: number;
  scanned: number;
  /** Negócios sem telefone nem e-mail (não dá para casar/criar lead). */
  semContato: number;
  /** Leads criados a partir de um negócio (contato ainda não estava na base). */
  created: number;
  /** Negócios que casaram com um lead já existente. */
  matched: number;
  /** Leads que receberam algum dado novo (imóvel, valor, data ou responsável). */
  enriched: number;
  /** Negócios cujo responsável (e-mail) foi mapeado para um corretor do CRM. */
  withBroker: number;
  errors: number;
  done: boolean;
}

/**
 * Monta o texto de nota de um negócio, para ir no campo `notes` na criação.
 */
function dealNote(d: ImobziDeal, empreendimento: string | null, valor: number | null): string {
  const partes = ['Negócio Imobzi'];
  if (empreendimento) partes.push(`imóvel: ${empreendimento}`);
  if (d.stage_name) partes.push(`etapa: ${d.stage_name}`);
  if (valor) partes.push(`valor: R$ ${valor.toLocaleString('pt-BR')}`);
  return partes.join(' · ');
}

/**
 * Importa os Negócios (deals) do Imobzi, enriquecendo a base de leads com os dados
 * ricos do funil antigo: **imóvel/empreendimento** (do título), **valor**,
 * **data de conversão** (criação do negócio), **responsável** (corretor, via e-mail)
 * e a **etapa** do Imobzi (guardada na nota).
 *
 * Mantém os leads como "Base Antiga" (fora do Kanban/roleta, sem régua) — o negócio
 * do Imobzi é histórico; o gestor promove manualmente o que quiser trabalhar.
 *
 * Deduplica por telefone (via ingestLead) e é repetível: rodar de novo só completa
 * o que falta e atualiza valor/responsável para o negócio mais valioso encontrado.
 *
 * - `dryRun`: não grava nada, só conta.
 * - `max`: limita quantos negócios processar (para importar em lotes).
 */
export async function importImobziDeals(opts: { max?: number; dryRun?: boolean } = {}): Promise<ImobziDealsImportResult> {
  if (!env().IMOBZI_API_SECRET) {
    throw new Error('Importação do Imobzi desligada: defina IMOBZI_API_SECRET.');
  }
  const max = opts.max ?? Number.POSITIVE_INFINITY;
  const dryRun = opts.dryRun ?? false;
  const r: ImobziDealsImportResult = { pages: 0, scanned: 0, semContato: 0, created: 0, matched: 0, enriched: 0, withBroker: 0, errors: 0, done: false };

  // De-para e-mail do responsável → corretor do CRM (uma vez só).
  const brokerByEmail = new Map<string, string>();
  for (const u of await db.select({ id: users.id, email: users.email }).from(users)) {
    if (u.email) brokerByEmail.set(u.email.trim().toLowerCase(), u.id);
  }

  let cursor: string | null = null;
  for (let guard = 0; guard < 1000; guard++) {
    const page = await fetchImobziDeals(cursor);
    r.pages++;

    for (const d of page.deals) {
      if (r.scanned >= max) return r; // atingiu o lote; done=false
      r.scanned++;

      const phone = dealContactPhone(d);
      const email = dealContactEmail(d);
      if (!phone && !email) {
        r.semContato++;
        continue;
      }
      if (dryRun) continue;

      const empreendimento = dealEmpreendimento(d.title);
      const valor = dealValueReais(d);
      const convertedAt = dealConvertedAt(d);
      const brokerEmail = dealOwnerEmail(d);
      const brokerId = brokerEmail ? brokerByEmail.get(brokerEmail) ?? null : null;
      const contactCode = d.contact?.code != null ? String(d.contact.code) : d.code != null ? String(d.code) : null;

      try {
        const { lead, created } = await ingestLead({
          name: (d.contact?.name || '').trim() || 'Contato Imobzi',
          phone,
          email,
          source: 'BASE_ANTIGA',
          externalId: contactCode,
          interest: empreendimento ?? undefined,
          notes: dealNote(d, empreendimento, valor),
          skipCadence: true,
        });
        if (created) r.created++;
        else r.matched++;

        // Enriquecimento idempotente dos dados do negócio.
        const patch: Partial<Lead> = {};
        if (empreendimento && !lead.interest) patch.interest = empreendimento;
        if (convertedAt && !lead.convertedAt) patch.convertedAt = convertedAt;
        // Valor: guarda o negócio mais valioso ligado ao lead.
        if (valor != null && (lead.dealValue == null || valor > lead.dealValue)) patch.dealValue = valor;
        // Responsável: só preenche se o lead ainda não tem corretor.
        if (brokerId && !lead.brokerId) patch.brokerId = brokerId;
        if (brokerId) r.withBroker++;

        if (Object.keys(patch).length > 0) {
          await db.update(leads).set(patch).where(eq(leads.id, lead.id));
          r.enriched++;
        }
      } catch {
        r.errors++;
      }
    }

    cursor = page.cursor;
    if (!cursor) {
      r.done = true;
      break;
    }
  }

  return r;
}

/**
 * Atualização completa da base do Imobzi: primeiro os Contatos (traz todos os leads
 * com origem + data de conversão), depois os Negócios (enriquece com imóvel, valor,
 * responsável e etapa). Idempotente — é o caminho recomendado para "atualizar a base".
 */
export async function importImobziFull(opts: { dryRun?: boolean } = {}): Promise<{
  contacts: ImobziImportResult;
  deals: ImobziDealsImportResult;
}> {
  const contacts = await importImobziContacts({ dryRun: opts.dryRun });
  const deals = await importImobziDeals({ dryRun: opts.dryRun });
  return { contacts, deals };
}
