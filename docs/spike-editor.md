# Spike editor: view de TV no editor nativo do HA

Sessão B da onda 1, 2026-12-13. Código em `spikes/editor/`, prints em `spikes/editor/prints/`.

## Resumo

**Dá certo.** A view de TV (`custom:zenboard-tv-view`) não recria nada do editor: ela põe a view `sections`
nativa do HA dentro de uma moldura da TV. Adicionar, editar, arrastar e apagar cards são os do próprio HA.
O frontend do HA monta as seções para qualquer view que tenha `sections:` no config, seja qual for o tipo,
e é isso que torna possível embrulhar a view nativa.

Recomendação: **seguir com a view personalizada que embrulha a `sections`.** A alternativa ("sections normal +
moldura de outro jeito") não é necessária. O único defeito achado (menus de card fora do lugar) tem conserto
local, listado abaixo.

## Onde foi testado

- **HA de produção do autor** (2026.12.2), com autorização dele. O PC é limitado: não tem Docker nem WSL, e
  instalar os dois pesaria demais. O `docker-compose.yml` em `spikes/editor/` fica para quem tiver Docker.
- O que entrou no HA: os arquivos `www/zenboard/zenboard-tv-view.js` e `zenboard-check.js`, um recurso de
  dashboard (`/local/zenboard/zenboard-tv-view.js?v=9`) e o dashboard `zenboard-sala` (só admin), com uma view
  de TV e uma view `sections` normal com os mesmos cards, para comparar. Sem reinício e sem editar o `configuration.yaml`.
- **Limpeza feita** ao fim do teste: dashboard, recurso e os dois arquivos removidos. Sobrou só a pasta vazia
  `www/zenboard/` (a ferramenta do HA não apaga pastas; não ocupa nada).
- A integração Python (`spikes/editor/zenboard/`) **não rodou**: a ferramenta do HA não grava em
  `custom_components`. A view usa um perfil fictício embutido quando o comando `zenboard/profile` não existe.

## Resultados

| Verificação | View de TV | `sections` normal | Como foi visto |
|---|---|---|---|
| Moldura 16:9, conteúdo em 1920×1080 escalado | Funciona | n/a | print 00, 01 |
| Zoom e borda segura configuráveis (`zenboard: {zoom, safe_area}` na view) | Funciona (zoom 1.5, borda 10%) | n/a | print 05 |
| Linha "fim da tela da TV" no modo de edição | Funciona | n/a | print 01 |
| Adicionar card pelo seletor (por entidade e por cartão) | Funciona, salvo | Igual | Markdown adicionado na seção 1 |
| Editar card (lápis → editor visual → Salvar) | Funciona, salvo | Igual | `text_only: true` gravado no config |
| Arrastar e soltar **dentro** da seção | Funciona, salvo | Igual | Markdown movido para antes do mapa |
| Arrastar **entre** seções | Funciona, salvo (teste do autor com mouse no Chrome) | Não testado com mouse | Câmera movida de Câmeras para Sala; confirmado no config. O arraste simulado do navegador do Claude não serve para esse caso (falhou nas duas views) |
| Cards dentro da borda segura | Funciona (depois do conserto do item 4 abaixo) | n/a | print 06 (Chrome do autor) |
| Rolagem dentro da borda segura (cards além da tela) | Funciona, com roda do mouse; a TV inteira cabe na janela | n/a | print 07, 08 |
| Larguras por seção (ex.: 2/4, 1/4, 1/4) | Funciona: `max_columns: 4` na view e `column_span` em cada seção | Igual | print 07 |
| Apagar card (menu ⋮ → Excluir, com Desfazer) | Funciona, salvo | Igual | Mapa apagado |
| Menus do card (⋮) | **Abre minúsculo e fora do lugar** (canto superior esquerdo) | Normal | print 03 |
| Aviso de incompatibilidade ao vivo | Funciona: faixa no topo e contorno vermelho no card; atualiza ao adicionar, mover ou apagar | n/a | print 02, 04 |

### Avisos de compatibilidade

- A regra fica em `zenboard-check.js` (função pura, com teste: `node spikes/editor/test-check.mjs`).
  Hoje ela marca dois casos: tipo de card fora da lista do perfil (ou `custom:`) e vídeo ao vivo acima de `max_live_video`.
- A view chama a regra a cada mudança do config e mostra o resultado em dois lugares: uma faixa com a lista
  (seção e card) e um contorno tracejado no card. A aba Zen Board (`zenboard-panel.js`) usa a mesma função
  para listar os avisos, mas não rodou porque depende da integração.
- O seletor de cards continua oferecendo tudo, como já estava decidido: o aviso não bloqueia nada.

### Defeitos e limites achados

1. **Menus dentro da moldura ficam fora do lugar.** A escala usa `zoom` do CSS, e o menu ⋮ do card é
   posicionado como se não houvesse escala. Os diálogos (seletor e editor de card) não sofrem com isso, porque
   abrem fora da moldura. Consertos a testar na onda 3, em ordem: (a) no modo de edição, desenhar a moldura
   e a linha do fim da tela sobre o conteúdo em tamanho real, sem escalar; (b) compensar a escala nos menus.
2. **Pontos frágeis (detalhes internos do frontend do HA):**
   - A view força o carregamento da `hui-sections-view` criando uma `hui-view` escondida.
   - O contorno usa `hui-section._cards`, que é um campo privado.
   - Os dois têm o comentário `shortcut:` no código. Quebram se o HA renomear essas peças; dá para detectar
     num teste por versão do HA.
3. **Escala pequena em tela estreita.** No painel do navegador do Claude (≈650 px), a TV em 1920 px aparece a
   ~0,34× e os controles de edição ficam minúsculos. Num monitor comum (≈1600 px úteis) fica ~0,8×. O defeito 1, opção (a), resolve isso também.
4. **Cards fora da borda segura: corrigido no spike.** O autor viu no Chrome os cards passando do retângulo vermelho
   e decidiu: o espaço útil de edição tem que estar dentro da proporção da TV. Consertos feitos:
   - a tela recebe recuo igual à borda segura, então as seções só se distribuem dentro dela;
   - o cabeçalho e o rodapé da view ("Adicionar título / emblema / rodapé"), que só aparecem no modo de edição e
     que a TV não desenha, ficam escondidos dentro da moldura (estilo injetado na `hui-sections-view`; `shortcut:` no código);
   - a área dentro da borda segura tem rolagem própria (pedido do autor): o que passa da tela aparece rolando,
     como a TV fará com o direcional. A moldura se limita à altura da janela, então a TV inteira fica visível.
   Sobra: a barra de cada seção (≡ ⋮) e o botão "+" ainda ocupam um pouco de altura só no modo de edição.
   O bloco "adicionar seção" fica no fim da rolagem.
5. **Criar o dashboard pelo Python não tem API pública.** A coleção de dashboards do HA não fica em `hass.data`.
   Caminho escolhido: a aba Zen Board cria o dashboard pelo WebSocket público (`lovelace/dashboards/create`
   + `lovelace/config/save`), como admin. Código em `zenboard-panel.js`, ainda sem rodar.

### Como deixar cards mais largos, mais estreitos ou mais compactos

Tudo pelo editor nativo do HA; a view de TV não muda nada aqui.

- **Largura da seção na linha:** nas configurações da view, "Número máximo de seções por linha" (`max_columns`, ex.: 4).
  Em cada seção, lápis → largura (`column_span`): 2 de 4 ocupa metade, 1 de 4 ocupa um quarto.
  Ex. do autor ("fileira 1 ocupa 2/4, fileiras 2 e 3 ocupam 1/4"): três seções lado a lado com `column_span` 2, 1 e 1.
- **Largura e altura do card dentro da seção:** card → lápis → aba **Layout**. Cada seção é uma grade de 12 colunas
  por "quarto" de largura (uma seção 2/4 tem 24). O card ocupa N colunas (`grid_options.columns`) e N linhas
  (`grid_options.rows`, 56 px cada). Card menor = mais cards por linha.
- **Cards compactos:** o `tile` sem recursos extras é o mais baixo; `heading` com estilo subtítulo também.
- **Zoom da TV** (`zenboard.zoom`) muda tudo de uma vez: com zoom 1.5 a TV de 1920 px vira 1280 px úteis e cabem
  menos seções por linha (3 em vez de 4).

## Como reproduzir

Com o HA de produção (como neste spike) ou com qualquer HA de teste:

1. Copie `spikes/editor/zenboard/www/zenboard-tv-view.js` e `zenboard-check.js` para `config/www/zenboard/`.
2. Configurações → Painéis → Recursos: adicione `/local/zenboard/zenboard-tv-view.js?v=9` como "Módulo JavaScript".
3. Crie um dashboard e, no editor de YAML, ponha uma view assim:
   ```yaml
   views:
     - title: TV
       path: tv
       type: custom:zenboard-tv-view
       zenboard: { tv: sala, zoom: 1, safe_area: 0.05 }
       sections:
         - type: grid
           cards:
             - { type: heading, heading: Sala }
             - { type: map, entities: [zone.home] }   # gera aviso
   ```
4. Abra a view e entre no modo de edição. Arraste um card de uma seção para outra com o mouse e confira se ele
   continua lá depois de recarregar.

Com Docker: em `spikes/editor/`, rode `docker compose up -d` e abra `http://localhost:8123`. Esse caminho carrega também
a integração (aba Zen Board, perfil por WebSocket e os avisos na aba).

## O que ainda falta

- Arrastar entre seções com o mouse de verdade (5 minutos do autor, ou um teste com Playwright).
- Rodar a integração Python: aba lateral, `zenboard/profile` e criação do dashboard pela aba.
  Precisa de um HA onde dê para copiar `custom_components` (Samba/File editor no HA do autor, ou Docker).
- Consertar o defeito 1 (onda 3, sessão G).
- Aparência da rolagem dentro da moldura (o autor aceitou a versão atual, "podemos melhorar isso no futuro"):
  a barra fica dentro da borda segura e encolhe com a escala da moldura.
