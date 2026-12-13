"""Run the installer: `python -m installer`.

In the add-on, data and options live in /data. For development on a PC:
`ZB_DATA=./data ZB_TRUST_ALL=1 python -m installer` (ZB_TRUST_ALL lets any address use the API).
"""

import json
import logging
import os
from pathlib import Path

from aiohttp import web

from .server import make_app

PORT = 8737


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("aiohttp.access").setLevel(logging.WARNING)
    data = Path(os.environ.get("ZB_DATA", "/data"))
    options_file = data / "options.json"
    options = json.loads(options_file.read_text()) if options_file.exists() else {}
    options["port"] = PORT
    app = make_app(data, options, trust_all=os.environ.get("ZB_TRUST_ALL") == "1")
    web.run_app(app, host=os.environ.get("ZB_HOST", "0.0.0.0"), port=PORT, print=None)  # noqa: S104  # host network: the guard filters callers


if __name__ == "__main__":
    main()
