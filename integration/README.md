# integration

Tests and tools for the HA integration. The code lives in
[`custom_components/zenboard/`](../custom_components/zenboard/), at the repository root, which is where
HACS and hassfest look for it. Link protocol: [docs/link-protocol.md](../docs/link-protocol.md).

## Test

```sh
python -m pytest integration/tests          # test_logic.py runs without HA; test_init.py is skipped
```

The HA test (`test_init.py`) needs `pytest-homeassistant-custom-component` (Python 3.14,
`integration/requirements-test.txt`) and runs in CI, which also runs hassfest and the HACS validation.

## Install

HACS (custom repository, Integration category) or copy `custom_components/zenboard/` into HA's
`config/custom_components/` folder and restart. Without Samba/SSH: see the end of `docs/link-protocol.md`.

`tools/tv_sim.py`: a fake TV to test the link without a TV (`pip install websockets`).

## Updating and stale browsers

Bump `VERSION` in `__init__.py` and `manifest.json` on every change under `www/`: the extra JS URL, the panel URL and every
module import carry `?v=<version>` (a test enforces it), so a browser fetches new files after Home Assistant restarts.
HA serves `www/` without `Cache-Control`, so a tab opened before the restart keeps the old modules until it reloads.
If the editor still shows old behaviour: close the dashboard tab and open it again (hard reload: Ctrl+Shift+R), or clear
the site data for the HA address (Chrome: lock icon → Site settings → Clear data).
