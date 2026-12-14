# Zen Board Installer (Home Assistant add-on)

Installs and updates the Zen Board TV app on Samsung Tizen TVs over the network: finds the TVs, gets your
Samsung developer certificates (one sign-in in your browser, or import `.p12` files), signs the app and
installs it. It stops itself when idle.

See [DOCS.md](DOCS.md) for setup, the TV's developer mode and the API the Zen Board tab uses.

Development: `cd addon/app && ZB_DATA=./data ZB_TRUST_ALL=1 python -m installer` (Python 3.12+ with `aiohttp`
and `cryptography`), then open http://localhost:8737. Tests: `cd addon && python -m pytest`.
