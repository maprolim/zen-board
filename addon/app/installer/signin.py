"""Samsung sign-in through a small helper on the user's computer, then certificate issuing.

Samsung's sign-in page only redirects to http://localhost:4794/signin/callback, on the
computer with the browser. The helper (a PowerShell or Python script this add-on serves
with a one-time code in it) listens there, opens the sign-in page and relays the answer
to the add-on. The Samsung account's password is typed only on Samsung's page; the
short-lived access token is used for the two certificate requests and then dropped.
"""

from __future__ import annotations

import asyncio
import json
import secrets
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

import aiohttp
from cryptography.hazmat.primitives.asymmetric import rsa

from .certs import CertStore
from .errors import InstallerError
from .vendor.samstream.samsung_cert import (
    SamsungCertError,
    certificate_duids,
    new_state,
    parse_callback,
    request_author,
    request_distributor,
    sign_in_url,
)

SIGN_IN_TIMEOUT = 900.0
MAX_WRONG_CODES = 10
WRONG_CODE_WINDOW = 60.0
# A valid author certificate is kept unless it ends within this time.
AUTHOR_RENEW_BEFORE = timedelta(days=60)


@dataclass
class PendingSignIn:
    code: str
    duids: list[str]
    state: str = field(default_factory=new_state)
    expires: float = field(default_factory=lambda: time.monotonic() + SIGN_IN_TIMEOUT)
    status: str = "waiting"  # waiting -> issuing -> done | error
    error: dict[str, object] | None = None
    task: asyncio.Task | None = None

    def as_json(self) -> dict[str, object]:
        return {"code": self.code, "status": self.status, "duids": self.duids, "error": self.error}


class SignIns:
    def __init__(self, store: CertStore) -> None:
        self.store = store
        self.pending: dict[str, PendingSignIn] = {}
        self._misses: dict[str, list[float]] = {}

    def start(self, duids: list[str]) -> PendingSignIn:
        if not duids:
            raise InstallerError("no_tv", "Check at least one TV first: the certificate must list its DUID")
        self._expire()
        item = PendingSignIn(code=secrets.token_hex(8), duids=sorted(set(duids)))
        self.pending[item.code] = item
        return item

    def get(self, code: str) -> PendingSignIn | None:
        self._expire()
        return self.pending.get(code)

    def _expire(self) -> None:
        now = time.monotonic()
        for code in [c for c, item in self.pending.items() if item.expires < now and item.status != "issuing"]:
            del self.pending[code]

    def turned_away(self, remote: str) -> bool:
        now = time.monotonic()
        hits = [t for t in self._misses.get(remote, []) if now - t < WRONG_CODE_WINDOW]
        self._misses[remote] = hits
        return len(hits) >= MAX_WRONG_CODES

    def wrong_code(self, remote: str) -> None:
        self._misses.setdefault(remote, []).append(time.monotonic())

    def waiting(self, code: str, remote: str) -> PendingSignIn:
        """The sign-in a helper asks about; counts wrong guesses per address."""
        if self.turned_away(remote):
            raise InstallerError("too_many_tries", "Too many tries; wait a minute")
        item = self.get(code)
        if item is None or item.status != "waiting":
            self.wrong_code(remote)
            raise InstallerError("unknown_code", "Unknown or expired code; start the sign-in again")
        return item

    def url(self, item: PendingSignIn) -> str:
        return sign_in_url(item.state)

    def accept_callback(self, item: PendingSignIn, body: str, session: aiohttp.ClientSession) -> None:
        try:
            account = parse_callback(body, item.state)
        except SamsungCertError as err:
            item.status, item.error = "error", {"error": "signin_failed", "message": str(err)}
            raise InstallerError("signin_failed", str(err)) from err
        item.status = "issuing"
        item.task = asyncio.create_task(self._issue(item, account, session))

    async def _issue(self, item: PendingSignIn, account, session: aiohttp.ClientSession) -> None:
        try:
            certs = self.store.load()
            # Reuse the author key, so a renewed author certificate still updates installed apps.
            key = certs.author.key if certs.author else await asyncio.to_thread(
                rsa.generate_private_key, public_exponent=65537, key_size=2048
            )
            now = datetime.now(UTC)
            keep_author = certs.author is not None and certs.author.chain[0].not_valid_after_utc - now > AUTHOR_RENEW_BEFORE
            if not keep_author:
                author = await request_author(session, account, key)
                self.store.save("author", author, "samsung")
            # Keep the TVs the current distributor already covers.
            duids = set(item.duids)
            if certs.distributor is not None:
                duids |= set(certificate_duids(certs.distributor.chain[0]))
            distributor, profile = await request_distributor(session, account, key, sorted(duids))
            self.store.save("distributor", distributor, "samsung")
            self.store.save_device_profile(profile)
            item.duids = sorted(duids)
            item.status = "done"
        except SamsungCertError as err:
            item.status, item.error = "error", {"error": "samsung_refused", "message": str(err)}
        except Exception as err:  # noqa: BLE001  # reported to the UI
            item.status, item.error = "error", {"error": "signin_failed", "message": repr(err)}


def powershell_helper(base_url: str) -> str:
    """Windows helper: `irm <url> | iex`. Works on Windows PowerShell 5.1 without admin rights."""
    return POWERSHELL.replace("@BASE@", base_url)


def python_helper(base_url: str) -> str:
    """macOS / Linux helper: `curl -fsSL <url> | python3 -` (standard library only)."""
    return PYTHON.replace("@BASE@", json.dumps(base_url))


POWERSHELL = r"""# Zen Board: Samsung sign-in helper. Catches Samsung's answer on localhost:4794 and
# sends it to the Zen Board Installer add-on. Nothing is installed on this computer.
$ErrorActionPreference = 'Stop'
$base = '@BASE@'
$url = (Invoke-RestMethod -Uri $base).sign_in_url
$listener = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback, 4794)
$listener.Start()
Write-Host 'Zen Board: opening the Samsung sign-in page in your browser...'
Write-Host 'Waiting for the sign-in (close this window to cancel).'
Start-Process $url
try {
  $relayed = $false
  while (-not $relayed) {
    $client = $listener.AcceptTcpClient()
    # Browsers open idle or aborted connections ahead of the real request: a slow or broken one must not stop the wait.
    $client.ReceiveTimeout = 5000
    try {
      $stream = $client.GetStream()
      $reader = New-Object System.IO.StreamReader ($stream, [System.Text.Encoding]::ASCII)
      $first = $reader.ReadLine()
      if ($null -eq $first) { continue }
      $length = 0
      while ((($line = $reader.ReadLine()) -ne $null) -and ($line -ne '')) {
        if ($line -match '^Content-Length:\s*(\d+)') { $length = [int]$Matches[1] }
      }
      $chars = New-Object char[] $length
      $read = 0
      while ($read -lt $length) { $read += $reader.Read($chars, $read, $length - $read) }
      $body = -join $chars
      $status = '404 Not Found'
      $html = ''
      if ($first -like 'POST /signin/callback*') {
        $relayed = $true
        try {
          Invoke-RestMethod -Uri $base -Method Post -ContentType 'application/json' -Body (@{ body = $body } | ConvertTo-Json) | Out-Null
          $html = '<html><body style="font-family:sans-serif"><h2>Zen Board</h2><p>Done. Close this tab and go back to Home Assistant.</p></body></html>'
          $status = '200 OK'
          Write-Host 'Zen Board: sign-in sent to Home Assistant. You can close this window.'
        } catch {
          $html = '<html><body style="font-family:sans-serif"><h2>Zen Board</h2><p>Home Assistant did not accept the sign-in. Start it again from the installer.</p></body></html>'
          $status = '502 Bad Gateway'
          Write-Host "Zen Board: Home Assistant did not accept the sign-in: $($_.Exception.Message)"
        }
      }
      $bytes = [System.Text.Encoding]::UTF8.GetBytes($html)
      $head = [System.Text.Encoding]::ASCII.GetBytes("HTTP/1.1 $status`r`nContent-Type: text/html; charset=utf-8`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n")
      $stream.Write($head, 0, $head.Length)
      $stream.Write($bytes, 0, $bytes.Length)
    } catch {
      if ($relayed) { Write-Host "Zen Board: $($_.Exception.Message)" }
    } finally { $client.Close() }
  }
} finally { $listener.Stop() }
"""

PYTHON = r'''# Zen Board: Samsung sign-in helper. Catches Samsung's answer on localhost:4794 and
# sends it to the Zen Board Installer add-on. Nothing is installed on this computer.
import http.server, json, time, urllib.request, webbrowser

BASE = @BASE@


class Handler(http.server.BaseHTTPRequestHandler):
    timeout = 10  # browsers open idle connections ahead of the real request

    def do_POST(self):
        if not self.path.startswith("/signin/callback"):
            self.send_error(404)
            return
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        self.server.done = True
        request = urllib.request.Request(BASE, json.dumps({"body": body}).encode(), {"Content-Type": "application/json"})
        try:
            urllib.request.urlopen(request, timeout=30).read()
            page, code = b"<html><body style='font-family:sans-serif'><h2>Zen Board</h2><p>Done. Close this tab and go back to Home Assistant.</p></body></html>", 200
            print("Zen Board: sign-in sent to Home Assistant. You can close this window.")
        except Exception as err:
            page, code = b"<html><body style='font-family:sans-serif'><h2>Zen Board</h2><p>Home Assistant did not accept the sign-in. Start it again from the installer.</p></body></html>", 502
            print("Zen Board: Home Assistant did not accept the sign-in:", err)
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)

    def log_message(self, *args):
        pass


url = json.load(urllib.request.urlopen(BASE, timeout=30))["sign_in_url"]
server = http.server.ThreadingHTTPServer(("127.0.0.1", 4794), Handler)
server.daemon_threads = True
server.timeout = 0.5
server.done = False
print("Zen Board: opening the Samsung sign-in page in your browser...")
print("If it does not open, visit:", url)
webbrowser.open(url)
while not server.done:
    server.handle_request()
time.sleep(1)  # let the answer page reach the browser
'''
