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

## 5. Níveis de entrega

### MVP (prova de que funciona, só na TV do autor)
- Zen Board TV instalado à mão (Tizen Studio), conecta no HA, desenha um dashboard *sections* com `tile`, `entities`, `button`, `heading`, estado ao vivo, navegação pelo direcional.
- Integração com aba Zen Board: link por código, perfil da TV salvo, cria e escolhe o dashboard da TV.
- Zoom e proporção aplicados a partir do perfil.

### v1 (must-have para distribuir)
- View de TV no editor nativo (moldura, zoom, borda segura).
- Regras de capacidade e avisos de compatibilidade.
- Mais cards: `glance`, `grid`, `thermostat`, `picture-entity` com câmera (AVPlay).
- Add-on instalador e descoberta de TVs na rede.
- Reconexão robusta, token guardado com segurança, desfazer o link.
- Documentação de instalação; repositório público; integração instalável pelo HACS.

### Nice-to-have
- Teclas do controle configuráveis (ex.: vermelho abre câmeras).
- Ações para automação (`hat.show_camera`, trocar dashboard) e a **campainha** (liga a TV e mostra o interfone).
- Vários dashboards por TV, troca pelo controle.
- Espelho ao vivo enquanto edita, com destaque na TV.
- Loja Samsung.

## 6. Pendências a verificar

| Pendência | Onde se resolve |
|---|---|
| Resolução lógica que o app recebe (1920×1080 numa TV 4K?) e o que dá para ler do aparelho | Spike TV |
| `AVPlay` com os streams do Frigate / go2rtc | Spike TV |
| A TV liga pela rede (Wake-on-LAN / SmartThings) | Antes da campainha |
| View personalizada no editor nativo: editar cards e arrastar e soltar funcionam? | Spike editor |
| Validade do certificado de desenvolvedor Samsung; dá para assinar e instalar a partir de um add-on? | **Pesquisada** (`docs/pesquisa-distribuicao.md`). Validade ~1 ano (não oficial). Assinar e instalar a partir de add-on é viável (Samstream faz), com um login Samsung único no navegador. **Falta testar**: o que acontece ao app quando o certificado expira; limite de DUIDs (relatos de 10 ou 50). Fechar no spike TV |
| Loja Samsung para pessoa física no Brasil; uso da marca "Home Assistant" no nome | **Pesquisada.** Loja: conta "Individual" existe, mas vendedor público só publica nos EUA; Brasil exige contrato de Partner; risco com servidor local. Adiada. Marca: sem política de nomes publicada; evitar "Home Assistant"/logo no nome, nome escolhido: "Zen Board" (sem "Home Assistant" no nome) + aviso de não afiliação. **Falta**: e-mail à Open Home Foundation antes de publicar |
| Ferramentas comunitárias de instalação em Tizen | **Pesquisada.** Todas exigem modo desenvolvedor + certificado Samsung. Samstream (HA, Apache-2.0) é o melhor modelo; decidir se reaproveita `aiosamstream` ou usa a CLI do Tizen no add-on (onda 3, sessão I) |

## 7. Como o trabalho é dividido

Esta sessão cuida só do planejamento base. Cada trabalho abaixo roda na sua própria sessão.

### Onda 1: tirar os riscos (em paralelo)

| Sessão | Faz | Depende do autor? | Esforço |
|---|---|---|---|
| **A. Spike TV** | Tizen Studio, certificado, "Olá" na TV pela rede; mede o perfil real; testa teclas, WebSocket do HA e AVPlay com uma câmera do Frigate. Pasta `spikes/tv/`. | **Sim**: ir à TV uma vez (modo desenvolvedor com o IP do PC), login na conta Samsung, olhar a tela. | 2 a 4 h do autor |
| **B. Spike editor** | HA de teste local (Docker), view personalizada com moldura de TV, verificar o que o editor nativo permite (editar card, arrastar, avisos). Pasta `spikes/editor/`. | Não, se houver Docker no PC. Nada no HA de produção. | 1 a 2 dias |
| **C. Pesquisa** | Certificado, loja, marca, ferramentas de instalação, assinatura pelo add-on. Escreve `docs/pesquisa-distribuicao.md`. | Não | 2 a 3 h |

### Onda 2: MVP (depois da onda 1)
- **D. Repositório**: `git init`, estrutura do monorepo (`tv/`, `core/`, `integration/`, `addon/`, `docs/`), build esbuild `chrome63`. Precisa do autor para decidir nome e visibilidade no GitHub.
- **E. Núcleo + Zen Board TV MVP** (usa A).
- **F. Integração MVP** (usa B): aba, link por código, perfil, dashboard por TV.
E e F em paralelo, cada uma em seu worktree. Esforço: 1 a 2 semanas de noites.

### Onda 3: v1
- **G.** View de TV e avisos de compatibilidade.
- **H.** Cards de câmera com AVPlay e mais cards.
- **I.** Add-on instalador e descoberta.
- **J.** Distribuição (HACS, docs, repositório público).

### Onda 4: nice-to-have
Campainha, teclas configuráveis, vários dashboards, loja.

## 8. O que depende do autor

- Uma ida à TV com o controle (modo desenvolvedor, IP do PC). Ideal: IP fixo para o PC e para a TV.
- Login na conta Samsung no Tizen Studio (credencial é sempre do autor).
- Criar o token de acesso do HA quando um teste precisar (nunca colar em chat).
- Olhar a TV quando um teste pedir (talvez dispense: o DevTools remoto pode tirar print do app, a verificar).
- Decisões: nome e visibilidade do repositório, licença.

Todo o resto (código, testes no PC, HA de teste, pesquisa) as sessões fazem sozinhas.
