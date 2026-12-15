<#
.SYNOPSIS
  Test the current branch of Zen Board on the maintainer's Home Assistant, without any release.

.DESCRIPTION
  Deploys over SSH (Advanced SSH & Web Terminal add-on, key auth, passwordless sudo):
    integration  copies custom_components/zenboard with version <manifest>-dev.<sha>, restarts HA, waits for it
    tv           builds the .wgt and has the installer add-on sign and install it on the TV
    addon        (only when addon/ differs from main) runs it as the local add-on zenboard_installer_dev
  -Restore puts back only the parts the lock says were deployed (integration, TV app, installer add-on): the TV
  does not need to be on when its app was never changed. It releases the lock once nothing is left to restore.

  One session at a time: the first deploy writes a lock (/share/zenboard/dev/lock.json on the HA host) with the
  branch name and the parts deployed. Another branch's deploy or -Restore refuses and names the owner. The same
  branch may redeploy. -Restore (owner only) releases it. -Status shows the lock. -Force, for the user only, takes
  over a stale lock and prints the old owner.

  Settings (parameter > environment variable > scripts/dev-deploy.local.json, which git ignores):
    -HaHost  ZENBOARD_HA_HOST   Home Assistant host (no default: it is private)
    -TvIp    ZENBOARD_TV_IP     the TV's IP: overrides the search below (only for the tv part)
    (none)   ZENBOARD_TV_IPS    candidate TV IPs, comma-separated (JSON tvIps: an array), cable first, then Wi-Fi;
                                the first that answers a ping from the HA host is used (JSON tvIp / ZENBOARD_TV_IP is one more candidate)
    -KeyFile ZENBOARD_SSH_KEY   default ~/.ssh/zenboard_dev
    -SshUser ZENBOARD_SSH_USER  default hassio

.EXAMPLE
  scripts/dev-deploy.ps1                 # everything this branch changed, plus the integration and TV app
  scripts/dev-deploy.ps1 -Only tv
  scripts/dev-deploy.ps1 -Restore
  scripts/dev-deploy.ps1 -Status
#>
[CmdletBinding()]
param(
  [ValidateSet("all", "integration", "tv", "addon")][string]$Only = "all",
  [switch]$Restore, [switch]$Status, [switch]$Force,
  [string]$HaHost, [string]$TvIp, [string]$KeyFile, [string]$SshUser
)
$ErrorActionPreference = "Stop"
$root = (git -C $PSScriptRoot rev-parse --show-toplevel).Trim()
$local = Join-Path $PSScriptRoot "dev-deploy.local.json"
$cfg = if (Test-Path $local) { Get-Content $local -Raw | ConvertFrom-Json } else { [pscustomobject]@{} }
function Pick($value, $envName, $key, $default = $null) {
  if ($value) { return $value }
  $fromEnv = [Environment]::GetEnvironmentVariable($envName)
  if ($fromEnv) { return $fromEnv }
  if ($cfg.$key) { return $cfg.$key }
  return $default
}
$HaHost = Pick $HaHost "ZENBOARD_HA_HOST" "haHost"
$tvCandidates = @(@(Pick $null "ZENBOARD_TV_IPS" "tvIps") + @(Pick $null "ZENBOARD_TV_IP" "tvIp") | ForEach-Object { $_ -split "," } | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique)
$KeyFile = Pick $KeyFile "ZENBOARD_SSH_KEY" "keyFile" (Join-Path $HOME ".ssh/zenboard_dev")
$SshUser = Pick $SshUser "ZENBOARD_SSH_USER" "sshUser" "hassio"
if (-not $HaHost) { throw "Set -HaHost, ZENBOARD_HA_HOST or haHost in scripts/dev-deploy.local.json" }
if (-not (Test-Path $KeyFile)) { throw "SSH key $KeyFile not found (see docs/dev-deploy.md)" }

$ssh = @("-i", $KeyFile, "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "LogLevel=ERROR", "-o", "Ciphers=aes256-gcm@openssh.com")  # the default cipher gets a corrupted MAC with Windows OpenSSH 9.5
$target = "$SshUser@$HaHost"
$repo = "maprolim/zen-board"
$installerSlug = "5093e30d_zenboard_installer"
$devSlug = "local_zenboard_installer_dev"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("zenboard-dev-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory $tmp | Out-Null

function Remote([string]$command) {
  $ErrorActionPreference = "Continue"  # native stderr (warnings) is not a failure; $LASTEXITCODE is
  # Base64 keeps quotes, BOMs and CRLF out of the way between PowerShell, ssh.exe and the remote shell.
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($command))
  $out = & ssh @ssh $target "echo $b64 | base64 -d | sh" 2>&1
  if ($LASTEXITCODE) { throw "remote command failed ($command):`n$out" }
  $out
}
# `ha` needs the Supervisor token, which only the container's environment files hold.
function Ha([string]$arguments) { Remote ('sudo SUPERVISOR_TOKEN=$(cat /run/s6/container_environment/SUPERVISOR_TOKEN) ha ' + $arguments) }
function Send([string]$file, [string]$dest) { $ErrorActionPreference = "Continue"; & scp -O @ssh $file "${target}:$dest" | Out-Null; if ($LASTEXITCODE) { throw "scp $file failed" } }
function Pack([string]$dir, [string]$out, [string]$format) { $ErrorActionPreference = "Continue"; & tar --format $format -cf $out -C $dir (Get-ChildItem $dir -Name);  # explicit names: no "./" prefix, which the installer rejects
  if ($LASTEXITCODE) { throw "tar failed" } }
function Install-Tree([string]$dir, [string]$dest) {
  Pack $dir "$tmp/tree.tar" "ustar"
  Send "$tmp/tree.tar" "/tmp/zb-tree.tar"
  Remote "sudo rm -rf '$dest' && sudo mkdir -p '$dest' && sudo tar -xf /tmp/zb-tree.tar -C '$dest' && rm /tmp/zb-tree.tar" | Out-Null
}
function Wait-Ha {
  Start-Sleep 15  # let the old process go down first
  for ($i = 0; $i -lt 60; $i++) {
    try { Invoke-WebRequest "http://${HaHost}:8123/api/" -UseBasicParsing -TimeoutSec 4 | Out-Null; return } catch {
      if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { return }
    }
    Start-Sleep 5
  }
  throw "Home Assistant did not come back in 5 minutes"
}
function Restart-Ha { Ha "core restart" | Out-Null; Wait-Ha }
# The installer add-on's own API, from inside the HA host (loopback is trusted; the port is host-network).
function Installer-Start([string]$slug) {
  foreach ($other in @($installerSlug, $devSlug) | Where-Object { $_ -ne $slug }) { try { Ha "apps stop $other" | Out-Null } catch {} }
  Ha "apps start $slug" | Out-Null
  for ($i = 0; $i -lt 20; $i++) {
    if ((Remote "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8737/api/status; true") -eq "200") { return }
    Start-Sleep 2
  }
  throw "The installer add-on did not answer"
}
# -TvIp wins; otherwise the first candidate that answers a ping from the HA host (the TV is on that network; the PC may not be).
function Resolve-TvIp {
  if ($TvIp) { return $TvIp }
  if (-not $tvCandidates) { throw "Set -TvIp, ZENBOARD_TV_IPS or tvIps in scripts/dev-deploy.local.json" }
  foreach ($ip in $tvCandidates) { if ((Remote "ping -c1 -W2 $ip >/dev/null 2>&1 && echo up; true") -match "up") { return $ip } }
  throw "The TV did not answer on any of the $($tvCandidates.Count) configured addresses (is it on? Wake-on-LAN only works on Wi-Fi)"
}
# `ha apps info` answers for apps that are only in the store too: they show `version: null`.
function Dev-Addon-Installed { try { (Ha "apps info $devSlug") -match "(?m)^version: (?!null)\S" } catch { $false } }

$lockFile = "/share/zenboard/dev/lock.json"
function Get-Lock { $text = (Remote "sudo cat $lockFile 2>/dev/null; true") -join ""; if ($text.Trim()) { $text | ConvertFrom-Json } }
function Describe-Lock($lock) { "$($lock.owner) (deployed: $(@($lock.parts) -join ', '); since $($lock.since))" }
# Refuses another branch's lock. -Force (the user's call) takes it over and says whose it was.
function Assert-Lock($lock) {
  if (-not $lock -or $lock.owner -eq $branch) { return }
  if (-not $Force) { throw "The HA test target is locked by $(Describe-Lock $lock). Wait for that session, or ask the user (-Force takes over a stale lock)." }
  Write-Host "FORCE: taking over the lock of $(Describe-Lock $lock)"
}
# A part is named by the first word of its lock entry (older locks: "TV app", "installer add-on").
function PartKey([string]$part) { $k = $part.Split(" ")[0].ToLower(); if ($k -eq "installer") { "addon" } else { $k } }
function Set-Lock($lock, $parts, [bool]$create, $drop = @()) {
  $same = $lock -and $lock.owner -eq $branch
  $now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  $json = [pscustomobject]@{ owner = $branch; parts = @(@(if ($lock) { @($lock.parts) | Where-Object { $old = $_; -not (@($parts) + @($drop) | Where-Object { (PartKey $_) -eq (PartKey $old) }) } }) + @($parts)); since = $(if ($same) { $lock.since } else { $now }); updated = $now } | ConvertTo-Json -Compress
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))
  $noclobber = if ($create) { "set -C; " } else { "" }  # a racing claim fails instead of overwriting
  Remote "sudo mkdir -p /share/zenboard/dev && echo $b64 | base64 -d | sudo sh -c '${noclobber}cat > $lockFile'" | Out-Null
}

# Takes a restored part off the lock; the last one releases the lock itself.
function Release-Part([string]$key) {
  $lock = Get-Lock
  if (@(@($lock.parts) | Where-Object { $_ -and (PartKey $_) -ne $key })) { Set-Lock $lock @() $false @($key) } else { Remote "sudo rm -f $lockFile" | Out-Null; Write-Host "Lock released" }
}

try {
  $sha = (git -C $root rev-parse --short HEAD).Trim()
  $branch = (git -C $root rev-parse --abbrev-ref HEAD).Trim()
  $deployed = @()
  $lock = Get-Lock

  if ($Status) {
    if ($lock) { Write-Host "Locked by $(Describe-Lock $lock), updated $($lock.updated)" } else { Write-Host "Free: nothing is deployed from a branch" }
    Write-Host "This branch: $branch"
    return
  }
  Assert-Lock $lock
  if (-not $lock -and -not $Restore) { Set-Lock $null @() $true }

  if ($Restore) {
    # Only what the lock says was deployed is put back, so a TV that was never touched need not be on.
    if (-not $lock) { Write-Host "No lock: nothing is deployed from a branch"; return }
    $keys = @(@($lock.parts) | Where-Object { $_ } | ForEach-Object { PartKey $_ })
    $todo = @($keys | Where-Object { $Only -eq "all" -or $_ -eq $Only })
    if (-not $todo) {
      if (-not $keys) { Remote "sudo rm -f $lockFile" | Out-Null; Write-Host "Lock released: nothing was deployed" } else { Write-Host "Nothing to restore for $Only (deployed: $($keys -join ', '))" }
      return
    }
    foreach ($k in "integration", "addon", "tv") { if ($Only -in "all", $k -and $k -notin $todo) { Write-Host "Skipped ${k}: still the published one" } }
    if ($todo -contains "integration" -or $todo -contains "tv") {
      $tag = (Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers @{ "User-Agent" = "zenboard-dev-deploy" }).tag_name
      Write-Host "Restoring release $tag"
    }
    if ($todo -contains "integration") {
      Invoke-WebRequest "https://github.com/$repo/releases/download/$tag/zenboard.zip" -OutFile "$tmp/zenboard.zip" -UseBasicParsing
      Expand-Archive "$tmp/zenboard.zip" "$tmp/released"
      Install-Tree "$tmp/released" "/config/custom_components/zenboard"
      Restart-Ha
      $deployed += "integration $tag"
      Release-Part "integration"
    }
    if ($todo -contains "addon") {
      if (Dev-Addon-Installed) { Ha "apps stop $devSlug" | Out-Null; Ha "apps uninstall $devSlug" | Out-Null }
      Remote "sudo rm -rf /addons/zenboard_installer_dev" | Out-Null
      Ha "store reload" | Out-Null
      Ha "apps start $installerSlug" | Out-Null
      $deployed += "public installer add-on"
      Release-Part "addon"
    }
    if ($todo -contains "tv") {
      $TvIp = Resolve-TvIp
      Installer-Start $installerSlug
      Remote "curl -s -X DELETE http://127.0.0.1:8737/api/app/upload" | Out-Null
      $result = Remote ("curl -s -X POST -H 'Content-Type: application/json' -d '{""source"":""release"",""replace"":true}' http://127.0.0.1:8737/api/tvs/$TvIp/install")
      if ($result -notmatch '"ok": ?true') { throw "TV install failed: $result" }
      $deployed += "TV app $tag"
      Release-Part "tv"
    }
    Write-Host "Restored: $($deployed -join ', ')"
    return
  }

  # --- integration ---------------------------------------------------------------
  if ($Only -in "all", "integration") {
    $stage = "$tmp/integration"
    Copy-Item "$root/custom_components/zenboard" $stage -Recurse
    Get-ChildItem $stage -Recurse -Directory -Filter __pycache__ | Remove-Item -Recurse -Force
    $manifestPath = "$stage/manifest.json"
    $text = [IO.File]::ReadAllText($manifestPath)
    $base = [regex]::Match($text, '"version":\s*"([0-9.]+)').Groups[1].Value
    if (-not $base) { throw "no version in manifest.json" }
    $version = "$base-dev.$sha"
    [IO.File]::WriteAllText($manifestPath, [regex]::Replace($text, '("version":\s*")[^"]*', ('${1}' + $version)))
    # Same rewrite as the release workflow: module imports carry the version, so browsers drop older copies.
    $pattern = [regex]::new('(^import\b[^;]*?from "\.[^"?]+\.js)\?v=[^"]*', "Multiline, Singleline")
    foreach ($js in Get-ChildItem "$stage/www" -Filter *.js) {
      [IO.File]::WriteAllText($js.FullName, $pattern.Replace([IO.File]::ReadAllText($js.FullName), '${1}?v=' + $version))
    }
    Set-Lock (Get-Lock) @("integration (installing)") $false
    Install-Tree $stage "/config/custom_components/zenboard"
    Restart-Ha
    $deployed += "integration $version"
  }

  # --- TV app --------------------------------------------------------------------
  if ($Only -in "all", "tv") {
    $TvIp = Resolve-TvIp  # before the build: no point building when the TV is off
    Push-Location "$root/tv"
    $ErrorActionPreference = "Continue"  # npm warns on stderr
    try {
      if (-not (Test-Path node_modules)) { npm ci --no-audit --no-fund | Out-Null; if ($LASTEXITCODE) { throw "npm ci failed" } }
      node build.mjs
      if ($LASTEXITCODE) { throw "TV build failed" }
    } finally { Pop-Location; $ErrorActionPreference = "Stop" }
    Pack "$root/tv/app" "$tmp/zenboard-tv.wgt" "zip"
    Send "$tmp/zenboard-tv.wgt" "/tmp/zenboard-tv.wgt"
    $slug = if (Dev-Addon-Installed) { $devSlug } else { $installerSlug }
    Installer-Start $slug
    $up = Remote "curl -s --data-binary @/tmp/zenboard-tv.wgt http://127.0.0.1:8737/api/app/upload; rm -f /tmp/zenboard-tv.wgt"
    if ($up -notmatch '"version"') { throw "The installer refused the package: $up" }
    Set-Lock (Get-Lock) @("tv (installing)") $false  # recorded before the install, so -Restore puts the TV back even if it fails halfway
    $result = Remote ("curl -s -X POST -H 'Content-Type: application/json' -d '{""source"":""upload"",""replace"":true}' http://127.0.0.1:8737/api/tvs/$TvIp/install")
    if ($result -notmatch '"ok": ?true') { throw "TV install failed (is the TV on? developer host IP = HA?): $result" }
    $deployed += "tv (dev build)"
  }

  # --- installer add-on ----------------------------------------------------------
  $addonChanged = [bool](git -C $root diff --name-only origin/main...HEAD -- addon)
  if ($Only -eq "addon" -or ($Only -eq "all" -and $addonChanged)) {
    $stage = "$tmp/addon"
    Copy-Item "$root/addon" $stage -Recurse
    $cfgPath = "$stage/config.yaml"
    $text = Get-Content $cfgPath -Raw
    $text = $text -replace '(?m)^slug: .*$', 'slug: zenboard_installer_dev' -replace '(?m)^name: .*$', 'name: Zen Board Installer (dev)' -replace '(?m)^version: "?([^"\r\n]*)"?', ('version: "$1-dev.' + $sha + '"')
    [IO.File]::WriteAllText($cfgPath, $text)
    Set-Lock (Get-Lock) @("addon (installing)") $false
    Install-Tree $stage "/addons/zenboard_installer_dev"
    Ha "store reload" | Out-Null
    # The version carries the sha: a new commit needs update, the same one rebuild.
    if (Dev-Addon-Installed) { try { Ha "apps update $devSlug" | Out-Null } catch { Ha "apps rebuild $devSlug" | Out-Null } } else { Ha "apps install $devSlug" | Out-Null }
    Installer-Start $devSlug
    $deployed += "addon (dev, replaces the public one while it runs)"
  }

  Set-Lock (Get-Lock) $deployed $false
  Write-Host ""
  Write-Host "Dev deploy: branch $branch, commit $sha"
  $deployed | ForEach-Object { Write-Host "  - $_" }
  Write-Host "Undo with: scripts/dev-deploy.ps1 -Restore"
} finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
