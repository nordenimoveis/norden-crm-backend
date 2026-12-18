import { env } from '../src/config.js';
import { db, closeDb } from '../src/db/client.js';
import { leads, users } from '../src/db/schema.js';
import { dealContactPhone, dealOwnerEmail, fetchImobziDeals } from '../src/lib/imobzi-api.js';
import { normalizePhone, phoneKey as toPhoneKey } from '../src/lib/phone.js';
import { buildBrokerMatcher } from '../src/services/broker-match.js';

/**
 * REVISÃO (só leitura) dos DONOS: cruza os leads sem corretor do CRM com os
 * NEGÓCIOS do Imobzi para medir quantos dá para recuperar o responsável
 * (de-para por e-mail, nome completo ou 1º nome único). Não grava nada.
 *
 * Uso (dentro do contêiner da API):
 *   docker compose exec crm-api node dist/scripts/revisar-donos-imobzi.js
 */
async function main(): Promise<void> {
  if (!env().IMOBZI_API_SECRET) {
    console.error('Defina IMOBZI_API_SECRET no .env e reinicie a API.');
    process.exit(1);
  }

  const crmUsers = await db.select({ id: users.id, name: users.name, email: users.email }).from(users);
  const matchBroker = buildBrokerMatcher(crmUsers);
  const nameById = new Map(crmUsers.map((u) => [u.id, u.name]));
  console.log('== Usuários do CRM ==');
  crmUsers.forEach((u) => console.log(`  ${u.name} <${u.email}>`));

  // Base de leads.
  const all = await db.select({ id: leads.id, phoneKey: leads.phoneKey, brokerId: leads.brokerId, source: leads.source }).from(leads);
  const baseAntiga = all.filter((l) => l.source === 'BASE_ANTIGA').length;
  const orphans = all.filter((l) => !l.brokerId);
  const orphanKeys = new Set(orphans.map((o) => o.phoneKey).filter(Boolean) as string[]);
  const orphansWithPhone = orphanKeys.size;
  console.log('\n== Base de leads ==');
  console.log(`  total: ${all.length} · Base Antiga: ${baseAntiga} · sem dono: ${orphans.length} (com telefone: ${orphansWithPhone})`);

  // Varre os negócios.
  const respCount = new Map<string, number>(); // "nome <email>" -> nº de negócios
  const respMap = new Map<string, string | null>(); // "nome <email>" -> corretor do CRM (ou null)
  const matchedOrphan = new Set<string>(); // phoneKeys de órfãos que casaram com um negócio
  const orphanOwner = new Map<string, string>(); // phoneKey do órfão -> corretor que ele receberia

  let totalDeals = 0;
  let withResp = 0;
  let noResp = 0;
  let cursor: string | null = null;
  for (let g = 0; g < 1000; g++) {
    const page = await fetchImobziDeals(cursor);
    for (const d of page.deals) {
      totalDeals++;
      const email = dealOwnerEmail(d);
      const name = d.user?.name ?? null;
      if (!email && !name) {
        noResp++;
      } else {
        withResp++;
        const label = `${(name ?? '').trim()} <${email ?? ''}>`;
        respCount.set(label, (respCount.get(label) ?? 0) + 1);
        if (!respMap.has(label)) {
          const uid = matchBroker(name, email);
          respMap.set(label, uid ? nameById.get(uid) ?? uid : null);
        }
      }
      const pkey = toPhoneKey(normalizePhone(dealContactPhone(d)));
      if (pkey && orphanKeys.has(pkey)) {
        matchedOrphan.add(pkey);
        if (!orphanOwner.has(pkey)) {
          const uid = matchBroker(name, email);
          if (uid) orphanOwner.set(pkey, nameById.get(uid) ?? uid);
        }
      }
    }
    cursor = page.cursor;
    if (!cursor) break;
  }

  console.log('\n== Negócios do Imobzi ==');
  console.log(`  total: ${totalDeals} · com responsável: ${withResp} · sem responsável: ${noResp}`);

  console.log('\n-- Responsáveis distintos nos negócios (→ corretor no CRM) --');
  [...respCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .forEach(([label, n]) => {
      const mapped = respMap.get(label);
      console.log(`  ${String(n).padStart(4)}x  ${label}  →  ${mapped ?? '❌ SEM correspondência no CRM'}`);
    });

  console.log('\n== Recuperação dos leads SEM DONO via negócios ==');
  console.log(`  órfãos com telefone: ${orphansWithPhone}`);
  console.log(`  casam com algum negócio: ${matchedOrphan.size}`);
  console.log(`  → desses, receberiam corretor: ${orphanOwner.size}`);
  const dist = new Map<string, number>();
  for (const n of orphanOwner.values()) dist.set(n, (dist.get(n) ?? 0) + 1);
  [...dist.entries()].sort((a, b) => b[1] - a[1]).forEach(([n, c]) => console.log(`      ${c} → ${n}`));
  console.log(`  órfãos SEM negócio (não dá para recuperar por aqui): ${orphansWithPhone - matchedOrphan.size}`);
}

await main();
await closeDb();
