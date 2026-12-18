import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { leads, users } from '../db/schema.js';
import { bus } from '../lib/events.js';
import { badRequest } from '../lib/errors.js';
import { buildBrokerMatcher } from './broker-match.js';
import { logEvent } from './timeline.js';

/**
 * Atribuição de donos a partir de uma EXPORTAÇÃO do Imobzi ("Gerenciado por").
 * O arquivo traz o nome do responsável e, abaixo, "Nome";"Email" dos contatos dele.
 * Casamos cada contato pelo e-mail com o lead do CRM e preenchemos o corretor.
 *
 * Formato esperado (export do Imobzi):
 *   "Total"
 *   "206"
 *   Carolina Kerber            <- responsável (linha antes do cabeçalho)
 *   "Nome";"Email"
 *   "Fulano";"fulano@x.com"
 *   ...
 */
export interface OwnerCsvResult {
  /** Nome do responsável lido do arquivo. */
  manager: string | null;
  /** Corretor do CRM resolvido (de-para por nome/e-mail). */
  brokerName: string | null;
  /** O responsável do arquivo não casou com nenhum corretor do CRM. */
  unmatchedManager: boolean;
  /** Linhas de contato no arquivo. */
  rows: number;
  withEmail: number;
  blankEmail: number;
  /** Casaram com um lead da base (por e-mail). */
  matched: number;
  /** E-mails do arquivo que não existem na base. */
  notFound: number;
  /** Já eram desse corretor. */
  alreadySame: number;
  /** Já tinham OUTRO corretor (mantidos, salvo overwrite). */
  divergent: number;
  /** Receberam o corretor nesta execução (0 em dryRun). */
  assigned: number;
  /** Correções de nome de ALTA confiança (placeholder + e-mail nome.sobrenome). */
  nameSuggestions: { leadId: string; oldName: string; newName: string }[];
  /** Nomes corrigidos nesta execução (0 se não aplicado). */
  namesApplied: number;
}

const PLACEHOLDER_TOKENS = /^(naoinformado|nao|informado|nd|n|sn|x|s\/n)$/;
/** Palavras no e-mail que não são sobrenome. */
const NON_SURNAME = new Set([
  'contabil', 'adv', 'advogado', 'info', 'contato', 'imoveis', 'imovel', 'oficial', 'corretor',
  'arq', 'dr', 'dra', 'eng', 'prof', 'atendimento', 'financeiro', 'comercial', 'vendas', 'adm', 'imob',
]);

function norm(s: string): string {
  return s.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
}
function title(s: string): string {
  return s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
function hasVowel(s: string): boolean {
  return /[aeiouy]/.test(s);
}

/** Nome é placeholder? (só 1 token, ou o último token é "Naoinformado"/"N/d"/etc.) */
function isPlaceholderName(name: string): boolean {
  const n = norm(name);
  if (/n\/d/.test(n)) return true;
  const toks = n.split(/\s+/).filter(Boolean);
  if (toks.length <= 1) return true;
  return PLACEHOLDER_TOKENS.test(toks[toks.length - 1] ?? '');
}

/**
 * Sugere um nome só quando é SEGURO: o nome atual é placeholder e o e-mail tem
 * formato "primeiro.sobrenome" (separado por . _ -) cujo PRIMEIRO token bate com
 * o primeiro nome atual, e o sobrenome tem vogal (evita "Bgn", "Gsf").
 */
function suggestName(currentName: string, email: string): string | null {
  if (!isPlaceholderName(currentName)) return null;
  const first = norm(currentName).split(/\s+/).filter(Boolean)[0];
  if (!first) return null;
  const local = email.split('@')[0] ?? '';
  const toks = norm(local).split(/[._\-]+/).map((t) => t.replace(/[0-9]/g, '')).filter((t) => /^[a-z]{2,}$/.test(t));
  if (toks.length >= 2 && toks[0] === first && !NON_SURNAME.has(toks[1]!) && hasVowel(toks[1]!)) {
    return `${title(first)} ${title(toks[1]!)}`;
  }
  return null;
}

function unquote(s: string): string {
  return s.trim().replace(/^"([\s\S]*)"$/, '$1').trim();
}

/** Extrai o responsável e as linhas (nome + e-mails) do CSV exportado. */
function parseOwnerCsv(csv: string): { manager: string | null; rows: { name: string; emails: string[] }[] } {
  const lines = csv.split(/\r?\n/);
  const cells = (line: string) => line.split(';').map(unquote);

  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const c = cells(lines[i] ?? '');
    if (c.length >= 2 && /^nome$/i.test(c[0] ?? '') && /e-?mail/i.test(c[1] ?? '')) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) return { manager: null, rows: [] };

  // Responsável = 1ª célula da linha não-vazia mais próxima acima do cabeçalho
  // que não seja "Total" nem um número. (Usa a célula p/ tolerar ";" no fim.)
  let manager: string | null = null;
  for (let i = headerIdx - 1; i >= 0; i--) {
    const raw = cells(lines[i] ?? '')[0] ?? '';
    if (!raw) continue;
    if (/^total$/i.test(raw) || /^\d+$/.test(raw)) continue;
    manager = raw;
    break;
  }

  const rows: { name: string; emails: string[] }[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) continue;
    const c = cells(line);
    const name = c[0] ?? '';
    const emails = (c[1] ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@'));
    rows.push({ name, emails });
  }
  return { manager, rows };
}

export async function assignOwnersFromCsv(
  csv: string,
  opts: { dryRun?: boolean; overwrite?: boolean; applyNames?: boolean } = {},
): Promise<OwnerCsvResult> {
  const dryRun = opts.dryRun ?? false;
  const overwrite = opts.overwrite ?? false;
  const applyNames = opts.applyNames ?? false;

  const { manager, rows } = parseOwnerCsv(csv);
  const r: OwnerCsvResult = {
    manager, brokerName: null, unmatchedManager: false, rows: rows.length,
    withEmail: 0, blankEmail: 0, matched: 0, notFound: 0, alreadySame: 0, divergent: 0, assigned: 0,
    nameSuggestions: [], namesApplied: 0,
  };
  if (!manager) throw badRequest('Não encontrei o responsável no arquivo (a linha antes de "Nome;Email").');
  if (rows.length === 0) throw badRequest('Não encontrei linhas de contato no arquivo.');

  const crmUsers = await db.select({ id: users.id, name: users.name, email: users.email }).from(users);
  const brokerId = buildBrokerMatcher(crmUsers)(manager, null);
  if (!brokerId) {
    r.unmatchedManager = true;
    return r; // responsável do arquivo não bate com nenhum corretor do CRM
  }
  r.brokerName = crmUsers.find((u) => u.id === brokerId)?.name ?? null;

  // Índice e-mail -> lead (primeiro vence).
  const leadRows = await db.select({ id: leads.id, name: leads.name, email: leads.email, brokerId: leads.brokerId }).from(leads);
  const byEmail = new Map<string, { id: string; name: string; brokerId: string | null }>();
  for (const l of leadRows) {
    if (l.email && !byEmail.has(l.email)) byEmail.set(l.email, { id: l.id, name: l.name, brokerId: l.brokerId });
  }

  const toAssign: string[] = [];
  const nameFix = new Map<string, { leadId: string; oldName: string; newName: string }>();
  for (const row of rows) {
    if (row.emails.length === 0) { r.blankEmail++; continue; }
    r.withEmail++;
    let lead: { id: string; name: string; brokerId: string | null } | undefined;
    let matchedEmail = '';
    for (const e of row.emails) {
      const hit = byEmail.get(e);
      if (hit) { lead = hit; matchedEmail = e; break; }
    }
    if (!lead) { r.notFound++; continue; }
    r.matched++;

    // Atribuição de dono.
    if (lead.brokerId === brokerId) r.alreadySame++;
    else if (lead.brokerId && !overwrite) r.divergent++;
    else toAssign.push(lead.id);

    // Correção de nome (alta confiança), independente do dono.
    if (!nameFix.has(lead.id)) {
      const newName = suggestName(lead.name, matchedEmail);
      if (newName && newName.toLowerCase() !== lead.name.trim().toLowerCase()) {
        nameFix.set(lead.id, { leadId: lead.id, oldName: lead.name, newName });
      }
    }
  }
  r.nameSuggestions = [...nameFix.values()];

  if (!dryRun) {
    const applyNameList = applyNames ? r.nameSuggestions : [];
    if (toAssign.length > 0 || applyNameList.length > 0) {
      await db.transaction(async (tx) => {
        for (const id of toAssign) {
          await tx.update(leads).set({ brokerId, updatedAt: new Date() }).where(eq(leads.id, id));
          await logEvent(tx, id, 'lead.assigned', { brokerId, brokerName: r.brokerName, via: 'imobzi-csv' });
        }
        for (const s of applyNameList) {
          await tx.update(leads).set({ name: s.newName, updatedAt: new Date() }).where(eq(leads.id, s.leadId));
          await logEvent(tx, s.leadId, 'lead.renamed', { from: s.oldName, to: s.newName, via: 'imobzi-csv' });
        }
      });
      for (const id of toAssign) bus.publish({ type: 'lead.updated', leadId: id, brokerId });
      for (const s of applyNameList) bus.publish({ type: 'lead.updated', leadId: s.leadId, brokerId: null });
    }
    r.assigned = toAssign.length;
    r.namesApplied = applyNameList.length;
  }
  return r;
}
