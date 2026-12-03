import { closeDb } from '../src/db/client.js';
import { runReengageBatch } from '../src/services/reengage-batch.js';

/**
 * Refaz os rascunhos de retomada IGNORANDO a trava de 14 dias — útil depois de
 * ajustar o prompt, para regerar os que já tinham sido gerados com o texto antigo.
 *
 * Uso (dentro do contêiner da API):
 *   docker compose exec crm-api node dist/scripts/refazer-retomada.js
 *
 * Teto padrão de 100 leads (cobre o acúmulo atual). Os rascunhos chegam em alguns
 * minutos como nota "🤖 Assistente Norden" + sugestão nos leads, para o corretor
 * dono revisar e enviar. Nada é enviado ao cliente.
 */
async function main(): Promise<void> {
  const r = await runReengageBatch(new Date(), (m) => console.log(m), 100, true);
  console.log('Resultado:', JSON.stringify(r));
  if (r.disabled) {
    console.log('IA desligada: defina N8N_AI_WEBHOOK_URL no .env e reinicie a API.');
  } else {
    console.log(`Pedidos de rascunho: ${r.queued}. Chegam em alguns minutos nos leads (nota "Assistente Norden").`);
  }
}

await main();
await closeDb();
