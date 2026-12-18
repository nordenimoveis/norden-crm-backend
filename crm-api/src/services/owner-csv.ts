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

export async function assignOwnersFromCsv(csv: string, opts: { dryRun?: boolean; overwrite?: boolean } = {}): Promise<OwnerCsvResult> {
  const dryRun = opts.dryRun ?? false;
  const overwrite = opts.overwrite ?? false;

  const { manager, rows } = parseOwnerCsv(csv);
  const r: OwnerCsvResult = {
    manager, brokerName: null, unmatchedManager: false, rows: rows.length,
    withEmail: 0, blankEmail: 0, matched: 0, notFound: 0, alreadySame: 0, divergent: 0, assigned: 0,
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
  const leadRows = await db.select({ id: leads.id, email: leads.email, brokerId: leads.brokerId }).from(leads);
  const byEmail = new Map<string, { id: string; brokerId: string | null }>();
  for (const l of leadRows) {
    if (l.email && !byEmail.has(l.email)) byEmail.set(l.email, { id: l.id, brokerId: l.brokerId });
  }

  const toAssign: string[] = [];
  for (const row of rows) {
    if (row.emails.length === 0) { r.blankEmail++; continue; }
    r.withEmail++;
    let lead: { id: string; brokerId: string | null } | undefined;
    for (const e of row.emails) {
      const hit = byEmail.get(e);
      if (hit) { lead = hit; break; }
    }
    if (!lead) { r.notFound++; continue; }
    r.matched++;
    if (lead.brokerId === brokerId) { r.alreadySame++; continue; }
    if (lead.brokerId && !overwrite) { r.divergent++; continue; }
    toAssign.push(lead.id);
  }

  if (!dryRun && toAssign.length > 0) {
    await db.transaction(async (tx) => {
      for (const id of toAssign) {
        await tx.update(leads).set({ brokerId, updatedAt: new Date() }).where(eq(leads.id, id));
        await logEvent(tx, id, 'lead.assigned', { brokerId, brokerName: r.brokerName, via: 'imobzi-csv' });
      }
    });
    for (const id of toAssign) bus.publish({ type: 'lead.updated', leadId: id, brokerId });
  }
  r.assigned = toAssign.length;
  return r;
}
