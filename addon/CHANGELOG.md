# Changelog

## 0.1.2

- One row per TV, however many addresses it has had (for example cable and Wi-Fi). TVs are keyed by their
  DUID once checked; old entries of the same TV are merged on start, keeping the newest address and facts.
  The row shows the current address with "cable" or "Wi-Fi" and tries the other known addresses when the
  current one does not answer.
- No "Install" or "Update" button when the installed version is the latest release: it says "Up to date"
  (Reinstall stays).

## 0.1.1

- The UI follows the Home Assistant language instead of the browser's.
- "Sign in to Samsung" checks the TVs itself and says why a TV is not ready.

## 0.1.0

- First version: TV discovery (SSDP and by IP), developer mode check, Samsung sign-in through a helper
  command, `.p12` import and export, signing and installing the Zen Board TV app from GitHub releases or a
  local package, update and reinstall, English and Brazilian Portuguese UI, stops itself when idle.
