# Changelog

## 0.1.3

- Sign in to Samsung: the helper command no longer hangs or stops when the browser opens an idle or aborted
  connection to `localhost:4794` before the real answer (Chrome and Edge do this). Both the PowerShell and the
  Python helper now ignore such connections, and tell you if Home Assistant did not accept the sign-in.
- The Copy button now copies inside Home Assistant's iframe and on plain http pages (it did nothing there but said
  "Copied"). The page script is no longer served from the browser cache after an update.

## 0.1.2

- The add-on's own version next to the title (from the Supervisor build, not hard-coded).
- A short description of what the add-on does at the top of the page.
- One row per TV, however many addresses it has had (for example cable and Wi-Fi). TVs are keyed by their
  DUID once checked; old entries of the same TV are merged on start, keeping the newest address and facts.
  The row shows the current address with "cable" or "Wi-Fi" and tries the other known addresses when the
  current one does not answer.
- No "Install" or "Update" button when the installed version is the latest release: it says "Up to date"
  (Reinstall stays).
- Clear progress and outcome for every action: a spinner and the current step ("Signing...", "Sending to the TV
  and installing...") while it runs, then a result line that stays until the next action ("Installed 0.4.0 at
  01:48" or the reason it failed). One main button per state (turn on the TV and Check, Check, Install, Update,
  Sign in to Samsung), and a plain status per TV with its next step.

## 0.1.1

- The UI follows the Home Assistant language instead of the browser's.
- "Sign in to Samsung" checks the TVs itself and says why a TV is not ready.

## 0.1.0

- First version: TV discovery (SSDP and by IP), developer mode check, Samsung sign-in through a helper
  command, `.p12` import and export, signing and installing the Zen Board TV app from GitHub releases or a
  local package, update and reinstall, English and Brazilian Portuguese UI, stops itself when idle.
