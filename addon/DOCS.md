# Zen Board Installer

Zen Board shows your Home Assistant dashboards on your Samsung TV. This add-on installs the Zen Board app on your TV and keeps it up to date: new versions, and renewing the Samsung developer certificates the app needs.

Installs and updates the **Zen Board** app on Samsung Tizen TVs, over the network, from Home Assistant.
It signs the app with your own Samsung developer certificates and installs it through the TV's developer
connection (sdb). It needs Home Assistant OS or Supervised (add-ons).

The add-on only runs while you use it: it stops itself after 15 minutes without use (option `idle_minutes`).
Start it again (or open it from the sidebar after starting it) to update the app, add a TV or renew the
certificates.

Zen Board is an independent project. It is not affiliated with, endorsed by or sponsored by Samsung, Home Assistant or the Open Home Foundation.

## Supported TVs

Tested on a Samsung QN55Q80R (2019, Tizen 5.0). Other Tizen TVs from 2017 on should work (the signing and
install code comes from [Samstream](https://github.com/Mrslimon/samstream), which reports Tizen 3 to 9),
but they are untested here.

## 1. Add the repository and install

1. **Settings → Add-ons → Add-on store → ⋮ → Repositories**, add `https://github.com/maprolim/zen-board`.
2. Install **Zen Board Installer**, start it and open it (**Open web UI**, or turn on *Show in sidebar*).

## 2. Turn on the TV's developer mode, pointing to Home Assistant

The TV only accepts the developer connection from one computer: the **developer host IP**. It must be the IP of
your Home Assistant host (the installer shows the expected IP next to each TV).

1. On the TV, open **Apps**.
2. With the remote, type **1 2 3 4 5** (on the number keys, or on the on-screen keypad that some remotes open).
3. Turn **Developer mode** on, set **Host PC IP** to your Home Assistant's IP and press **OK**.
4. **Restart the TV completely**: unplug it for 30 seconds, or hold the power button until the logo appears.
   Turning it off with the remote is not enough.

The installer reads the TV's developer mode and host IP over the network and says what is wrong. A TV that
was set up for Tizen Studio on a PC must be switched to Home Assistant's IP; only one host works at a time.

## 3. Find the TV

Press **Search the network** (SSDP), or type the TV's IP and press **Add by IP**. Then press **Check**: it reads
the TV's ID (DUID) and whether Zen Board is installed. Once checked, a TV is one row even when its address
changes (cable to Wi-Fi, a new DHCP lease): the row shows the current address (with "cable" or "Wi-Fi" when the
TV reports it), the other addresses it has had, and tries them when the current one does not answer. Give the TV a fixed IP in your router if you can.

## 4. Certificates

Samsung TVs only install apps signed with a Samsung **author** certificate (who made the package) and a
**distributor** certificate that lists the TV's DUID. Both last about one year. There are two ways to get them.

### Sign in to Samsung (recommended)

1. Check every TV first (the certificate lists the checked TVs).
2. Press **Sign in to Samsung**. The installer shows a one-line command.
3. Run it on the computer where you use the browser:
   - Windows (PowerShell): `irm http://<HA-IP>:8737/signin/<code>/helper.ps1 | iex`
   - macOS / Linux: `curl -fsSL http://<HA-IP>:8737/signin/<code>/helper.py | python3 -`
4. Your browser opens Samsung's sign-in page. Sign in with your Samsung account (create one for free if needed).
5. The installer asks Samsung for the certificates and shows them as ready.

Why a command on the computer: Samsung's sign-in only returns to `http://localhost:4794` on the computer with
the browser. The command listens there once, relays Samsung's answer to the add-on and ends. It installs
nothing. Your Samsung password is typed only on Samsung's page; the add-on receives a short-lived access token,
uses it for the two certificate requests and does not keep it. The code in the command expires after
15 minutes and works once.

Adding a TV later: check it and sign in again. The new distributor certificate lists the old TVs and the new
one; the author certificate is kept (renewed with the same key when it is close to expiring), so installed apps
keep updating.

### Import .p12 files

If you already have Samsung certificates from Tizen Studio's Certificate Manager (`author.p12` and
`distributor.p12`, usually in `SamsungCertificate/<profile>/`), press **Import .p12 files**, pick each file and
type its password. The password is only used to open the file. The distributor must list the TV's DUID.

### Where they are kept

In the add-on's private storage (`/data`), included in Home Assistant backups of the add-on. **Export** downloads
a password-protected `.p12` copy. Treat backups and exports as secrets: they hold the signing keys.

## 5. Install, update, reinstall

- **Install** downloads the latest Zen Board TV release from GitHub, signs it for the TV and installs it
  (a few seconds), then opens it on the TV.
- While an action runs the TV shows a spinner and the step; afterwards a green or red result line stays until
  the next action. Installing is one step on the TV, so there is no percentage.
- **Up to date** replaces the install button when the TV already has the latest release (Reinstall stays).
- **Update to x.y.z** appears when a newer release exists. The app keeps its link to Home Assistant.
- **Reinstall** removes the app first. Use it when the TV refuses an update, e.g. the app was signed with
  another author certificate. The TV must be linked again in the Zen Board tab.
- Option `app_channel: beta` also offers pre-releases. *Use a local package* installs a `.wgt` you built
  (development).

**When the certificates expire** (the installer warns 30 days before): sign in to Samsung again, then press
**Reinstall** or **Update** on each TV so the app carries the new signature. A TV reset to factory settings
loses developer mode and the app: turn developer mode on again and press **Install**.

## Troubleshooting

| Message | What to do |
|---|---|
| Developer mode points to another IP | Set the TV's Host PC IP to Home Assistant's IP and restart the TV completely (step 2). |
| The TV refused the connection | Same as above. Also make sure no PC (Tizen Studio, `sdb`) is connected to the TV: it accepts one connection at a time. |
| Not in the certificate | Check the TV and sign in to Samsung again. |
| "Invalid format of certificate in signature" | The TV's clock is wrong (often 1970 when its time server is blocked). Fix the date on the TV. |
| Error 118 on install | Usually a certificate that does not list the TV, or an expired certificate. |
| The TV asks "Allow?" | Zen Board (or another Home Assistant integration) asking for the TV's remote; accept it. It does not affect the installer. |

## API for the Zen Board tab

The installer listens on port **8737** of the Home Assistant host (host network). Home Assistant Core
(`127.0.0.1`) and the Supervisor's Ingress may call every endpoint; other addresses on the LAN only reach the
sign-in relay (`/signin/<code>`), which needs a live one-time code. All bodies are JSON. Errors answer HTTP 400
with `{"error": "<code>", "message": "<English text>", ...details}`; the codes are listed below.

The add-on is usually stopped. The tab starts it with `hassio.addon_start` (slug `<repo-hash>_zenboard_installer`,
see `GET /addons` on the Supervisor) and waits for `GET /api/status` to answer.

| Method and path | What it does |
|---|---|
| `GET /api/status` | `{api: 1, app_id, addon_version, certificates: {author, distributor}, uploaded_version, channel}`. Each certificate is `null` or `{not_after, days_left, expired, expiring, source, duids?}`. |
| `GET /api/release` | Latest release on the configured channel: `{tag, version, prerelease}`. |
| `GET /api/tvs[?discover=1]` | Known TVs; with `discover=1`, also an SSDP search (3 s). Each TV (one per physical TV): `{id, ip, ips, link, name, model, reachable, developer_mode, developer_ip, host_ip, developer_ip_ok, duid, tizen, installed_version, covered}`. |
| `POST /api/tvs` `{ip}` | Add a TV by IP (it must answer on port 8001). |
| `DELETE /api/tvs/<ip>` | Forget a TV. `<ip>` here and in the next routes may be the TV's `id` (its DUID once checked, else its IP) or any address it has had. `link` is `"wired"`, `"wireless"` or empty; `ips` lists the known addresses, current first. |
| `GET /api/tvs/<ip>/progress` | `{step}` of the running check or install (`probe`, `read`, `download`, `sign`, `send`, `launch`), else `null`. |
| `POST /api/tvs/<ip>/check` | Read DUID, Tizen version and installed Zen Board version over sdb. |
| `POST /api/tvs/<ip>/install` `{source?: "release"\|"upload", replace?: bool, launch?: bool}` | Sign and install. `replace` uninstalls first if the update is refused. Answers `{ok, version, log: [lines], tv}`. |
| `POST /api/certs/signin` `{tvs?: [ip]}` | Start a Samsung sign-in for checked TVs. Answers `{code, status, duids, windows, unix}`: the helper commands. |
| `GET /api/certs/signin/<code>` | `{status: waiting\|issuing\|done\|error, error, duids, certificates}`. |
| `POST /api/certs/import` (multipart `role`, `file`, `password`) | Import an author or distributor `.p12`. |
| `POST /api/certs/export` `{role, password}` | Download a `.p12` copy. |
| `POST /api/app/upload` (raw `.wgt` body) / `DELETE /api/app/upload` | Use a local package instead of the release. |

Error codes: `dev_mode_off`, `wrong_dev_ip` (with `developer_ip`, `host_ip`), `tv_unreachable`, `sdb_refused`,
`sdb_failed`, `no_cert`, `cert_expired` (with `role`), `duid_not_covered` (with `duid`), `install_failed`
(with `log`), `no_release`, `bad_package`, `bad_p12`, `not_author`, `not_distributor`, `no_tv`, `unknown_code`,
`too_many_tries`, `signin_failed`, `samsung_refused`, `bad_ip`, `bad_request`, `forbidden` (HTTP 403).

## Credits

The sdb client, the package signing and the Samsung certificate requests are vendored from
[Samstream](https://github.com/Mrslimon/samstream) (Apache-2.0, by Islam Ahmady); see
`app/installer/vendor/samstream/NOTICE.md`. Samsung's sign-in and certificate service are undocumented and
may change.
