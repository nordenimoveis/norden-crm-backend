import { env } from '../src/config.js';
import { db, closeDb } from '../src/db/client.js';
import { users } from '../src/db/schema.js';

/**
 * REVISÃO (só leitura) do DONO/responsável dos CONTATOS do Imobzi — para descobrir
 * em qual campo o Imobzi guarda o corretor do contato (não só do negócio) e conferir
 * o de-para com os usuários do CRM. Não grava nada.
 *
 * Uso (dentro do contêiner da API):
 *   docker compose exec crm-api node dist/scripts/revisar-donos-imobzi.js
 */

const OWNER_RE = /owner|broker|agent|user|respons|corretor|account|executive|dono|realtor|consultor|agente|manage|manager|managed|gerent|gerenc|gestor/i;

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

  // 1) Contatos: campos presentes e candidatos a "dono".
  const list = (await get('/v1/contacts')) as { contacts?: Record<string, unknown>[] };
  const contacts = list.contacts ?? [];
  console.log(`== Contatos nesta página: ${contacts.length} ==`);
  console.log('Campos da LISTA de contatos:');
  console.log('  ' + (keysOf(contacts).join(', ') || '(nenhum)'));

  const ownerKeys = keysOf(contacts).filter((k) => OWNER_RE.test(k));
  console.log('\nCampos candidatos a DONO/responsável no contato:');
  console.log('  ' + (ownerKeys.length ? ownerKeys.join(', ') : '(nenhum na LISTA — talvez só no detalhe /v1/contact/{id})'));

  for (const k of ownerKeys) {
    const vals = new Set(
      contacts.map((c) => JSON.stringify(c[k])).filter((v) => v && v !== 'null' && v !== '""' && v !== '{}'),
    );
    console.log(`\n-- valores distintos de "${k}" (até 20) --`);
    [...vals].slice(0, 20).forEach((v) => console.log('  ' + v));
  }

  console.log('\n== 1º contato (cru) ==');
  console.log(JSON.stringify(contacts[0] ?? {}, null, 2).slice(0, 3000));

  // 2) Detalhe de um contato — testa várias rotas até achar a que responde,
  //    e mostra se ela traz o "Gerenciado por" (gerente/manager).
  const first = contacts[0] ?? {};
  const contactId = first.contact_id != null ? String(first.contact_id) : null;
  const code = first.code != null ? String(first.code) : null;
  const candidates: string[] = [];
  if (code) candidates.push(`/v1/contact/${encodeURIComponent(code)}`, `/v1/contacts/${encodeURIComponent(code)}`, `/v1/contact?code=${encodeURIComponent(code)}`);
  if (contactId) candidates.push(`/v1/contacts/${encodeURIComponent(contactId)}`, `/v1/contact?contact_id=${encodeURIComponent(contactId)}`, `/v1/contact/${encodeURIComponent(contactId)}`);

  console.log('\n== Testando rotas de DETALHE do contato ==');
  for (const path of candidates) {
    try {
      const det = (await get(path)) as Record<string, unknown>;
      const detKeys = Object.keys(det ?? {});
      const detOwner = detKeys.filter((k) => OWNER_RE.test(k));
      console.log(`\n✓ OK  ${path}`);
      console.log('  Campos: ' + detKeys.join(', '));
      console.log('  Campos de dono: ' + (detOwner.length ? detOwner.join(', ') : '(nenhum pelo nome)'));
      detOwner.forEach((k) => console.log(`    ${k} = ${JSON.stringify(det[k])}`));
      // Mostra o detalhe cru (pode conter o gerente com outro nome de campo).
      console.log('  Detalhe (cru, 2500): ' + JSON.stringify(det, null, 2).slice(0, 2500));
      break; // achou uma rota que responde; para por aqui
    } catch (e) {
      console.log(`✗ ${path} -> ${String(e).slice(0, 120)}`);
    }
  }

  // 3) Usuários do CRM (alvo do de-para).
  const crm = await db.select({ name: users.name, email: users.email }).from(users);
  console.log('\n== Usuários do CRM (name <email>) ==');
  crm.forEach((u) => console.log(`  ${u.name}  <${u.email}>`));
}

await main();
await closeDb();
