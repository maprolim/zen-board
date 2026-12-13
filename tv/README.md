# tv

App web Tizen (`ZenBoardTV.ZenBoard`) que roda na TV Samsung: acha o HA na rede, faz o link por código
com a integração e desenha o dashboard da TV com o `core/`. Relatório do MVP: [docs/tv-mvp.md](../docs/tv-mvp.md).

## Compilar e testar

Node 24.

```sh
npm ci
npm run check    # tsc (só tipos; lib es2017)
npm test         # testes do core/
npm run build    # gera app/ (a pasta do .wgt); --dev: app/ carrega o código enviado pelo dev.mjs
```

O CI empacota `app/` como `zenboard-tv-unsigned.wgt` (artefato do job). Ele não instala sem assinatura:
assinar e instalar na TV é o caminho Samstream de [docs/spike-tv.md](../docs/spike-tv.md) (o add-on, na onda 4).

Na TV, sem reinstalar: `node dev.mjs <porta> push|unpush|eval|key` (cabeçalho do `dev.mjs`).
