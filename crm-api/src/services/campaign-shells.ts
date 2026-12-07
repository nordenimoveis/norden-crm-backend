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
}

/** Corpo fixo dos modelos. {{mensagem}} recebe o texto digitado; {{lead_first_name}} é por destinatário. */
export const SHELL_BODY =
  'Olá, {{lead_first_name}}! {{mensagem}}\n\nNorden Imóveis · Jurerê Internacional e região';

export const CAMPAIGN_SHELLS: CampaignShell[] = [
  { name: 'norden_campanha', label: 'Sem botão', buttons: [] },
  { name: 'norden_campanha_cta', label: 'Botão: Tenho interesse', buttons: ['Tenho interesse'] },
  {
    name: 'norden_campanha_cta3',
    label: 'Botões: Tenho interesse · Quero visitar · Falar com corretor',
    buttons: ['Tenho interesse', 'Quero visitar', 'Falar com corretor'],
  },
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
