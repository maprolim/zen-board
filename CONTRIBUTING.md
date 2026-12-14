# Contributing

Issues and pull requests are welcome. For a larger change, open an issue first to agree on the approach.

## Setup

Keep it light: CI runs the heavy checks, so you only need what your change touches.

| Part | Needs | Commands |
|---|---|---|
| TV app and core (`tv/`, `core/`) | Node 24 | `cd tv && npm ci && npm run check && npm test && npm run build` (the app lands in `tv/app/`) |
| Integration (`custom_components/zenboard/`) | Python 3.14 | `pip install -r integration/requirements-test.txt && python -m pytest integration/tests` |
| Installer add-on (`addon/`) | Python 3.12+, `aiohttp`, `cryptography` | `cd addon && python -m pytest`; run it with `cd addon/app && ZB_DATA=./data ZB_TRUST_ALL=1 python -m installer` |

`integration/tools/tv_sim.py` links a fake TV without a real one. `tv/dev.mjs` serves the TV app to a browser or a
TV in developer mode without reinstalling (see [docs/tv-mvp.md](docs/tv-mvp.md)).

The TV runs Chromium 63: the app is compiled for `chrome63`, so avoid newer browser APIs in `tv/` and `core/`.

## Rules

- **English only** in code, comments, docs and commits. User-facing strings are translated in the `i18n/pt-BR`
  files. `scripts/check_english.py` fails CI on Portuguese elsewhere; mark an intended line with `lang-ok`.
- Small, focused pull requests. Add a test for new logic.
- Do not commit certificates (`.p12`), tokens, passwords or your own IPs and entity names.

## CI

Every pull request runs: the English-only check, `tsc` and the core/TV tests and the unsigned `.wgt` build, the
integration tests against Home Assistant, hassfest and the HACS validation. The add-on image is built by
`.github/workflows/addon.yml`.

## Releases

Maintainers push a tag `vX.Y.Z` (or `vX.Y.Z-beta.N` for a pre-release). `.github/workflows/release.yml` builds
`zenboard.zip` (integration, for HACS), `zenboard-tv.wgt` (unsigned TV app, for the add-on) and `SHA256SUMS`.
Update [CHANGELOG.md](CHANGELOG.md) first.
