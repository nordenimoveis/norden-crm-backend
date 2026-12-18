import { closeDb } from '../src/db/client.js';
import { importImobziContacts, importImobziDeals, importImobziFull } from '../src/services/imobzi-import.js';

/**
 * Atualiza a base de leads a partir do Imobzi.
 *
 * - Contatos: traz todos os leads como "Base Antiga" (sem régua, sem roleta, fora do
 *   Kanban), com a ORIGEM (media_source) e a DATA DE CONVERSÃO (created_at).
 * - Negócios: enriquece com IMÓVEL/EMPREENDIMENTO (título), VALOR, RESPONSÁVEL
 *   (corretor, de-para por e-mail) e a ETAPA do Imobzi (na nota).
 *
 * É idempotente: rodar de novo só traz os novos e completa o que falta.
 *
 * Uso (dentro do contêiner da API):
 *   docker compose exec crm-api node dist/scripts/importar-imobzi.js            # completo (contatos + negócios)
 *   docker compose exec crm-api node dist/scripts/importar-imobzi.js --contatos # só contatos
 *   docker compose exec crm-api node dist/scripts/importar-imobzi.js --negocios # só negócios
 *   docker compose exec crm-api node dist/scripts/importar-imobzi.js --dry      # só conta, não grava
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry') || args.includes('--dryRun');
  const soContatos = args.includes('--contatos');
  const soNegocios = args.includes('--negocios');

  if (dryRun) console.log('MODO SIMULADO (--dry): nada será gravado.\n');

  if (soContatos) {
    const r = await importImobziContacts({ dryRun });
    console.log('Contatos:', JSON.stringify(r));
  } else if (soNegocios) {
    const r = await importImobziDeals({ dryRun });
    console.log('Negócios:', JSON.stringify(r));
  } else {
    const { contacts, deals } = await importImobziFull({ dryRun });
    console.log('Contatos:', JSON.stringify(contacts));
    console.log('Negócios:', JSON.stringify(deals));
    console.log(
      `\nResumo: ${contacts.created} contatos novos, ${deals.created} leads criados por negócio, ` +
        `${deals.matched} negócios casados, ${deals.enriched} leads enriquecidos (imóvel/valor/data/responsável).`,
    );
  }
}

await main();
await closeDb();
