<#
.SYNOPSIS
  Test the current branch of Zen Board on the maintainer's Home Assistant, without any release.

.DESCRIPTION
  Deploys over SSH (Advanced SSH & Web Terminal add-on, key auth, passwordless sudo):
    integration  copies custom_components/zenboard with version <manifest>-dev.<sha>, restarts HA, waits for it
    tv           builds the .wgt and has the installer add-on sign and install it on the TV
    addon        (only when addon/ differs from main) runs it as the local add-on zenboard_installer_dev
  -Restore puts back the released integration, the released TV app and the public installer add-on.

  One session at a time: the first deploy writes a lock (/share/zenboard/dev/lock.json on the HA host) with the
  branch name and the parts deployed. Another branch's deploy or -Restore refuses and names the owner. The same
  branch may redeploy. -Restore (owner only) releases it. -Status shows the lock. -Force, for the user only, takes
  over a stale lock and prints the old owner.

  Settings (parameter > environment variable > scripts/dev-deploy.local.json, which git ignores):
    -HaHost  ZENBOARD_HA_HOST   Home Assistant host (no default: it is private)
    -TvIp    ZENBOARD_TV_IP     the TV's IP (only for the tv part)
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
$TvIp = Pick $TvIp "ZENBOARD_TV_IP" "tvIp"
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
function Dev-Addon-Installed { try { (Ha "apps info $devSlug") -match "version:" } catch { $false } }

$lockFile = "/share/zenboard/dev/lock.json"
function Get-Lock { $text = (Remote "sudo cat $lockFile 2>/dev/null; true") -join ""; if ($text.Trim()) { $text | ConvertFrom-Json } }
function Describe-Lock($lock) { "$($lock.owner) (deployed: $(@($lock.parts) -join ', '); since $($lock.since))" }
# Refuses another branch's lock. -Force (the user's call) takes it over and says whose it was.
function Assert-Lock($lock) {
  if (-not $lock -or $lock.owner -eq $branch) { return }
  if (-not $Force) { throw "The HA test target is locked by $(Describe-Lock $lock). Wait for that session, or ask the user (-Force takes over a stale lock)." }
  Write-Host "FORCE: taking over the lock of $(Describe-Lock $lock)"
}
function Set-Lock($lock, $parts, [bool]$create) {
  $same = $lock -and $lock.owner -eq $branch
  $now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  $json = [pscustomobject]@{ owner = $branch; parts = @(@(if ($same) { @($lock.parts) | Where-Object { $old = $_; -not (@($parts) | Where-Object { $_.Split(" ")[0] -eq $old.Split(" ")[0] }) } }) + @($parts)); since = $(if ($same) { $lock.since } else { $now }); updated = $now } | ConvertTo-Json -Compress
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))
  $noclobber = if ($create) { "set -C; " } else { "" }  # a racing claim fails instead of overwriting
  Remote "sudo mkdir -p /share/zenboard/dev && echo $b64 | base64 -d | sudo sh -c '${noclobber}cat > $lockFile'" | Out-Null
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
  if (-not $lock) { Set-Lock $null @() $true }

  if ($Restore) {
    $tag = (Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers @{ "User-Agent" = "zenboard-dev-deploy" }).tag_name
    Write-Host "Restoring release $tag"
    if ($Only -in "all", "integration") {
      Invoke-WebRequest "https://github.com/$repo/releases/download/$tag/zenboard.zip" -OutFile "$tmp/zenboard.zip" -UseBasicParsing
      Expand-Archive "$tmp/zenboard.zip" "$tmp/released"
      Install-Tree "$tmp/released" "/config/custom_components/zenboard"
      Restart-Ha
      $deployed += "integration $tag"
    }
    if ($Only -in "all", "addon") {
      if (Dev-Addon-Installed) { Ha "apps stop $devSlug" | Out-Null; Ha "apps uninstall $devSlug" | Out-Null }
      Remote "sudo rm -rf /addons/zenboard_installer_dev" | Out-Null
      Ha "apps reload" | Out-Null
      Ha "apps start $installerSlug" | Out-Null
      $deployed += "public installer add-on"
    }
    if ($Only -in "all", "tv") {
      if (-not $TvIp) { throw "Set -TvIp, ZENBOARD_TV_IP or tvIp in scripts/dev-deploy.local.json" }
      Installer-Start $installerSlug
      Remote "curl -s -X DELETE http://127.0.0.1:8737/api/app/upload" | Out-Null
      $result = Remote ("curl -s -X POST -H 'Content-Type: application/json' -d '{""source"":""release"",""replace"":true}' http://127.0.0.1:8737/api/tvs/$TvIp/install")
      if ($result -notmatch '"ok": ?true') { throw "TV install failed: $result" }
      $deployed += "TV app $tag"
    }
    if ($Only -eq "all") { Remote "sudo rm -f $lockFile" | Out-Null } else { Write-Host "Lock kept: only $Only was restored" }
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
    Install-Tree $stage "/config/custom_components/zenboard"
    Restart-Ha
    $deployed += "integration $version"
  }

  # --- TV app --------------------------------------------------------------------
  if ($Only -in "all", "tv") {
    if (-not $TvIp) { throw "Set -TvIp, ZENBOARD_TV_IP or tvIp in scripts/dev-deploy.local.json" }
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
    $result = Remote ("curl -s -X POST -H 'Content-Type: application/json' -d '{""source"":""upload"",""replace"":true}' http://127.0.0.1:8737/api/tvs/$TvIp/install")
    if ($result -notmatch '"ok": ?true') { throw "TV install failed (is the TV on? developer host IP = HA?): $result" }
    $deployed += "TV app (dev build)"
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
    Install-Tree $stage "/addons/zenboard_installer_dev"
    Ha "apps reload" | Out-Null
    if (Dev-Addon-Installed) { Ha "apps rebuild $devSlug" | Out-Null } else { Ha "apps install $devSlug" | Out-Null }
    Installer-Start $devSlug
    $deployed += "installer add-on (dev, replaces the public one while it runs)"
  }

  Set-Lock (Get-Lock) $deployed $false
  Write-Host ""
  Write-Host "Dev deploy: branch $branch, commit $sha"
  $deployed | ForEach-Object { Write-Host "  - $_" }
  Write-Host "Undo with: scripts/dev-deploy.ps1 -Restore"
} finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
