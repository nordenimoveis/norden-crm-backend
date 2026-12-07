# Templates do WhatsApp para a cadência

A Meta exige templates aprovados para qualquer mensagem enviada a quem não falou com a Norden nas últimas 24 horas. Como o lead do Meta Ads ou do site ainda não iniciou a conversa, **os cinco contatos de WhatsApp da régua precisam ser templates**.

A régua tem **5 contatos de WhatsApp (1 por dia) + 2 tarefas de ligação** para o corretor (dias 2 e 4), criadas automaticamente quando o cliente não respondeu. As ligações **não são templates** — aparecem na tela **Tarefas** do corretor.

Envie os cinco para aprovação logo no início: é a etapa que mais demora e pode ter recusas.

## Como cadastrar

No Gerenciador do WhatsApp (business.facebook.com → WhatsApp Manager → Modelos de mensagem):

- **Categoria:** Marketing
- **Idioma:** Português (BR) — código `pt_BR`
- **Tipo:** Padrão, somente texto
- **Variáveis:** `{{1}}` = primeiro nome do cliente, `{{2}}` = primeiro nome do corretor (nesta ordem em todos)
- Na tela de exemplo, a Meta pede valores de amostra: use `Mariana` e `Pedro`

Os nomes abaixo já são os padrões do sistema. Se mudar algum nome, ajuste as variáveis `TEMPLATE_STEP_1..5` no `.env`.

Regras que costumam causar recusa: começar ou terminar o texto com uma variável, variáveis seguidas (`{{1}} {{2}}`), texto curto demais em relação ao número de variáveis e linguagem que pareça promessa comercial agressiva. Os textos abaixo já evitam esses pontos.

## Ritmo da régua

| Dia | Ação | Canal | Template |
|---|---|---|---|
| 1 | Recepção (1–3 min após a entrada) | WhatsApp | `norden_boas_vindas` |
| 2 | Qualificação suave | WhatsApp | `norden_qualificacao` |
| 2 | Ligação (se o cliente não respondeu) | 📞 Tarefa | — |
| 3 | Autoridade / off-market | WhatsApp | `norden_off_market` |
| 4 | Apoio na decisão | WhatsApp | `norden_apoio` |
| 4 | Ligação (se o cliente não respondeu) | 📞 Tarefa | — |
| 5 | Despedida elegante → "Lead Frio / Standby" | WhatsApp | `norden_despedida` |

Tudo respeita o horário comercial (seg–sáb, 09h–19h). **Qualquer mensagem do cliente cancela a régua e as tarefas pendentes.**

---

## Passo 1 — `norden_boas_vindas`
*Enviado de 1 a 3 minutos após a entrada do lead (dentro do horário comercial).*

```
Olá, {{1}}! Aqui é {{2}}, da Norden Imóveis. Recebi seu interesse e será um prazer acompanhar você pessoalmente. Quando for conveniente, me conte um pouco sobre o que procura.
```

## Passo 2 — `norden_qualificacao`
*Dia 2.*

```
Olá, {{1}}. Para selecionar apenas o que realmente faz sentido para você, posso entender melhor o que imagina? Tipologia, região preferida e o momento da sua busca já me ajudam bastante. Sigo à disposição, {{2}} | Norden Imóveis.
```

## Passo 3 — `norden_off_market`
*Dia 3.*

```
Olá, {{1}}. Parte dos imóveis que acompanhamos em Jurerê não é divulgada publicamente. Se desejar, posso apresentar algumas oportunidades reservadas alinhadas ao seu perfil. {{2}} | Norden Imóveis.
```

## Passo 4 — `norden_apoio`
*Dia 4.*

```
Olá, {{1}}. Sei que uma decisão dessas merece calma. Se ajudar, posso enviar valores, plantas ou combinar uma visita sem compromisso, no seu tempo. Fico à disposição para conversar. {{2}} | Norden Imóveis.
```

## Passo 5 — `norden_despedida`
*Dia 5. Depois dele o lead vai para "Lead Frio / Standby".*

```
Olá, {{1}}. Imagino que o momento talvez não seja agora, e está tudo bem. Vou pausar as mensagens por aqui, mas sigo à disposição sempre que desejar retomar. Um abraço, {{2}} | Norden Imóveis.
```

---

## Tarefas de ligação (dias 2 e 4)

Não são templates. Quando o passo de ligação vence e o cliente ainda não respondeu, o sistema cria uma tarefa **"Ligar para \<cliente\>"** para o corretor dono do lead. Ele executa na tela **Tarefas** (botão de ligar + WhatsApp) e registra o resultado: **"Falei com o cliente"** ou **"Não atendeu"**. A régua segue mesmo se não atender; só para de verdade quando o cliente responde.

## Personalização por empreendimento (opcional)

Dá para personalizar a **1ª mensagem** com o empreendimento que o lead demonstrou interesse (útil para lançamentos/planta). O sistema captura o empreendimento do **nome do formulário do Meta** (ex.: formulário "Montblanc" → "Montblanc") — ou de um campo do formulário chamado `empreendimento`/`imovel`/`produto`, se existir. Fica salvo em `Interesse` do lead.

Para usar, **aprove um template de boas-vindas com 3 variáveis** (`{{1}}` cliente, `{{2}}` corretor, `{{3}}` empreendimento). Sugestão de nome: `norden_boas_vindas_emp`.

```
Olá, {{1}}! Aqui é {{2}}, da Norden Imóveis. Recebi seu interesse no {{3}} e será um prazer te acompanhar pessoalmente. Quando puder, me conte um pouco sobre o que procura.
```

Amostras para a Meta: `Mariana` · `Pedro` · `Montblanc`.

Depois de aprovado, no `.env`:
```
TEMPLATE_STEP_1=norden_boas_vindas_emp
WELCOME_WITH_PRODUCT=true
TEMPLATE_PRODUCT_FALLBACK=os empreendimentos em Jurerê
```
`TEMPLATE_PRODUCT_FALLBACK` é o texto usado quando o lead não tem empreendimento identificado (ex.: WhatsApp direto). Os passos 2–5 continuam com 2 variáveis. Dica: nomeie os formulários do Meta pelo empreendimento para o `{{3}}` sair limpo.

## Retomada de contato (fora das 24h)

**Cinco** templates **extras** (não fazem parte da régua automática) para o corretor **reabrir uma conversa** depois que a janela de 24h fechou — direto do chat, pelo botão **"Retomar contato"**. O corretor escolhe o **tom** e digita o **assunto** (`{{3}}`), que entra na mensagem. Todas as variações: `{{1}}` cliente, `{{2}}` corretor, `{{3}}` assunto. Categoria na Meta: **MARKETING**, idioma **pt_BR**.

> Dica de redação: **`sobre`** é a única preposição que não gruda no artigo (*sobre o/a/os/as*), então é a mais segura antes do `{{3}}`. Evite `de/em/a` colados ao `{{3}}` (viram do/no/ao e quebram a frase).

Amostras para a Meta (as 4 primeiras): `Mariana` · `Pedro` · `o apartamento na Beira-Mar`. Na **mensagem livre**, o `{{3}}` é uma frase: amostra `Consegui a condição que comentei e lembrei de você.`

### `norden_retomada` — retomada leve
```
Olá, {{1}}. Aqui é {{2}}, da Norden Imóveis. Passando para retomar nossa conversa sobre {{3}} e saber como você está nesse momento. Qualquer dúvida, é só me dizer que acompanho com você.
```

### `norden_retomada_material` — você já enviou book/tabela/planta
```
Olá, {{1}}. Aqui é {{2}}, da Norden Imóveis. Sem pressa — sei que a rotina corre. Queria saber se o material que te enviei sobre {{3}} fez sentido, ou se tem algo que eu possa ajustar para ficar mais a sua cara.
```

### `norden_retomada_novidade` — surgiu algo novo (sem compromisso)
```
Olá, {{1}}. Aqui é {{2}}, da Norden Imóveis. Lembrei de você: surgiu algo novo que pode ter a ver com {{3}}. Se achar que vale, te mostro sem compromisso para vermos juntos.
```

### `norden_retomada_despedida` — último toque, respeitoso
```
Olá, {{1}}. Aqui é {{2}}, da Norden Imóveis. Respeito totalmente o seu tempo e não quero insistir. Só queria entender se {{3}} ainda faz parte dos seus planos, ou se prefere retomar mais adiante. Como for melhor para você, eu acompanho.
```

### `norden_retomada_livre` — mensagem livre (o `{{3}}` é a frase inteira)
```
Olá, {{1}}. Aqui é {{2}}, da Norden Imóveis. {{3}} Fico à disposição para seguirmos quando for melhor para você.
```
O corretor escreve o miolo inteiro no `{{3}}` (até ~300 caracteres), colado ao que estava sendo tratado. Ex.: *"Consegui a condição especial que comentei no apê da Beira-Mar e lembrei de você."*

Os nomes são configuráveis no `.env` (`TEMPLATE_RETOMADA`, `TEMPLATE_RETOMADA_MATERIAL`, `TEMPLATE_RETOMADA_NOVIDADE`, `TEMPLATE_RETOMADA_DESPEDIDA`, `TEMPLATE_RETOMADA_LIVRE`). O texto que aparece no painel/histórico vem de `crm-api/src/services/reengage.ts` — mantenha igual ao aprovado na Meta.

### Criar/aprovar na Meta (via Graph API)

Os corpos acima são criados na Meta por um script que lê o próprio `reengage.ts` (nunca saem de sincronia). Dentro do contêiner da API (que já tem `META_WABA_ID`/`META_WABA_TOKEN`):

```bash
# criar/enviar para aprovação (templates que ainda não existem na Meta)
docker compose exec crm-api node dist/scripts/criar-templates-retomada.js
# atualizar o corpo de templates que JÁ existem (edita no lugar + reaprovação)
docker compose exec crm-api node dist/scripts/atualizar-templates-retomada.js
# acompanhar o status de aprovação (APPROVED/PENDING/REJECTED)
docker compose exec crm-api node dist/scripts/checar-templates-retomada.js
```

O token precisa da permissão `whatsapp_business_management`. A aprovação é da Meta (minutos a horas).

> **Criar x Atualizar:** se um nome já existe na Meta, o `criar` recusa ("já existe conteúdo"). Para trocar o texto de um template existente use o `atualizar` (edita pelo ID — reaproveita o nome e dispara nova aprovação). **Não** apague para recriar: a Meta bloqueia o nome por ~4 semanas. O `atualizar` só edita quem está em status editável (APPROVED/REJECTED/PAUSED); quem está PENDING é pulado — espere a análise e rode de novo.

## Se alterar algum texto

O texto que aparece no histórico do CRM fica em `crm-api/src/services/cadence.ts` (`TEMPLATE_PREVIEWS`). Mantenha os dois iguais para o corretor ver exatamente o que o cliente recebeu.

## Custo

Cada template de marketing custa cerca de R$ 0,32 (tabela da Meta em reais). Com 30 a 40 leads por mês, o pior cenário (ninguém responde e todos recebem os 5 passos) fica entre R$ 48 e R$ 64 por mês. As ligações não têm custo de template.

## Modelos coringa de campanha (mensagem personalizável + imagem + botões)

Para o gestor **escrever a mensagem e escolher a imagem por campanha** (sem esperar
a Meta a cada disparo), aprovamos **uma vez** 3 modelos com o mesmo corpo, variando
só os botões. No CRM, a campanha personalizada usa esses modelos: o gestor digita a
mensagem (`{{2}}`), escolhe a imagem e os botões, vê o preview e dispara. Definições
em `crm-api/src/services/campaign-shells.ts`.

Variáveis: `{{1}}` = primeiro nome do cliente, `{{2}}` = a mensagem da campanha.

### Opção A — criar pela API (automático)

Com `META_APP_ID` definido no `.env`, dá para criar os três de uma vez pela Graph
API (o script sobe a imagem de exemplo e cria os modelos com os botões):

```bash
docker compose exec crm-api node dist/scripts/criar-campanha-shells.js
docker compose exec crm-api node dist/scripts/checar-campanha-shells.js   # status
```

A imagem de exemplo é só para a Meta aprovar (a real vai por campanha); troque com
`SAMPLE_IMAGE_URL=... docker compose exec ...` se quiser outra. `META_APP_ID` é o ID
do app da Meta (developers.facebook.com → seu app → Configurações → ID do aplicativo).

### Opção B — criar no painel da Meta (WhatsApp Manager → Modelos de mensagem)

Sem `META_APP_ID`, crie-os no painel (lá o upload da imagem de exemplo e os botões
são simples). Para os três:

- **Categoria:** Marketing · **Idioma:** Português (BR) `pt_BR`
- **Cabeçalho:** Imagem (suba uma imagem de exemplo qualquer — a imagem real é
  enviada por campanha pelo CRM)
- **Corpo (idêntico nos três):**
  ```
  Olá, {{1}}! {{2}}

  Norden Imóveis · Jurerê Internacional e região
  ```
- **Amostras:** `{{1}}` = Mariana · `{{2}}` = `Acaba de ser lançado o SKY, na Agronômica — alto padrão com vista para a baía. Posso te enviar o material completo?`
- **Botões (resposta rápida):**

| Nome do modelo | Botões |
|---|---|
| `norden_campanha` | nenhum |
| `norden_campanha_cta` | `Tenho interesse` |
| `norden_campanha_cta3` | `Tenho interesse` · `Quero visitar` · `Falar com corretor` |

Depois de **aprovados**, no CRM: **Configurações → Campanhas → "Sincronizar com a
Meta"**. Os modelos passam a aparecer no compositor (aba "Mensagem personalizada").
Quando o cliente toca num botão, vira resposta no WhatsApp e o CRM abre o atendimento
(roleta + "Aguardando Resposta") — o texto do botão fica no histórico.
