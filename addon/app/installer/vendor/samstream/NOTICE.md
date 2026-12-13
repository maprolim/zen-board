# Vendored from Samstream

These files come from [Samstream](https://github.com/Mrslimon/samstream) by Islam Ahmady,
`lib/aiosamstream/src/aiosamstream/`, commit `f151b42`, under the Apache License 2.0 (`LICENSE` in this
folder). Samstream credits PatrickSt1991/tizen-sdb (MIT) for the sdb protocol and the signature layout.

Changes made for Zen Board:

- `sdb.py`: `SDB_PORT` defined here instead of `const.py`; banner, key comment and the temporary file name
  on the TV say `zenboard`.
- `apps.py`: only the `vd_applist` parser is kept (the list of known store apps is removed).
- `__init__.py`: empty, so the folder imports without the rest of the library.
- `signing.py`, `samsung_cert.py`, `exceptions.py` and `ca/`: unchanged.
