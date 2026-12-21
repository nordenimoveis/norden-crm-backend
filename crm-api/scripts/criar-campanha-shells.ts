import { env } from '../src/config.js';
import { SHELL_BODY_META, SHELL_SAMPLE, campaignShellMetaDefs } from '../src/services/campaign-shells.js';

/**
 * Cria (ou reenvia para aprovação) os "modelos coringa" de campanha na Meta, via
 * Graph API — incluindo o cabeçalho de IMAGEM. Como a Meta exige uma imagem de
 * exemplo, o script faz o upload resumível (precisa do META_APP_ID) e usa o
 * handle na criação dos 3 templates (corpo igual, botões diferentes).
 *
 * Uso (dentro do contêiner da API):
 *   docker compose exec crm-api node dist/scripts/criar-campanha-shells.js
 *
 * A imagem de exemplo é só para a Meta aprovar — a imagem real vai por campanha
 * pelo CRM. Troque com SAMPLE_IMAGE_URL=... se quiser outra.
 */

const SAMPLE_IMAGE_URL =
  process.env.SAMPLE_IMAGE_URL || 'https://materiais.nordenimoveis.com.br/sky/img/aerea.jpg';

interface Graph { base: string; version: string; token: string; appId: string; wabaId: string }

/** Baixa a imagem de exemplo e devolve o buffer + tipo. */
async function fetchSample(): Promise<{ buffer: ArrayBuffer; type: string }> {
  const res = await fetch(SAMPLE_IMAGE_URL);
  if (!res.ok) throw new Error(`não foi possível baixar a imagem de exemplo (${res.status}) em ${SAMPLE_IMAGE_URL}`);
  const type = res.headers.get('content-type')?.split(';')[0] || 'image/jpeg';
  const buffer = await res.arrayBuffer();
  return { buffer, type };
}

/** Upload resumível → devolve o handle (h) para usar no header_handle do template. */
async function uploadExample(g: Graph, buffer: ArrayBuffer, type: string): Promise<string> {
  const start = await fetch(
    `${g.base}/${g.version}/${encodeURIComponent(g.appId)}/uploads` +
      `?file_name=exemplo.jpg&file_length=${buffer.byteLength}&file_type=${encodeURIComponent(type)}&access_token=${encodeURIComponent(g.token)}`,
    { method: 'POST' },
  );
  const startData = (await start.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!start.ok || !startData.id) throw new Error(`falha ao iniciar upload: ${startData.error?.message || start.status}`);

  const up = await fetch(`${g.base}/${g.version}/${startData.id}`, {
    method: 'POST',
    headers: { Authorization: `OAuth ${g.token}`, file_offset: '0' },
    body: new Blob([buffer], { type }),
  });
  const upData = (await up.json().catch(() => ({}))) as { h?: string; error?: { message?: string } };
  if (!up.ok || !upData.h) throw new Error(`falha ao enviar a imagem: ${upData.error?.message || up.status}`);
  return upData.h;
}

async function main(): Promise<void> {
  const e = env();
  const token = e.META_WABA_TOKEN || e.META_GRAPH_TOKEN;
  if (!e.META_WABA_ID || !token) {
    console.error('Faltam META_WABA_ID e um token com whatsapp_business_management.');
    process.exit(1);
  }
  if (!e.META_APP_ID) {
    console.error('Falta META_APP_ID (necessário para subir a imagem de exemplo do cabeçalho). Defina no .env e reinicie a API.');
    process.exit(1);
  }
  const g: Graph = { base: e.META_GRAPH_BASE_URL, version: e.META_GRAPH_VERSION, token, appId: e.META_APP_ID, wabaId: e.META_WABA_ID };

  console.log(`Baixando imagem de exemplo: ${SAMPLE_IMAGE_URL}`);
  const { buffer, type } = await fetchSample();
  console.log(`Enviando imagem de exemplo (${(buffer.byteLength / 1024).toFixed(0)} KB)…`);
  const handle = await uploadExample(g, buffer, type);
  console.log('Handle da imagem obtido. Criando os modelos…\n');

  const url = `${g.base}/${g.version}/${encodeURIComponent(g.wabaId)}/message_templates?access_token=${encodeURIComponent(token)}`;
  let ok = 0;
  let fail = 0;
  for (const t of campaignShellMetaDefs()) {
    const components: unknown[] = [
      { type: 'BODY', text: SHELL_BODY_META, example: { body_text: [[SHELL_SAMPLE.name, SHELL_SAMPLE.message]] } },
    ];
    // Cabeçalho de imagem só nos modelos com imagem; os de texto puro vão sem header.
    if (t.image) {
      components.unshift({ type: 'HEADER', format: 'IMAGE', example: { header_handle: [handle] } });
    }
    if (t.buttons.length) {
      components.push({ type: 'BUTTONS', buttons: t.buttons.map((text) => ({ type: 'QUICK_REPLY', text })) });
    }
    const payload = { name: t.name, language: t.language, category: t.category, components };
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      const data = (await res.json().catch(() => ({}))) as { id?: string; status?: string; error?: { error_user_msg?: string; message?: string } };
      if (res.ok && data.id) {
        ok++;
        console.log(`✓ ${t.name} — enviado (status: ${data.status ?? 'PENDING'})`);
      } else {
        fail++;
        console.log(`✗ ${t.name} — ${data.error?.error_user_msg || data.error?.message || `HTTP ${res.status}`}`);
      }
    } catch (err) {
      fail++;
      console.log(`✗ ${t.name} — falha de rede: ${String(err)}`);
    }
  }
  console.log(`\nResumo: ${ok} enviado(s), ${fail} com aviso/erro.`);
  console.log('Acompanhe com: node dist/scripts/checar-campanha-shells.js');
}

await main();
