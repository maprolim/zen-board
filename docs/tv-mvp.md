# Zen Board TV: MVP (sessão E da onda 2)

Data: 2026-12-13. TV: QN55Q80R (Tizen 5.0, Chromium 63). HA 2026.12.2 com a integração do branch `claude/integracao-mvp-fcec18`.
Código: `core/` (desenhista de cards) e `tv/` (app Tizen). Estado: **funciona na TV de verdade**, de ponta a ponta.

## O que funcionou na TV

| Item | Resultado |
|---|---|
| Achar o HA | A varredura da rede `/24` da TV na porta 8123 achou `192.168.68.250` sozinha, em menos de 15 s. Um HA só: segue direto; vários: lista; nenhum: campo para digitar o endereço |
| Link por código | A TV mostra o código (`BB3-DDE`), o usuário digita na aba Zen Board, a TV recebe o token e guarda no `localStorage`. Sem token no código e sem senha na TV |
| Perfil enviado no link | modelo `QN55Q80RAGXZD`, Tizen 5.0, firmware, Chromium 63, 1920×1080, 1913 MB, codecs h264/hevc/vp9, cards suportados |
| Dashboard | Lê `zenboard/profile` → `lovelace/config` do `zenboard-tv-sala`. Usa a primeira view `custom:zenboard-tv-view` ou, se não houver, a primeira com `sections` |
| Layout | Igual ao do HA: 4 seções numa TV 1920 com borda 5%, seção `column_span: 2` com 24 colunas, tile 6 colunas × 1 linha, `grid_options`, `layout_options` antigo, `title` de seção antigo vira título |
| Ao vivo | A TV assina **só as entidades da tela** (`subscribe_entities` com `entity_ids`; a TV tem ~200 MB livres). Salvar o dashboard no HA redesenha a TV sozinha (`lovelace_updated`), também quando o usuário trocou todo o layout |
| Liga/desliga | OK no tile "Luz Sala Mesa" acendeu a luz (ícone amarelo, "Ligado"); OK de novo apagou |
| Confirmação | Ações com `confirmation` (ex.: "Portão Garagem: tem certeza?") abrem uma janela Sim/Não na TV. O foco começa no **Não**, e Voltar responde "Não" |
| Direcional | Setas acham o item mais próximo naquela direção, ficando na mesma coluna quando dá. O foco é um contorno branco, e o item focado fica sempre dentro da borda segura (rola a tela). Sem item naquela direção, ↑/↓ rolam (dashboards só de sensores) |
| Voltar | No dashboard: volta ao topo e ao primeiro card; já no topo, sai do app. Na tela do código: volta para trocar o endereço |
| Borda e zoom | Mesmo cálculo da view do editor: tela = resolução ÷ zoom, com recuo da borda segura. Testado com o perfil (zoom 1, borda 5%) e com `zenboard: {zoom: 1.25, safe_area: 0.08}` na view (1536×864, 3 colunas) |
| Ícones `mdi:` | Vêm do próprio HA (`/static/mdi/*.json`, como o frontend dele carrega). Os ícones padrão por domínio vêm no app (`@mdi/js`, só os usados) |
| `glance`, `vertical-stack`, `horizontal-stack`, `grid` | Acrescentados depois do MVP, a pedido do autor. Testados com o dashboard real dele: 6 `glance` e uma pilha (com termostatos dentro, ainda não suportados) |
| Segurança do OK | Fechadura, cover (portão, persiana), válvula, sirene e alarme **não agem por padrão**: no HA um toque neles só abre os detalhes. Só agem com `tap_action` escrita no card (e respeitam a `confirmation`). Teste: `core/test/actions.test.ts` |
| Card fora da lista | Aparece como "Card não suportado: <tipo>" |
| Instalação | Caminho Samstream (`spikes/tv/samstream_path.py sign-install`), certificado `zenboard`, senhas digitadas pelo usuário no terminal. Assina em 0,1 s, instala em 1,8 s |

## CORS: não é problema

O risco maior do plano não aconteceu. O app Tizen roda em `file://` com `<access origin="*">`, e o Chromium da TV **não aplica CORS** a ele:
o `fetch` de `/static/mdi/iconMetadata.json`, que **não tem** `Access-Control-Allow-Origin`, deu `200` (`type: cors`).
As rotas `/api/zenboard/pair*` funcionam de qualquer jeito, porque já mandam `Access-Control-Allow-Origin: *`.
**Nada a mudar na integração** por causa de CORS. Um efeito: a TV poderia até usar `/auth/token` (refresh token em vez do
token longo, que é pendência da integração), já que o CORS fechado dele não vale para o app.

## Como usar

```
cd tv
npm install
npm run build          # tsc (lib es2017) + esbuild chrome63 → tv/app/
npm test               # regras de layout e de ações (node, sem dependências)
```

Instalar (do topo do repo; pare antes o `sdb` do Tizen Studio, porque o `sdbd` da TV aceita uma conexão só):

```
uv run --python 3.12 --with cryptography python spikes/tv/samstream_path.py sign-install <ip-da-tv> tv/app
```

### Desenvolvimento sem reinstalar (`tv/dev.mjs`)

1. Instale uma vez o build de desenvolvimento (`node build.mjs --dev`). O `index.html` dele roda o código que estiver no `localStorage` (`zb_dev`), ou o `main.js` instalado.
2. `sdb connect <ip>`, `sdb shell 0 debug ZenBoardTV.ZenBoard` (mostra a porta) e `sdb forward tcp:<porta> tcp:<porta>`.
3. `node dev.mjs <porta> push` compila e roda na TV em ~10 s; `eval "<js>"` lê o estado; `key 40 40 13` aperta teclas (37–40 setas, 13 OK, 10009 Voltar).

Lições do teste:
- A DevTools da TV aceita **um cliente por vez**: um `dev.mjs` esquecido trava os seguintes.
- `Input.dispatchKeyEvent` não responde na TV. Por isso o `dev.mjs` agenda `keydown` sintéticos dentro do app e lê o resultado depois.
- Uma avaliação que espera o tratamento do Voltar pode ficar parada. Daí a regra: nenhum comando espera a TV, e cada chamada desiste em 8 s.

## Achados de Tizen 5 / Chromium 63

- **CSS lido de volta vem com vírgula** (`zoom: 1,25`, `122,88px`, idioma `pt-BR`). O valor aplicado está certo; só a leitura sai assim. Não leia números do `style`: o app guarda a borda num `data-pad`.
- Com `zoom` CSS, `getBoundingClientRect` vem sem a escala, mas é coerente entre os elementos, então a navegação por proximidade funciona.
- `fetch` não tem timeout nem `AbortController` no Chromium 63: o link usa `XMLHttpRequest` com `timeout`.
- O `tsc` com a lib `es2017` pegou um ícone inexistente no `@mdi/js`. Ele só checa a lib ES: APIs de DOM novas não são pegas.
- `tizen.systeminfo` (BUILD, WIFI_NETWORK, memória) funciona sem privilégio extra. O user agent não traz `Chrome/`: a versão vem de uma tabela Tizen → Chromium.

## O que ficou para depois

- **Mais cards** que o dashboard real do autor usa: `thermostat`, `history-graph`, `picture-elements` (a planta da casa),
  `custom:advanced-camera-card` e `custom:mini-graph-card`. Cards `custom:` não rodam na TV (dependem do frontend do HA):
  o caminho é ter os nossos equivalentes (câmera com AVPlay/MJPEG, gráfico simples). `square` do card `grid` é ignorado.
- Linhas especiais do `entities` (`conditional`, botões, divisores), `visibility` dos cards (hoje o card some), badges da view,
  `features` do tile, `name` em objeto (`{type: device}` cai no `friendly_name`), ícones `hass:`/conjuntos personalizados.
- `navigate`/`url`/`more-info` não fazem nada além do padrão: sem tela de detalhes na TV.
- **Zoom ou borda mudados na aba** só chegam quando algum dashboard é salvo ou a TV reconecta: a integração não avisa quando o perfil muda.
  Proposta para a integração: um evento `zenboard_profile_updated` (ou um WS `zenboard/subscribe_profile`).
- A TV não fica sabendo do nome que o usuário deu no link: ela manda `"TV <modelo>"`, e a aba pergunta o nome.
- Token no `localStorage` em texto (v1: guardar com segurança). Desfazer o link já funciona: o HA recusa o token, e a TV volta a pedir código.
- Ícone do app na TV (hoje o padrão do Tizen).
- `homeassistant.local` (mDNS) não foi testado: a varredura achou pelo IP.
- A varredura só cobre a rede `/24` da TV.
- Teste visual feito pelo usuário olhando a TV; print pela DevTools continua não funcionando.
