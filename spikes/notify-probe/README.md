# Notification probe (spike, not part of the product)

Answers one question on the real TV (Tizen 5.0): does a **web service app** with a developer certificate run, and
does `webapis.postPlainNotification` draw the native banner **over another app** (Netflix)?

It reuses Zen Board's app id (`ZenBoardTV.ZenBoard`, version 0.1.0) because the installer add-on only accepts that id.
It replaces Zen Board on the TV; reinstall the release afterwards (installer: delete the upload, Install, replace off).

1. `python -c "import zipfile;z=zipfile.ZipFile('notify-probe.wgt','w',zipfile.ZIP_DEFLATED);[z.write(f) for f in ['config.xml','index.html','service.js','icon.png']]"`
2. Installer UI: upload `notify-probe.wgt`, Install.
3. The app shows what exists (`webapis`, `postPlainNotification`, `tizen.notification`) and starts the service.
4. With Netflix playing: `curl "http://<tv-ip>:8099/notify?t=Door&m=Someone%20is%20at%20the%20door"` (the service answers with its state as JSON).
