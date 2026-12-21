/**
 * "Modelos coringa" de campanha — templates aprovados na Meta com cabeçalho de
 * IMAGEM + uma mensagem personalizável ({{2}}) + botões fixos, variando só pelos
 * botões. O gestor escreve a mensagem e escolhe a imagem por campanha; o corpo e
 * os botões são fixos (aprovados uma vez na Meta).
 *
 * Variáveis do template na Meta:
 *   {{1}} = primeiro nome do cliente (por destinatário)
 *   {{2}} = a mensagem da campanha (digitada pelo gestor, igual para todos)
 *
 * IMPORTANTE: o corpo abaixo (SHELL_BODY) deve ser IDÊNTICO ao aprovado na Meta,
 * só trocando {{1}}→{{lead_first_name}} e {{2}}→{{mensagem}} (preenchida aqui).
 * Os botões são de "resposta rápida": quando o cliente toca, vira uma resposta no
 * WhatsApp e o CRM abre o atendimento (roleta + "Aguardando Resposta").
 */

export interface CampaignShell {
  /** Nome exato do template aprovado na Meta. */
  name: string;
  /** Rótulo da opção no compositor. */
  label: string;
  /** Textos dos botões (resposta rápida), na ordem. Vazio = sem botão. */
  buttons: string[];
  /** true = cabeçalho de IMAGEM (exige URL); false = texto puro (sem imagem). */
  image: boolean;
}

/** Corpo fixo dos modelos. {{mensagem}} recebe o texto digitado; {{lead_first_name}} é por destinatário. */
export const SHELL_BODY =
  'Olá, {{lead_first_name}}! {{mensagem}}\n\nNorden Imóveis · Jurerê Internacional e região';

/** Mesmo corpo na numeração da Meta ({{1}} nome, {{2}} mensagem) — para criar na Graph API. */
export const SHELL_BODY_META = 'Olá, {{1}}! {{2}}\n\nNorden Imóveis · Jurerê Internacional e região';

/** Amostras exigidas pela Meta na aprovação ({{1}} e {{2}}). */
export const SHELL_SAMPLE = {
  name: 'Mariana',
  message: 'Acaba de ser lançado o SKY, na Agronômica — alto padrão com vista para a baía. Posso te enviar o material completo?',
};

const CTA3 = ['Tenho interesse', 'Quero visitar', 'Falar com corretor'];

export const CAMPAIGN_SHELLS: CampaignShell[] = [
  // Com imagem (cabeçalho de imagem exige URL).
  { name: 'norden_campanha', label: 'Com imagem · sem botão', buttons: [], image: true },
  { name: 'norden_campanha_cta', label: 'Com imagem · botão "Tenho interesse"', buttons: ['Tenho interesse'], image: true },
  { name: 'norden_campanha_cta3', label: 'Com imagem · 3 botões', buttons: CTA3, image: true },
  // Sem imagem (texto puro — não precisa de URL).
  { name: 'norden_texto', label: 'Sem imagem · sem botão', buttons: [], image: false },
  { name: 'norden_texto_cta', label: 'Sem imagem · botão "Tenho interesse"', buttons: ['Tenho interesse'], image: false },
  { name: 'norden_texto_cta3', label: 'Sem imagem · 3 botões', buttons: CTA3, image: false },
];

const BY_NAME = new Map(CAMPAIGN_SHELLS.map((s) => [s.name, s]));

export function isCampaignShell(name: string): boolean {
  return BY_NAME.has(name);
}

export function shellByName(name: string): CampaignShell | undefined {
  return BY_NAME.get(name);
}

/**
 * Monta os paramSources (valores das variáveis) e o preview de uma campanha de
 * modelo coringa, embutindo a mensagem digitada.
 *   paramSources[0] = {{lead_first_name}} (token, renderizado por destinatário)
 *   paramSources[1] = a mensagem (literal, igual para todos)
 */
export function buildShellCampaign(message: string): { paramSources: string[]; preview: string } {
  const msg = message.trim();
  return {
    paramSources: ['{{lead_first_name}}', msg],
    preview: SHELL_BODY.replace('{{mensagem}}', msg),
  };
}

/** Definições dos modelos para criação na Graph API da Meta (corpo + botões). */
export function campaignShellMetaDefs(): { name: string; language: string; category: string; body: string; buttons: string[]; image: boolean }[] {
  return CAMPAIGN_SHELLS.map((s) => ({
    name: s.name,
    language: 'pt_BR',
    category: 'MARKETING',
    body: SHELL_BODY_META,
    buttons: s.buttons,
    image: s.image,
  }));
}
