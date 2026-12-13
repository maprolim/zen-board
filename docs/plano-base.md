# Zen Board: plano base

Documento de referência do projeto. Toda sessão de trabalho começa lendo este arquivo.
Decisões mudam aqui primeiro, depois no código.

## 1. Objetivo

Home Assistant em TVs Samsung (Tizen), de forma distribuível: qualquer pessoa com HA e uma TV Samsung pode usar.
O usuário desenha o dashboard da TV no próprio HA, pelo PC, e a TV mostra e obedece.

TV de referência (do autor): Samsung QN55Q80R (2019), Tizen 5.0, Chromium 63. Ela não fica na bancada: tudo é feito pela rede.

## 2. Componentes

| Nome | O que é |
|---|---|
| **Zen Board TV** | App web Tizen empacotado (`.wgt`). Código em TS moderno compilado com esbuild para `chrome63`. Usa as APIs da TV: `tvinputdevice` (todas as teclas do controle), `AVPlay` (vídeo por hardware), ciclo de vida (abrir com parâmetros), `systeminfo`. |
| **Zen Board HA** | O que o usuário instala no HA. Por dentro, duas peças: |
| ↳ integração (HACS) | Aba **Zen Board** no menu lateral (como Z2M/ESPHome). Lista e linka TVs, guarda o perfil de cada TV, cria o dashboard de cada TV, oferece ações e entidades para automações. Guarda dados no armazenamento do HA (entra no backup). |
| ↳ add-on instalador | Instala e atualiza o Zen Board TV na TV pela rede. Fica instalado (parado) para atualizar ou reinstalar se o certificado expirar ou a TV for resetada. |
| **núcleo** | Biblioteca compartilhada que desenha os cards. A mesma usada na TV, para o que aparece ser previsível. |

Fora do foco: HA em Docker comum ou Core (sem add-ons). Para eles, instalação manual do app.

## 3. Regras de produto (definidas pelo autor)

1. **Tudo pelo PC.** A TV só mostra um código; o link é feito na aba Zen Board.
2. **Só desenha depois de linkar.** Ao linkar, a TV informa o que é (versão Tizen/Chromium, resolução real, memória, codecs). Isso é o **perfil da TV**.
3. **O Zen Board sabe o quanto a TV aguenta.** Cada tipo de card declara o que precisa; o perfil diz o que a TV tem. Ex.: limite de vídeos simultâneos.
4. **Proporção, zoom e borda segura** por TV: detectados no link, o usuário pode sobrescrever.
5. **Desenho visual com as ferramentas nativas do HA.** Cada TV ganha um dashboard real do HA (ex.: `zenboard-sala`), editado no editor nativo. O Zen Board acrescenta uma *view de TV* que mostra a moldura da tela daquela TV.
   - Decidido: **editor nativo**. O seletor de cards do HA não pode ser filtrado, então incompatibilidade vira **aviso** (no card, na aba Zen Board) e a TV recusa o card. Sem bloqueio real.
6. A campainha (HA liga a TV e mostra a câmera) é o **ponto máximo**, não o foco. Vem por último.

## 4. Fluxo do usuário (alvo)

1. Instala o Zen Board HA e abre a aba Zen Board.
2. A aba encontra as TVs Samsung na rede; ele escolhe uma; o add-on instala o Zen Board TV.
3. O Zen Board TV abre com um código; ele digita o código no PC. TV linkada, perfil salvo.
4. "Desenhar dashboard" abre o editor nativo no dashboard daquela TV, com a moldura da TV.
5. A TV mostra o dashboard e atualiza ao vivo quando ele muda.

## 5. Estado atual (2026-12-13)

**O MVP funciona na TV de verdade, de ponta a ponta**, e foi além do escopo. Os três branches da onda 2
(`claude/integracao-mvp-fcec18`, `claude/tv-mvp-4f4224` e `claude/xenodochial-northcutt-20477d`) foram juntados
num monorepo com CI na onda 3 ([PR #1](https://github.com/maprolim/zen-board/pull/1)):

| Pasta | O que tem | Relatório |
|---|---|---|
| `custom_components/zenboard/` | Integração: aba Zen Board, link por código, um usuário do HA por TV (sem admin, só rede local), perfil com sobrescritas (proporção, zoom, borda), dashboard `zenboard-<id>`, WS `zenboard/profile`, desfazer o link. Na raiz do repositório porque o HACS e o hassfest só a procuram ali | `docs/protocolo-link.md` |
| `integration/` | Testes da integração (puros e com o HA) e `tv_sim.py` | |
| `core/` e `tv/` | Desenhista de cards e app Tizen: acha o HA na rede, link por código, layout igual ao da `sections`, ao vivo, direcional, segurança do OK, cards `thermostat`, `history-graph`, `picture-elements`, câmera (MJPEG) e `mini-graph` | `docs/tv-mvp.md` |

Já provado: view de TV no editor nativo (`docs/spike-editor.md`), instalação pelo caminho Samstream em ~2 s
(`docs/spike-tv.md`), tela lógica 1920×1080, WebSocket rápido, MJPEG das câmeras. Cards na TV hoje: `tile`, `entities`,
`button`, `heading`, `glance`, pilhas, `grid`, `thermostat`, `history-graph`, `picture-elements`, câmera e `mini-graph`.

## 6. Níveis de entrega

### MVP: **feito**

### v1 (must-have para distribuir)
Feito: view de TV, avisos de compatibilidade, cards principais, desfazer o link.
Falta:
- Editor: menu ⋮ do card fora do lugar dentro da moldura; a view e a TV se atualizarem sozinhas quando o perfil muda.
- Aba: renomear a TV, mostrar se está conectada, texto errado após relinkar, endpoint sem login só para a rede local.
- TV: token guardado com segurança, reconexão robusta, ícone do app, câmera fora da tela parar de tocar.
- **Add-on instalador** (caminho Samstream) e descoberta de TVs, incluindo a emissão do certificado.
- Distribuição: repositório público, licença, integração instalável pelo HACS, documentação, aviso de não afiliação,
  e-mail à Open Home Foundation, revisar prints que mostram o HA do autor.

### Nice-to-have
- **Campainha** (HA liga a TV e mostra o interfone) e ações para automação (`zenboard.show_camera`, trocar dashboard).
- Teclas do controle configuráveis (ex.: vermelho abre câmeras).
- Vários dashboards por TV, troca pelo controle; tela de detalhes (`more-info`) na TV.
- Câmera fluida: AVPlay com o RTSP do go2rtc (expor a porta 8554 do Frigate).
- Mais detalhes de cards: linhas especiais do `entities`, `visibility`, badges, `features` do tile.
- Loja Samsung.

## 7. Pendências a verificar

| Pendência | Situação |
|---|---|
| A TV liga pela rede? | Pelo HA no Wi-Fi **não ligou**. Pesquisa (`docs/pesquisa-rede-tv.md`): recomendação provisória **cabo + IP fixo + "Ligar com dispositivo móvel"**; o teste prático na TV decide. Bloqueia a campainha |
| Teclas enviadas pelo HA (`remote.send_command`) não chegam ao app | Antes das teclas configuráveis |
| O que acontece com o app quando o certificado expira (13/12/2027) | Observar; o add-on deve reinstalar com certificado novo |
| Limite de DUIDs por certificado (relatos de 10 ou 50) | Antes do add-on instalar em várias TVs |
| Emitir o certificado Samsung sem o Tizen Studio (fluxo do Samstream) | No add-on |
| `homeassistant.local` (mDNS) na TV | Não testado; a varredura por IP funciona |
| Marca: e-mail à Open Home Foundation | Antes de publicar |

Resolvidas (detalhes nos relatórios): resolução lógica, vídeo, caminho Samstream, view no editor, loja (adiada),
ferramentas de instalação, CORS do link.

## 8. Próximas ondas

Esta sessão cuida só do planejamento base. Cada trabalho abaixo roda na sua própria sessão. As sessões fazem as
perguntas na própria conversa.

### Onda 3: consolidar: **feita** ([PR #1](https://github.com/maprolim/zen-board/pull/1))
- **K. Juntar e organizar.** Mesclar os três branches em `main` (decisão do autor), monorepo (`core/`, `tv/`,
  `integration/`, `addon/`, `docs/`) e **CI no GitHub Actions** rodando `tsc`, os testes do núcleo e o pytest da
  integração com o HA atual. O CI tira os testes pesados do PC do autor. Precisa do repositório no GitHub.

### Onda 4: v1 (em paralelo, depois da K)
| Sessão | Faz | Pastas |
|---|---|---|
| **G. Editor e aba** | Menu ⋮, perfil ao vivo (evento da integração + view e TV atualizando sozinhas), renomear, status conectado, endpoint só LAN | `custom_components/`, `integration/` |
| **I. Add-on instalador** | Add-on do HA OS com o caminho Samstream: emitir certificado (login Samsung uma vez no navegador), assinar, instalar e atualizar o app; API para a aba listar TVs | `addon/` |
| **T. TV robusta** | Token seguro, reconexão, ícone, câmera fora da tela, sinal de conectado para a aba | `core/`, `tv/` |

Depois de G e I: a aba ganha "Instalar na TV" usando a API do add-on.

### Onda 5: distribuir
- **J.** Repositório público, licença, HACS, documentação, aviso de não afiliação, e-mail à OHF.

### Onda 6: nice-to-have
Campainha (depois do teste de rede), teclas configuráveis, vários dashboards, câmera fluida, loja.

## 9. O que depende do autor

- **Agora:** fazer o teste de rede da TV (sessão de pesquisa de rede); decidir nome, visibilidade e licença do
  repositório no GitHub (sugestão: `zen-board`, Apache-2.0, como o Samstream); autorizar a mesclagem dos branches.
- IP fixo para o PC e para a TV (reserva de DHCP no MikroTik).
- Senhas dos certificados, sempre digitadas por ele num terminal; login na conta Samsung.
- Apagar o token de teste do spike da TV no HA.
- Olhar a TV quando um teste pedir.

Todo o resto (código, testes, HA de produção com autorização, pesquisa) as sessões fazem sozinhas.
