import { env } from '../src/config.js';
import { campaignShellMetaDefs } from '../src/services/campaign-shells.js';

/**
 * Mostra o status de aprovação (na Meta) dos modelos coringa de campanha.
 *
 * Uso (dentro do contêiner da API):
 *   docker compose exec crm-api node dist/scripts/checar-campanha-shells.js
 */

interface Row { name: string; status?: string }

async function main(): Promise<void> {
  const e = env();
  const token = e.META_WABA_TOKEN || e.META_GRAPH_TOKEN;
  if (!e.META_WABA_ID || !token) {
    console.error('Faltam META_WABA_ID e um token (META_WABA_TOKEN ou META_GRAPH_TOKEN).');
    process.exit(1);
  }

  const wanted = new Set(campaignShellMetaDefs().map((t) => t.name));
  const found = new Map<string, string>();

  let url =
    `${e.META_GRAPH_BASE_URL}/${e.META_GRAPH_VERSION}/${encodeURIComponent(e.META_WABA_ID)}/message_templates` +
    `?fields=name,status&limit=200&access_token=${encodeURIComponent(token)}`;
  for (let page = 0; page < 20 && url; page++) {
    const res = await fetch(url);
    if (!res.ok) {
      console.error(`Graph API respondeu ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
      process.exit(1);
    }
    const data = (await res.json()) as { data?: Row[]; paging?: { next?: string } };
    for (const row of data.data ?? []) if (wanted.has(row.name)) found.set(row.name, row.status ?? '—');
    url = data.paging?.next ?? '';
  }

  console.log('Status dos modelos coringa de campanha:\n');
  for (const name of wanted) {
    const status = found.get(name);
    const marca = status === 'APPROVED' ? '✓' : status ? '…' : '✗';
    console.log(`${marca} ${name.padEnd(24)} ${status ?? 'não encontrado (ainda não criado)'}`);
  }
  const todos = [...wanted].every((n) => found.get(n) === 'APPROVED');
  console.log(
    todos
      ? '\nTodos aprovados — no CRM, clique em "Sincronizar com a Meta" e a aba "Mensagem personalizada" fica ativa.'
      : '\nAinda há modelos não aprovados. Rode de novo mais tarde.',
  );
}

await main();
