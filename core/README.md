# core

Desenhista de cards da Zen Board: transforma a config Lovelace e o estado do HA em HTML para a TV
(layout igual ao da view `sections`, ícones, gráficos, ações e a segurança do OK). Não tem build nem
`node_modules` próprios: é compilado junto com o app em `tv/`, que traz as dependências.

## Testar

Os testes rodam direto no Node 24 (lê TypeScript sem compilar), a partir de `tv/`:

```sh
cd tv
npm test        # node ../core/test/*.test.ts
npm run check   # tsc com lib es2017: pega APIs que o Chromium 63 da TV não tem
```
