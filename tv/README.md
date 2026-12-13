# tv

Tizen web app (`ZenBoardTV.ZenBoard`) that runs on the Samsung TV: finds HA on the network, links by code
with the integration and draws the TV's dashboard with `core/`. MVP report: [docs/tv-mvp.md](../docs/tv-mvp.md).

## Build and test

Node 24.

```sh
npm ci
npm run check    # tsc (types only; lib es2017)
npm test         # core/ tests
npm run build    # builds app/ (the .wgt folder); --dev: app/ loads code pushed by dev.mjs
```

CI packs `app/` as `zenboard-tv-unsigned.wgt` (a job artifact). It does not install unsigned:
signing and installing on the TV is the Samstream path in [docs/spike-tv.md](../docs/spike-tv.md) (the add-on, in wave 4).

On the TV, without reinstalling: `node dev.mjs <port> push|unpush|eval|key` (see the header of `dev.mjs`).
