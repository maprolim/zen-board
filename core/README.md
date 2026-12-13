# core

Zen Board's card renderer: turns the Lovelace config and HA's state into HTML for the TV
(same layout as the `sections` view, icons, charts, actions and the OK safety rules). It has no build or
`node_modules` of its own: it is compiled together with the app in `tv/`, which brings the dependencies.

## Test

The tests run directly on Node 24 (which reads TypeScript without compiling), from `tv/`:

```sh
cd tv
npm test        # node ../core/test/*.test.ts
npm run check   # tsc with lib es2017: catches APIs the TV's Chromium 63 lacks
```

UI strings are in English in the code; the pt-BR translation is in `src/i18n/pt-BR.ts`.
