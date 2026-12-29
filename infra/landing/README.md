# Landing pages de empreendimentos — Playbook da Norden

Páginas estáticas públicas (HTML + imagens + PDF), uma pasta por empreendimento,
servidas pelo Caddy em `materiais.nordenimoveis.com.br/<slug>`. Usadas para
Google Ads, WhatsApp, Instagram e integração numa seção do site da Norden.

> **Este README é o padrão.** Qualquer conversa nova (ou pessoa) consegue produzir
> uma landing no mesmo nível lendo este arquivo — não precisa do histórico de
> outra conversa. Ao criar algo novo, copie uma landing existente e troque o
> conteúdo; não comece do zero.

Landings atuais: `wave`, `sky`, `aura`, `physis`, `nexo`, `terra`, `austro`, `esquina86`, `zenn`, `oceanic`, `lume`, `rimini`, `marialigia`.

---

## 1. Como está montado

```
infra/landing/
  <slug>/
    index.html      # a landing inteira: 1 arquivo, CSS e JS inline
    img/            # renders otimizados + plantas (lazer, cobertura, etc.)
    <slug>-book.pdf # material opcional para download
  README.md         # este playbook
```

- URL final: `https://materiais.nordenimoveis.com.br/<slug>` (ex.: `/sky`).
- O Caddy monta `infra/landing` em `/srv/landing` (ver `infra/docker-compose.yml`)
  e serve com `file_server`, HTTPS automático. O bloco fica no `infra/Caddyfile`
  sob `{$LANDING_DOMAIN}`.
- **Uma landing = um `index.html`** com todo o CSS e JS embutidos. Sem build, sem
  framework, sem dependências. Só imagens e, se houver, um PDF.

---

## 2. Identidade visual (o "jeito Norden")

Sóbrio, elegante, alto padrão. Paleta "papel + tinta" com acento discreto de
**latão**. Fundo grafite azulado para a marca; bandas claras para respirar.
Tipografia: **Cormorant Garamond** nos títulos, **Inter** no corpo.

Tokens (copie do `sky/index.html`, bloco `:root`):

```css
:root{
  --ink:#121418;      /* carvão azulado — fundo da marca */
  --ink-2:#181B20;    /* bloco escuro alternado */
  --sand:#F2EFE9;     /* banda clara */
  --sand-2:#E7E2D8;
  --fg:#EFF1F4;       /* texto sobre escuro */
  --fg-ink:#23262B;   /* texto sobre claro */
  --muted:#99A0AB;    --muted-ink:#636873;   /* textos secundários */
  --brass:#C4A569;    --brass-soft:#D8C39A;  /* latão: acento, nunca exagerado */
  --line:rgba(196,165,105,.28);
  --maxw:1180px;
  --gutter:clamp(1rem,5vw,3.5rem);
  --f-display:"Cormorant Garamond", Georgia, serif;
  --f-body:"Inter", system-ui, sans-serif;
}
```

Fontes (única folha externa permitida — Google Fonts):

```html
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;0,600;1,300&family=Inter:wght@300;400;500;600&display=swap">
```

Regras de tom:
- **Nunca inventar** preço, metragem, disponibilidade ou prazo. Só o que o
  material oficial trouxer. Na dúvida, deixe genérico ("a partir de", "consulte").
- Corpo em `font-weight:300`, bastante respiro, títulos grandes em serifada.
- Latão só em detalhes (linhas, acentos, botão). Sem gradiente berrante, sem emoji.
- Mobile em primeiro lugar: testar largura de celular, sem rolagem horizontal.

---

## 3. Estrutura típica de seções

Ordem que usamos (ver `sky/index.html` como referência mais recente):

1. **Hero** — render aéreo/fachada em tela cheia, nome do empreendimento em
   serifada, tagline curta, localização, CTA e botão flutuante de WhatsApp.
2. **Manifesto / empreendimento** (`band-light`) — um parágrafo de posicionamento.
3. **Localização** — bairro/cidade, pontos fortes do entorno.
4. **Vídeo** (opcional, `#video`) — fachada com "play" que carrega um YouTube
   (ver componente abaixo).
5. **Arquitetura** — imagem grande (`split-media`) + texto.
6. **Números do edifício** (`band-ink2`) — pavimentos, tipologias, lazer.
7. **Lazer / plantas** (`band-light`, `#lazer`) — plantas com opção de ampliar.
8. **Tipologias / cobertura** — destaques.
9. **Modelo de aquisição / valores** — quando houver (genérico se incerto).
10. **CTA final** (`cta`, `#contato`) — chamada + WhatsApp.
11. **Rodapé** — "Comercialização exclusiva · Norden Imóveis".

Não precisa usar todas; use as que o material do empreendimento sustenta.

---

## 4. Componentes reutilizáveis (copiar das existentes)

**Botão flutuante de WhatsApp** — no rodapé do `index.html`, em JS:
```js
var WHATS = "5548988408680";  // número que recebe o lead (DDI 55)
var MSG = encodeURIComponent("Olá! Tenho interesse no <EMPREENDIMENTO> e gostaria de receber a apresentação.");
var waHref = "https://wa.me/" + WHATS + "?text=" + MSG;
```
Troque o número e a mensagem por empreendimento. O mesmo link vai no hero e no CTA.

**Lightbox (ampliar imagens)** — toda imagem que vale ver grande recebe
`class="zoomable"` (`cursor:zoom-in`). Plantas ganham um selo `zoom-badge`
("Ampliar"). O overlay `#lightbox` abre no clique, permite zoom e fecha no ESC/clique.
Copie o CSS `.zoomable`/`.lb`/`.zoom-badge` e o JS do lightbox do `sky/index.html`.

**Vídeo (fachada → YouTube)** — seção `#video` com a imagem de capa (use um frame
local em `img/`, não a thumb do YouTube) e um botão de play que troca pelo
`<iframe>` do `youtube-nocookie.com/embed/<ID>?autoplay=1` só no clique
(carregamento preguiçoso + privacidade). Empurra `video_play` no dataLayer.

---

## 5. Medição (Google Tag Manager)

Medição 100% pelo **GTM** — container `GTM-NJSG86T` (snippet no `<head>` e o
`<noscript>` logo após o `<body>`). Eventos que empurramos no `dataLayer`:

- **`contato_whatsapp`** — em todo clique no WhatsApp (hero, CTA, botão flutuante).
- **`video_play`** — quando o vídeo é iniciado.

Toda a configuração de GA4/Google Ads (tags, conversões) fica **dentro do GTM** —
o HTML só empurra os eventos. Não colar IDs de GA4/Ads no HTML.

---

## 6. Criar uma landing nova (passo a passo)

```bash
cd infra/landing
cp -r sky novoempreendimento        # copie a mais parecida (sky é a referência)
cd novoempreendimento
# 1. troque as imagens em img/ pelos renders do novo empreendimento
# 2. no index.html, ajuste: <title>, nome, tagline, localização, textos das seções
# 3. troque WHATS e MSG (número + mensagem do WhatsApp)
# 4. confira o <ID> do vídeo (ou remova a seção #video se não houver)
# 5. revise preço/metragem/disponibilidade — só o que for oficial
```

Nomeie o slug curto e em minúsculas, sem acento (`origem`, `montblanc`). A URL
sai `materiais.nordenimoveis.com.br/<slug>`.

### Checklist antes de publicar
- [ ] `<title>` e textos do empreendimento certo (nada herdado da cópia).
- [ ] Número e mensagem do WhatsApp conferidos.
- [ ] Imagens otimizadas (comprimir renders grandes) e com `alt` descritivo.
- [ ] GTM presente (`GTM-NJSG86T`) e o clique no WhatsApp empurrando `contato_whatsapp`.
- [ ] Sem preço/metragem inventada.
- [ ] Abre bem no **celular** (sem rolagem lateral) e no desktop.
- [ ] Links internos (lightbox, vídeo, âncoras) funcionando.
- [ ] **SEO/compartilhamento**: `<link rel="canonical">` e `og:url` com a URL absoluta da landing (`https://materiais.nordenimoveis.com.br/<slug>/`), `og:image` com URL absoluta, e a landing incluída em `sitemap.xml` (raiz desta pasta). O `robots.txt` da raiz aponta para o sitemap.

---

## 7. Publicar / atualizar

1. Commit + push na branch de trabalho (ou na `main`, conforme o fluxo).
2. Na VPS: `cd /opt/norden-crm && git pull`.
3. **Conteúdo** (nova pasta, troca de imagem/texto) **já vale no pull** — a pasta
   é um volume montado, não precisa recriar nada.
4. Só recrie o Caddy (`cd /opt/norden-crm/infra && docker compose up -d caddy`) se
   mexer no `Caddyfile` ou no volume/variável de ambiente.
5. Garanta o DNS **A** do subdomínio apontando para o IP da VPS (uma vez só).

Pronto: a landing fica no ar em `https://materiais.nordenimoveis.com.br/<slug>`.

---

## 8. Filme local (vídeo próprio, sem YouTube)

Quando o material vem em clipes curtos (ex.: `austro`), montamos um filme com
ffmpeg e servimos o arquivo da própria pasta, em `<slug>/video/`:

- `video/<slug>-apresentacao.mp4` — H.264, 720×1280, sem áudio, `+faststart`
  (~8 MB para ~50 s). `preload="none"`: só baixa quando a pessoa clica no play.
- `video/<slug>-poster.jpg` — capa do player.
- Componente `.film` / `.film-frame` no `austro/index.html`: capa + botão de play,
  vídeo vertical ao lado do texto no desktop e em largura total no celular.
  Empurra `video_play` no dataLayer no primeiro play.
- Sem trilha sonora de terceiros (direitos autorais). Se houver trilha licenciada,
  mixar depois e manter o player com `controls`.
- **Filme a partir de imagens estáticas** (ex.: `zenn`): renders com movimento lento
  (aproximação/panorâmica), cortes no compasso da trilha e legendas com dados do
  material oficial. A trilha do `zenn` é **original, composta por código** (sem
  direitos de terceiros), mixada no próprio arquivo. A versão 1080×1920 para
  Reels/Stories fica nos arquivos do projeto, não no repositório.
