/**
 * De-para do responsável do Imobzi → corretor do CRM, tolerante a diferenças de
 * cadastro. Casa nesta ordem:
 *   1. e-mail (minúsculas) igual;
 *   2. nome completo igual (sem acento/caixa);
 *   3. primeiro nome igual, desde que seja único entre os usuários do CRM.
 *
 * Motivo: no Imobzi o nome pode divergir (ex.: "Terence Alan" x "Terence Plentz")
 * e o e-mail do corretor pode ser outro — mas o primeiro nome costuma bastar
 * quando há poucos corretores.
 */
export interface BrokerUser {
  id: string;
  name: string;
  email: string;
}

function normName(s?: string | null): string {
  return (s ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

function firstName(s?: string | null): string {
  return normName(s).split(/\s+/).filter(Boolean)[0] ?? '';
}

export type BrokerMatcher = (name?: string | null, email?: string | null) => string | null;

/** Constrói o matcher a partir dos usuários do CRM (uma vez por execução). */
export function buildBrokerMatcher(crmUsers: BrokerUser[]): BrokerMatcher {
  const byEmail = new Map<string, string>();
  const byFull = new Map<string, string>();
  const byFirst = new Map<string, string>();
  const firstCount = new Map<string, number>();

  for (const u of crmUsers) {
    const email = u.email?.trim().toLowerCase();
    if (email) byEmail.set(email, u.id);
    const full = normName(u.name);
    if (full) byFull.set(full, u.id);
    const f = firstName(u.name);
    if (f) {
      firstCount.set(f, (firstCount.get(f) ?? 0) + 1);
      byFirst.set(f, u.id);
    }
  }

  return (name?: string | null, email?: string | null): string | null => {
    const e = (email ?? '').trim().toLowerCase();
    if (e && byEmail.has(e)) return byEmail.get(e)!;
    const full = normName(name);
    if (full && byFull.has(full)) return byFull.get(full)!;
    const f = firstName(name);
    if (f && firstCount.get(f) === 1 && byFirst.has(f)) return byFirst.get(f)!;
    return null;
  };
}
