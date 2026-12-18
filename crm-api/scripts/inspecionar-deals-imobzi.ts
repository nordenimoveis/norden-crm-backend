import { env } from '../src/config.js';

/**
 * INSPEÇÃO (só leitura) dos "Negócios" (deals) do Imobzi — para mapear os campos
 * reais antes de construir o importador. Não grava nada no CRM.
 *
 * Mostra: total, a UNIÃO de todos os nomes de campo da lista, o 1º negócio cru,
 * e o DETALHE cru do 1º negócio (onde costumam vir origem e imóvel).
 *
 * Uso (dentro do contêiner da API):
 *   docker compose exec crm-api node dist/scripts/inspecionar-deals-imobzi.js
 */

async function get(path: string): Promise<unknown> {
  const { IMOBZI_API_BASE_URL, IMOBZI_API_SECRET } = env();
  const url = `${IMOBZI_API_BASE_URL.replace(/\/$/, '')}${path}`;
  const res = await fetch(url, { headers: { 'X-Imobzi-Secret': IMOBZI_API_SECRET }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Imobzi ${path} respondeu ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  return res.json();
}

function keysOf(objs: Record<string, unknown>[]): string[] {
  const s = new Set<string>();
  for (const o of objs) for (const k of Object.keys(o ?? {})) s.add(k);
  return [...s].sort();
}

async function main(): Promise<void> {
  if (!env().IMOBZI_API_SECRET) {
    console.error('Defina IMOBZI_API_SECRET no .env e reinicie a API.');
    process.exit(1);
  }

  const list = (await get('/v1/deals/search')) as { deals?: Record<string, unknown>[]; count?: string | null };
  const deals = list.deals ?? [];
  console.log(`Total de negócios (count): ${list.count ?? '?'} · nesta página: ${deals.length}\n`);
  console.log('== Campos presentes na LISTA de negócios ==');
  console.log(keysOf(deals).join(', ') || '(nenhum)');

  const first = deals[0];
  if (first) {
    console.log('\n== 1º negócio (cru, da lista) ==');
    console.log(JSON.stringify(first, null, 2).slice(0, 2500));

    const id = (first.db_id ?? first.code) as string | number | undefined;
    if (id != null) {
      try {
        const detail = await get(`/v1/deal/${encodeURIComponent(String(id))}`);
        console.log('\n== DETALHE do 1º negócio (cru) — procure aqui "origem/source" e "imóvel/property" ==');
        console.log(JSON.stringify(detail, null, 2).slice(0, 4000));
      } catch (err) {
        console.log(`\n(Não consegui o detalhe /v1/deal/${id}: ${String(err)})`);
      }
    }
  }

  // Um contato cru também ajuda a ver onde fica a "origem" (media_source).
  try {
    const c = (await get('/v1/contacts')) as { contacts?: Record<string, unknown>[] };
    const c0 = c.contacts?.[0];
    if (c0) {
      console.log('\n== 1º contato (cru) — confira o campo de origem (media_source) ==');
      console.log(JSON.stringify(c0, null, 2).slice(0, 1500));
    }
  } catch { /* ignora */ }
}

await main();
