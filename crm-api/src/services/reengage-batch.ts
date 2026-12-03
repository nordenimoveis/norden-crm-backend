import { and, eq, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { db } from '../db/client.js';
import { leads } from '../db/schema.js';
import { env } from '../config.js';
import { forwardToAi } from './ai.js';
import { logEvent } from './timeline.js';

/**
 * Rotina (semanal) de RETOMADA com rascunho da IA.
 *
 * Seleciona os leads que valem reaquecer e pede à IA um rascunho de retomada
 * (resumo + temperatura + mensagem), que vira nota privada + sugestão no CRM para
 * o corretor DONO revisar e enviar. Nunca envia nada ao cliente sozinha.
 *
 * Dois grupos (decididos com o usuário):
 *   1. Não respondeu a régua  → terminou em "Lead Frio" sem nunca responder.
 *   2. Esfriou em atendimento → respondeu, mas está sem resposta há +3 dias.
 *
 * Dedup: não gera outro rascunho para o mesmo lead dentro de COOLDOWN_DAYS.
 */

/** Dias sem resposta para considerar a conversa "esfriada" (grupo 2). */
const COOLED_DAYS = 3;
/** Janela em que não repetimos o rascunho de retomada do mesmo lead. */
const COOLDOWN_DAYS = 14;
/** Teto de leads por execução (controla custo de IA e volume de revisão). */
const DEFAULT_LIMIT = 40;
/** Origens que passam pela régua (grupo 1 só faz sentido para elas). */
const CAMPAIGN_SOURCES = ['META_ADS', 'INSTAGRAM', 'SITE'] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReengageRunResult {
  /** Candidatos encontrados em cada grupo (antes do teto). */
  group1: number;
  group2: number;
  /** Rascunhos efetivamente pedidos à IA. */
  queued: number;
  /** Leads que falharam ao enfileirar. */
  skipped: number;
  /** Desligado por falta do webhook de IA. */
  disabled?: boolean;
}

/**
 * Executa a rotina. `now` é injetável para os testes. `limit` limita o lote.
 */
export async function runReengageBatch(
  now: Date = new Date(),
  log: (m: string) => void = () => undefined,
  limit: number = DEFAULT_LIMIT,
  /** true = ignora a trava de 14 dias (refaz rascunhos já gerados, ex.: após ajustar o prompt). */
  force: boolean = false,
): Promise<ReengageRunResult> {
  // Sem o webhook de IA não há como gerar rascunho — não marca nada.
  if (!env().N8N_AI_WEBHOOK_URL) {
    return { group1: 0, group2: 0, queued: 0, skipped: 0, disabled: true };
  }

  const cooledBefore = new Date(now.getTime() - COOLED_DAYS * DAY_MS);
  const cooldownBefore = new Date(now.getTime() - COOLDOWN_DAYS * DAY_MS);

  // Trava de dedup (pulada quando force=true).
  const freshDraft = force ? undefined : or(isNull(leads.reengageDraftAt), lt(leads.reengageDraftAt, cooldownBefore));

  // Comum aos dois grupos: tem dono, tem conversa, não está perdido e (salvo force)
  // não teve rascunho de retomada recente.
  const common = and(
    isNotNull(leads.brokerId),
    isNotNull(leads.chatwootConversationId),
    isNull(leads.lostAt),
    freshDraft,
  );

  // Grupo 1 — terminou a régua sem responder (Lead Frio, nunca respondeu).
  const group1 = await db
    .select({ id: leads.id })
    .from(leads)
    .where(and(common, eq(leads.stage, 'LEAD_FRIO'), isNull(leads.lastInboundAt), inArray(leads.source, [...CAMPAIGN_SOURCES])))
    .limit(limit);

  // Grupo 2 — estava em contato e esfriou (respondeu, mas sem resposta há +3 dias).
  const group2 = await db
    .select({ id: leads.id })
    .from(leads)
    .where(and(common, isNotNull(leads.lastInboundAt), lt(leads.lastInboundAt, cooledBefore), inArray(leads.stage, ['AGUARDANDO_RESPOSTA', 'EM_ATENDIMENTO'])))
    .limit(limit);

  // Une, remove repetidos entre grupos e aplica o teto total.
  const ids = Array.from(new Set([...group1.map((r) => r.id), ...group2.map((r) => r.id)])).slice(0, limit);

  let queued = 0;
  let skipped = 0;
  for (const id of ids) {
    try {
      await forwardToAi(id, 'retomada');
      await db.update(leads).set({ reengageDraftAt: now }).where(eq(leads.id, id));
      await logEvent(db, id, 'reengage.queued', { via: 'rotina_semanal' });
      queued++;
    } catch (err) {
      skipped++;
      log(`Retomada: falha ao gerar rascunho do lead ${id}: ${String(err)}`);
    }
  }

  return { group1: group1.length, group2: group2.length, queued, skipped };
}
