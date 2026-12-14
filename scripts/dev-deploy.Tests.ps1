# Pester tests for dev-deploy.ps1. Nothing here touches Home Assistant or a TV: ssh, scp, tar, git and the
# network cmdlets are mocked, and the "HA host" is a fake that keeps the lock file in memory.
# Run: Invoke-Pester scripts/dev-deploy.Tests.ps1   (Pester 3.4+, also fine on 5)
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$global:repoRoot = (Resolve-Path "$here/..").Path
$key = Join-Path ([IO.Path]::GetTempPath()) "zenboard-test-key"
Set-Content $key "not a real key"

function Reset-Fake($lock = "", $up = @(), $devAddon = $false) {
  $global:LASTEXITCODE = 0
  $global:cmds = New-Object System.Collections.ArrayList
  $global:lockJson = $lock
  $global:upIps = $up
  $global:devAddon = $devAddon
  $global:tarConfig = $null
  $env:ZENBOARD_TV_IPS = $null; $env:ZENBOARD_TV_IP = $null
}
function Lock-Json([string[]]$parts) { (@{ owner = "test/branch"; parts = $parts; since = "t0"; updated = "t0" } | ConvertTo-Json -Compress) }
function Ran($pattern) { @($global:cmds | Where-Object { $_ -match $pattern }).Count }
function Deploy { & "$here/dev-deploy.ps1" -HaHost fake-host.invalid -KeyFile $key @args | Out-Null }

# Pester 3 cannot Mock native executables, so these are plain functions: they win over ssh.exe, git.exe, ... for the script.
function global:git {
    $a = "$args"
    if ($a -match "show-toplevel") { $global:repoRoot } elseif ($a -match "abbrev-ref") { "test/branch" } elseif ($a -match "--short") { "abc1234" } else { "addon/x" }
}
function global:ssh {
    $command = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(($args[-1] -replace '^echo (\S+) .*$', '$1')))
    [void]$global:cmds.Add($command)
    if ($command -match 'echo (\S+) \| base64 -d \| sudo sh -c') { $global:lockJson = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Matches[1])) }
    elseif ($command -match "rm -f /share/zenboard/dev/lock.json") { $global:lockJson = "" }
    elseif ($command -match "cat /share/zenboard/dev/lock.json") { $global:lockJson }
    elseif ($command -match "ping -c1 -W2 (\S+)") { if ($global:upIps -contains $Matches[1]) { "up" } }
    elseif ($command -match "apps info") { if ($global:devAddon) { "version: 1" } else { $global:LASTEXITCODE = 1; "not installed" } }
    elseif ($command -match "-w '%\{http_code\}'") { "200" }
    elseif ($command -match "api/tvs/") { '{"ok": true}' }
    $global:LASTEXITCODE = $(if ($command -match "apps info" -and -not $global:devAddon) { 1 } else { 0 })
}
function global:scp { }
function global:tar {
    $dir = $args[[array]::IndexOf($args, "-C") + 1]
    if (Test-Path "$dir/config.yaml") { $global:tarConfig = Get-Content "$dir/config.yaml" -Raw }
}

Describe "dev-deploy" {
  Mock Start-Sleep { }
  Mock Invoke-WebRequest { }
  Mock Invoke-RestMethod { [pscustomobject]@{ tag_name = "v9.9.9" } }
  Mock Expand-Archive { New-Item -ItemType Directory -Force $DestinationPath | Out-Null }

  Context "TV address" {
    It "uses the first candidate that answers, in order (cable, then Wi-Fi)" {
      Reset-Fake (Lock-Json "tv (dev build)") @("10.0.0.2")
      $env:ZENBOARD_TV_IPS = "10.0.0.1, 10.0.0.2"
      Deploy -Restore
      Ran "ping -c1 -W2 10.0.0.1 " | Should Be 1
      Ran "api/tvs/10.0.0.2/install" | Should Be 1
      Ran "api/tvs/10.0.0.1/install" | Should Be 0
    }
    It "stops at the first that answers" {
      Reset-Fake (Lock-Json "tv (dev build)") @("10.0.0.1", "10.0.0.2")
      $env:ZENBOARD_TV_IPS = "10.0.0.1,10.0.0.2"
      Deploy -Restore
      Ran "ping -c1 -W2 10.0.0.2 " | Should Be 0
      Ran "api/tvs/10.0.0.1/install" | Should Be 1
    }
    It "-TvIp overrides the search" {
      Reset-Fake (Lock-Json "tv (dev build)") @()
      $env:ZENBOARD_TV_IPS = "10.0.0.1,10.0.0.2"
      Deploy -Restore -TvIp 10.9.9.9
      Ran "ping" | Should Be 0
      Ran "api/tvs/10.9.9.9/install" | Should Be 1
    }
    It "fails and keeps the lock when no candidate answers" {
      Reset-Fake (Lock-Json "tv (dev build)") @()
      $env:ZENBOARD_TV_IPS = "10.0.0.1,10.0.0.2"
      { Deploy -Restore } | Should Throw "did not answer"
      $global:lockJson | Should Match "tv"
    }
  }

  Context "-Restore restores only what was deployed" {
    It "skips the TV (no ping, no install) when only the integration changed, and releases the lock" {
      Reset-Fake (Lock-Json "integration 1.0-dev.abc") @()
      $env:ZENBOARD_TV_IPS = "10.0.0.1"
      Deploy -Restore
      Ran "ping|api/tvs/|apps start" | Should Be 0
      Ran "custom_components/zenboard" | Should BeGreaterThan 0
      $global:lockJson | Should BeNullOrEmpty
    }
    It "puts the TV back and releases the lock when the TV app was deployed" {
      Reset-Fake (Lock-Json "integration 1.0-dev.abc", "tv (dev build)") @("10.0.0.1")
      $env:ZENBOARD_TV_IPS = "10.0.0.1"
      Deploy -Restore
      Ran "api/tvs/10.0.0.1/install" | Should Be 1
      $global:lockJson | Should BeNullOrEmpty
    }
    It "keeps the failed part on the lock but drops the ones already restored" {
      Reset-Fake (Lock-Json "integration 1.0-dev.abc", "tv (dev build)") @()
      $env:ZENBOARD_TV_IPS = "10.0.0.1"
      { Deploy -Restore } | Should Throw
      $global:lockJson | Should Match "tv"
      $global:lockJson | Should Not Match "integration"
    }
    It "understands the lock entries older versions wrote" {
      Reset-Fake (Lock-Json "TV app (dev build)") @("10.0.0.1")
      $env:ZENBOARD_TV_IPS = "10.0.0.1"
      Deploy -Restore
      Ran "api/tvs/10.0.0.1/install" | Should Be 1
      $global:lockJson | Should BeNullOrEmpty
    }
    It "-Restore -Only tv leaves the other parts on the lock" {
      Reset-Fake (Lock-Json "integration 1.0-dev.abc", "tv (dev build)") @("10.0.0.1")
      $env:ZENBOARD_TV_IPS = "10.0.0.1"
      Deploy -Restore -Only tv
      $global:lockJson | Should Match "integration"
      $global:lockJson | Should Not Match "tv"
    }
    It "-Force keeps the parts another branch left when it restores one of them" {
      Reset-Fake ((@{ owner = "other/branch"; parts = @("integration 1.0-dev.abc", "tv (dev build)"); since = "t0"; updated = "t0" }) | ConvertTo-Json -Compress) @("10.0.0.1")
      $env:ZENBOARD_TV_IPS = "10.0.0.1"
      Deploy -Restore -Force -Only integration
      $global:lockJson | Should Match "tv"
      $global:lockJson | Should Not Match "integration"
    }
    It "releases an empty lock without touching anything" {
      Reset-Fake (Lock-Json @()) @()
      Deploy -Restore
      Ran "ping|api/tvs/|apps|core restart" | Should Be 0
      $global:lockJson | Should BeNullOrEmpty
    }
  }

  Context "-Only addon" {
    It "installs the dev add-on the first time, with the dev slug, name and version" {
      Reset-Fake
      Deploy -Only addon
      Ran "apps install local_zenboard_installer_dev" | Should Be 1
      Ran "apps rebuild" | Should Be 0
      $global:tarConfig | Should Match "(?m)^slug: zenboard_installer_dev"
      $global:tarConfig | Should Match "(?m)^name: Zen Board Installer \(dev\)"
      $global:tarConfig | Should Match "(?m)^version: ""[^""]*-dev\.abc1234"""
    }
    It "rebuilds it when it is already installed" {
      Reset-Fake "" @() $true
      Deploy -Only addon
      Ran "apps rebuild local_zenboard_installer_dev" | Should Be 1
      Ran "apps install " | Should Be 0
    }
    It "starts the dev add-on, stops the public one, and leaves integration and TV alone" {
      Reset-Fake
      Deploy -Only addon
      Ran "apps stop 5093e30d_zenboard_installer" | Should Be 1
      Ran "apps start local_zenboard_installer_dev" | Should Be 1
      Ran "core restart|ping|api/app/upload|api/tvs/" | Should Be 0
    }
    It "records only the add-on on the lock, so -Restore needs neither the TV nor a restart" {
      Reset-Fake
      Deploy -Only addon
      $global:lockJson | Should Match "addon"
      $global:lockJson | Should Not Match "tv|integration"
      $global:cmds.Clear()
      Deploy -Restore
      Ran "apps uninstall" | Should Be 0  # the fake says the dev add-on is not installed
      Ran "apps start 5093e30d_zenboard_installer" | Should Be 1
      Ran "ping|api/tvs/|core restart" | Should Be 0
      $global:lockJson | Should BeNullOrEmpty
    }
  }
}

Remove-Item function:global:git, function:global:ssh, function:global:scp, function:global:tar
