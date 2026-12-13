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
