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
| `thermostat`, `history-graph`, `picture-elements`, câmera, mini-graph | Acrescentados para o dashboard real do autor (ver "Cards da onda 3" abaixo) |
| Card fora da lista | Aparece como "Card não suportado: <tipo>" |
| Instalação | Caminho Samstream (`spikes/tv/samstream_path.py sign-install`), certificado `zenboard`, senhas digitadas pelo usuário no terminal. Assina em 0,1 s, instala em 1,8 s |

## Cards da onda 3

O desenhista (`core/src/render.ts`) desenha mais estes cards. Cards `custom:` não rodam na TV (dependem do frontend do HA):
quando o tipo é reconhecido, a TV troca pelo nosso desenho. A lista vai no perfil (`SUPPORTED`), então o aviso do editor não marca esses tipos.

| No dashboard | Na TV |
|---|---|
| `thermostat` | Nome, modo, temperatura grande (atual, com `show_current_as_primary`, ou alvo) e botões − e +, que chamam `climate.set_temperature` no passo da entidade. Com a feature `climate-hvac-modes`, uma linha de modos (OK troca o modo). Fan, swing e features `custom:` não aparecem. Faixa baixa/alta não é ajustável |
| `history-graph` | Entidades numéricas viram linhas num gráfico só (com legenda e mínimo/máximo); as outras viram faixas de estado no tempo, como no HA |
| `picture-elements` | A imagem (`dark_mode_image`, porque a TV é escura) com `state-icon`, `state-label` e `icon` posicionados por `style` (`left`, `top`, `transform`, `color`…). OK liga/desliga os ícones com ação; o item focado mostra nome e estado num rodapé. Outros tipos de elemento (`service-button`, `image`, `conditional`) são pulados |
| `custom:advanced-camera-card` (e o nome antigo `custom:frigate-card`) | Uma câmera por vez, com os nomes das câmeras em botões embaixo; OK troca. Vídeo é o MJPEG do HA (`/api/camera_proxy_stream/<câmera>?token=<access_token>`). No máximo `max_live_video` câmeras ao vivo na tela (perfil; hoje 1): a câmera escolhida por último fica ao vivo, as outras mostram uma foto a cada 10 s. Queda do vídeo: tenta de novo em 3 s com token novo. Do resto da configuração do card (`live`, `view`, menus, gravações do Frigate), nada é usado |
| `custom:mini-graph-card` | Ícone, nome, valor ao vivo e o gráfico (linha, ou barras com `show.graph: bar`) da **primeira** entidade, em `hours_to_show × points_per_hour` pontos (média ponderada no tempo) |

Teste na TV com o dashboard real (`zenboard-tv-sala`): nenhum "Card não suportado"; câmera Muro 1 ao vivo (1280 px), troca para
Interfone pelos botões com uma única transmissão aberta; os centros dos ícones da planta medidos na tela batem com o `left`/`top`
configurado; OK no ícone da Luz Sala Mesa acendeu e apagou a luz (confirmado no HA); o direcional anda pela planta e rola até a
segunda; termostatos, mini-graph (60 barras, 1 h) e histórico (linha + 3 faixas) ao vivo. Memória JS do app: ~10 MB.
Nomes em objeto (`{type: entity}`) e estados de `enum` (fase da lua) aparecem crus, como no resto do MVP.

Histórico: `history/history_during_period` pelo WebSocket, `minimal_response` e sem atributos, só das entidades do card na tela.
A TV pede de novo quando um estado da tela muda e o último pedido é mais velho que um ponto do gráfico (mínimo 1 min). Sem timers.

Segurança: os ícones da planta usam a mesma regra (`canAct` em `core/src/hass.ts`, teste em `core/test/actions.test.ts`):
a cortina sem `tap_action` não recebe foco; o portão com `tap_action: toggle` e `confirmation` pergunta antes. Elementos `icon` (as câmeras da planta)
só agem com `tap_action` escrita.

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
npm test               # regras de layout, de ações e dos gráficos (node, sem dependências)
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

- `square` do card `grid` é ignorado. Ícone de câmera na planta não abre a câmera (no HA abre os detalhes).
- Câmera fora da tela continua tocando (o MJPEG só para quando outra câmera assume ou o dashboard é redesenhado).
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
