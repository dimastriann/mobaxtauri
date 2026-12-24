# Captures sanitized documentation screenshots from the real built app.
#
# The script drives the app through tauri-driver + msedgedriver, seeds a
# temporary demo profile, and keeps the repository's README screenshots in
# assets/img untouched. It writes new PNGs to docs/assets/screenshots/.
#
# Safety:
# - Refuses to run while a MobaXTauri process or a tauri-driver process is alive.
# - Backs up %APPDATA%\com.dn201.mobaxtauri and
#   %LOCALAPPDATA%\com.dn201.mobaxtauri\EBWebView under tmp/ before seeding.
# - Restores both locations in a finally block (even on failure).
# - Uses demo-only data (example.com hosts, synthetic fingerprints, no secrets).
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/capture-docs-screenshots.ps1
#
# Optional parameters:
#   -AppPath <exe>          Built app binary (defaults to the debug then release target)
#   -OutDir <dir>           Output folder (defaults to docs/assets/screenshots)
#   -DriverPort 4444        tauri-driver port
#   -NativeDriverPath <exe> WebDriver binary (defaults to tmp/msedgedriver/msedgedriver.exe)
#   -KeepBackup             Keep the backup folder under tmp/ after success
param(
    [string]$AppPath,
    [string]$OutDir,
    [int]$DriverPort = 4444,
    [string]$NativeDriverPath,
    [switch]$KeepBackup
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $repoRoot 'docs\assets\screenshots' }
if (-not $AppPath) {
    $releaseExe = Join-Path $repoRoot 'src-tauri\target\release\mobaxtauri.exe'
    $debugExe = Join-Path $repoRoot 'src-tauri\target\debug\mobaxtauri.exe'
    if (Test-Path -LiteralPath $releaseExe) { $AppPath = $releaseExe }
    elseif (Test-Path -LiteralPath $debugExe) {
        Write-Warning 'Using a debug build. Debug builds load http://localhost:1420, so run "npm run dev" before capturing.'
        $AppPath = $debugExe
    } else {
        throw "Built app not found. Run 'npm run tauri build' or 'cargo build --release --manifest-path src-tauri/Cargo.toml' first."
    }
}
$AppPath = (Resolve-Path -LiteralPath $AppPath).Path
if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Force -Path $OutDir | Out-Null }
$OutDir = (Resolve-Path -LiteralPath $OutDir).Path

if (-not $NativeDriverPath) {
    $webviewVersion = (Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -Name pv -ErrorAction SilentlyContinue).pv
    $candidates = @()
    if ($webviewVersion) { $candidates += Join-Path $repoRoot "tmp\msedgedriver-$webviewVersion\msedgedriver.exe" }
    $candidates += Join-Path $repoRoot 'tmp\msedgedriver\msedgedriver.exe'
    $candidate = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($candidate) { $NativeDriverPath = $candidate }
    else {
        $onPath = Get-Command msedgedriver.exe -ErrorAction SilentlyContinue
        if ($onPath) { $NativeDriverPath = $onPath.Source }
        else { throw "msedgedriver.exe not found. Pass -NativeDriverPath or place a driver matching WebView2 $webviewVersion at tmp/msedgedriver-$webviewVersion/msedgedriver.exe." }
    }
}
$NativeDriverPath = (Resolve-Path -LiteralPath $NativeDriverPath).Path

if (Get-Process mobaxtauri -ErrorAction SilentlyContinue) {
    throw 'MobaXTauri is running. Close it before capturing screenshots so app data can be backed up safely.'
}
if (Get-Process tauri-driver -ErrorAction SilentlyContinue) {
    throw 'tauri-driver is already running. Stop it or pass a different environment before running this script.'
}

$appDataDir = Join-Path $env:APPDATA 'com.dn201.mobaxtauri'
$localDir = Join-Path $env:LOCALAPPDATA 'com.dn201.mobaxtauri'
$webviewDir = Join-Path $localDir 'EBWebView'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupRoot = Join-Path $repoRoot "tmp\docs-screenshot-backup-$stamp"
$appDataBackup = Join-Path $backupRoot 'appdata'
$webviewBackup = Join-Path $backupRoot 'EBWebView'
$hadAppData = Test-Path -LiteralPath $appDataDir
$hadWebview = Test-Path -LiteralPath $webviewDir

$base = "http://127.0.0.1:$DriverPort"
$script:SessionId = $null
$script:DriverProcess = $null
$captured = @()

function Copy-Tree {
    param([string]$Source, [string]$Destination)
    if (-not (Test-Path -LiteralPath $Source)) { return }
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    $result = & robocopy $Source $Destination /E /COPY:DAT /R:1 /W:1 /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed copying '$Source' to '$Destination' (exit $LASTEXITCODE)." }
}

function Remove-Tree {
    param([string]$Path)
    if (Test-Path -LiteralPath $Path) {
        & cmd /c "rmdir /s /q `"$Path`"" | Out-Null
    }
    if (Test-Path -LiteralPath $Path) { Remove-Item -Recurse -Force -LiteralPath $Path }
}

function Write-Utf8NoBom {
    param([string]$Path, [string]$Content)
    [System.IO.File]::WriteAllText($Path, $Content, [System.Text.UTF8Encoding]::new($false))
}

function Invoke-Wd {
    param([string]$Method, [string]$Path, $Body = $null, [int]$TimeoutSec = 30)
    $params = @{ Uri = "$base$Path"; Method = $Method; TimeoutSec = $TimeoutSec }
    if ($null -ne $Body) {
        $params.Body = ($Body | ConvertTo-Json -Depth 12 -Compress)
        $params.ContentType = 'application/json'
    }
    Invoke-RestMethod @params
}

function Invoke-Js {
    param([string]$Script)
    $response = Invoke-Wd -Method 'Post' -Path "/session/$($script:SessionId)/execute/sync" -Body @{ script = $Script; args = @() }
    return $response.value
}

function Send-Shortcut {
    param([string]$Key, [switch]$Shift)
    $keyJson = $Key | ConvertTo-Json -Compress
    $shiftLit = if ($Shift) { 'true' } else { 'false' }
    $js = @"
return (function () {
  const event = new KeyboardEvent('keydown', {
    key: $keyJson,
    ctrlKey: true,
    shiftKey: $shiftLit,
    bubbles: true,
    cancelable: true
  });
  // Dispatch on body (not window) so event.target is an Element and the
  // app's shortcut handler can call target.matches(...) like real keystrokes.
  (document.body || document.documentElement).dispatchEvent(event);
  return true;
})()
"@
    Invoke-Js $js | Out-Null
}

function Click-Button {
    param([string]$Text)
    $textJson = $Text | ConvertTo-Json -Compress
    $js = @"
return (function () {
  const wanted = $textJson;
  const buttons = Array.from(document.querySelectorAll('button'));
  const visible = buttons.filter((el) => el.getClientRects().length > 0);
  const button = visible.find((el) => (el.innerText || '').trim() === wanted);
  if (!button) {
    return JSON.stringify({
      ok: false,
      buttons: visible.slice(0, 40).map((el) => (el.innerText || '').trim())
    });
  }
  button.click();
  return JSON.stringify({ ok: true });
})()
"@
    $result = Invoke-Js $js
    $parsed = $result | ConvertFrom-Json
    if (-not $parsed.ok) {
        throw "Button '$Text' not found. Visible buttons: $($parsed.buttons -join ', ')"
    }
}

function Resize-AppWindow {
    param([int]$Width = 1620, [int]$Height = 1050)
    if (-not ('DocsCaptureWin32' -as [type])) {
        Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class DocsCaptureWin32 {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
}
'@
    }
    for ($i = 0; $i -lt 20; $i++) {
        $proc = Get-Process mobaxtauri -ErrorAction SilentlyContinue |
            Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } |
            Select-Object -First 1
        if ($proc) {
            [DocsCaptureWin32]::MoveWindow($proc.MainWindowHandle, 40, 40, $Width, $Height, $true) | Out-Null
            return
        }
        Start-Sleep -Milliseconds 250
    }
    Write-Warning 'Could not find the main window to resize; using the default window size.'
}

function Wait-AppReady {
    param([int]$TimeoutSec = 30)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            $ready = Invoke-Js @'
return (function () {
  const store = window.__MOBAXTERM_STORE;
  if (!store) return false;
  const state = store.getState();
  if (!state || state.isLoading) return false;
  return Boolean(document.body && document.body.innerText.includes('Welcome back'));
})()
'@
            if ($ready -eq $true) { return }
        } catch {
        }
        Start-Sleep -Milliseconds 250
    }
    $diagnostics = 'unavailable'
    try {
        $diagnostics = Invoke-Js @'
return JSON.stringify({
  href: location.href,
  title: document.title,
  readyState: document.readyState,
  store: typeof window.__MOBAXTERM_STORE,
  body: document.body ? document.body.innerText.slice(0, 400) : '<no body>'
})
'@
    } catch {
        $diagnostics = "diagnostics failed: $($_.Exception.Message)"
    }
    throw "Timed out waiting for the MobaXTauri UI to become ready. Page state: $diagnostics"
}

function Refresh-App {
    Invoke-Wd -Method 'Post' -Path "/session/$($script:SessionId)/refresh" -Body @{} | Out-Null
    Start-Sleep -Milliseconds 600
    Wait-AppReady
    Start-Sleep -Milliseconds 1200
}

function Save-Screenshot {
    param([string]$FileName)
    $path = Join-Path $OutDir $FileName
    $shot = Invoke-Wd -Method 'Get' -Path "/session/$($script:SessionId)/screenshot" -TimeoutSec 45
    if (-not $shot.value) { throw "WebDriver returned no screenshot data for $FileName" }
    $bytes = [Convert]::FromBase64String($shot.value)
    [System.IO.File]::WriteAllBytes($path, $bytes)
    $size = [math]::Round($bytes.Length / 1KB)
    Write-Host "Captured $FileName (${size} KB)"
    $script:captured += $FileName
}

function New-DemoAppData {
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $nowSec = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()

    $sessions = @(
        @{
            id = 'cfg-prod-web-01'; name = 'prod-web-01'; type = 'ssh'
            host = 'web01.prod.example.com'; user = 'deploy'; port = 22
            tag = 'prod'; folderId = 'folder-prod'; os = 'ubuntu'
            notes = 'Primary web node; static demo profile.'
            allowKeyboardInteractive = $true; savePassword = $false; isFavorite = $true
        },
        @{
            id = 'cfg-prod-db-01'; name = 'prod-db-01'; type = 'ssh'
            host = 'db01.prod.example.com'; user = 'dba'; port = 22
            tag = 'prod'; folderId = 'folder-prod'; os = 'debian'
            notes = 'Primary database node; check replication lag before restarts.'
            allowKeyboardInteractive = $true; savePassword = $false; isFavorite = $true
        },
        @{
            id = 'cfg-prod-cache-01'; name = 'prod-cache-01'; type = 'ssh'
            host = 'cache01.prod.example.com'; user = 'deploy'; port = 22
            tag = 'prod'; folderId = 'folder-prod'; os = 'ubuntu'
            notes = 'In-memory cache cluster endpoint.'
            allowKeyboardInteractive = $true; savePassword = $false; isFavorite = $false
        },
        @{
            id = 'cfg-staging-api-01'; name = 'staging-api-01'; type = 'ssh'
            host = 'api.staging.example.com'; user = 'release'; port = 2222
            tag = 'staging'; folderId = 'folder-staging'; os = 'ubuntu'
            notes = 'Staging API host for release verification.'
            allowKeyboardInteractive = $true; savePassword = $false; isFavorite = $false
        },
        @{
            id = 'cfg-bastion-eu'; name = 'bastion-eu'; type = 'ssh'
            host = 'bastion.eu.example.com'; user = 'ops'; port = 22
            tag = 'staging'; folderId = 'folder-staging'; os = 'debian'
            notes = 'Shared jump host for the EU staging network.'
            allowKeyboardInteractive = $true; savePassword = $false; isFavorite = $false
        },
        @{
            id = 'cfg-dev-sandbox'; name = 'dev-sandbox'; type = 'ssh'
            host = 'sandbox.dev.example.com'; user = 'dev'; port = 22
            tag = 'dev'; folderId = $null; os = 'linux'
            notes = 'Disposable VM for build tests.'
            allowKeyboardInteractive = $true; savePassword = $false; isFavorite = $true
        }
    )

    $folders = @(
        @{ id = 'folder-prod'; name = 'Production'; isCollapsed = $false },
        @{ id = 'folder-staging'; name = 'Staging'; isCollapsed = $false }
    )

    $snippets = @(
        @{ id = 'snippet-disk'; name = 'Check disk usage'; command = 'df -h' },
        @{ id = 'snippet-procs'; name = 'Top CPU processes'; command = 'ps aux --sort=-%cpu | head -20' },
        @{ id = 'snippet-auth'; name = 'Recent SSH failures'; command = 'sudo journalctl -u ssh -n 50 --no-pager' },
        @{ id = 'snippet-docker'; name = 'Running containers'; command = 'docker ps --format "table {{{{.Names}}}}\t{{{{.Status}}}}"' }
    )

    $workspaces = @(
        @{
            id = "workspace-$($now - 12 * 60 * 1000)"
            name = 'Production checks'
            configIds = @('cfg-prod-web-01', 'cfg-prod-db-01', 'cfg-prod-cache-01')
            activeIndex = 0; paneIndices = @(0, 1); activePaneIndex = 0; paneLayout = 'columns'
            paneSplitRatios = @{ columnRatio = 0.5; rowRatio = 0.5 }
            savedAt = $now - 12 * 60 * 1000
        },
        @{
            id = "workspace-$($now - 3 * 60 * 60 * 1000)"
            name = 'Release watch'
            configIds = @('cfg-staging-api-01', 'cfg-bastion-eu', 'cfg-prod-web-01', 'cfg-dev-sandbox')
            activeIndex = 0; paneIndices = @(0, 1, 2, 3); activePaneIndex = 1; paneLayout = 'grid'
            paneSplitRatios = @{ columnRatio = 0.58; rowRatio = 0.5 }
            savedAt = $now - 3 * 60 * 60 * 1000
        },
        @{
            id = "workspace-$($now - 2 * 24 * 60 * 60 * 1000)"
            name = 'Local scratch'
            configIds = @('local', 'cfg-dev-sandbox')
            activeIndex = 0; paneIndices = @(0, 1); activePaneIndex = 0; paneLayout = 'rows'
            paneSplitRatios = @{ columnRatio = 0.5; rowRatio = 0.55 }
            savedAt = $now - 2 * 24 * 60 * 60 * 1000
        }
    )

    $history = @(
        @{ id = 'hist-1'; sessionId = 'local'; sessionName = 'Local Terminal'; status = 'connected'; timestamp = $now - 60 * 60 * 1000 },
        @{ id = 'hist-2'; sessionId = 'cfg-prod-web-01'; sessionName = 'prod-web-01'; host = 'web01.prod.example.com'; status = 'connected'; timestamp = $now - 30 * 60 * 1000 },
        @{ id = 'hist-3'; sessionId = 'cfg-prod-db-01'; sessionName = 'prod-db-01'; host = 'db01.prod.example.com'; status = 'disconnected'; timestamp = $now - 25 * 60 * 1000 }
    )

    $document = @{
        schemaVersion = 6
        sessions = $sessions
        folders = $folders
        snippets = $snippets
        workspaces = $workspaces
        connectionHistory = $history
        lastWorkspace = $null
    }

    $knownHosts = @(
        @{
            host = 'web01.prod.example.com'; port = 22; keyType = 'ssh-ed25519'
            fingerprint = 'SHA256:6xQ0kYp2rP9mZ3nJ7vS1cT4wB8fH5aL0dE2gU7iO3qM'
            firstSeen = $nowSec - 30 * 24 * 60 * 60
        },
        @{
            host = 'api.staging.example.com'; port = 2222; keyType = 'ecdsa-sha2-nistp256'
            fingerprint = 'SHA256:StAgInGdemoFingerprint0123456789AbCdEfGhIjKlMnOp'
            firstSeen = $nowSec - 10 * 24 * 60 * 60
        }
    )

    $historyEntries = @(
        @{ id = 'cmd-1'; command = 'uptime'; sessionId = 'cfg-prod-web-01'; sessionName = 'prod-web-01'; sessionKind = 'ssh'; cwd = '/srv/app'; exitCode = 0; pinned = $false; timestamp = $now - 120 * 1000 },
        @{ id = 'cmd-2'; command = 'df -h'; sessionId = 'cfg-prod-web-01'; sessionName = 'prod-web-01'; sessionKind = 'ssh'; cwd = '/srv/app'; exitCode = 0; pinned = $true; timestamp = $now - 10 * 60 * 1000 },
        @{ id = 'cmd-3'; command = "docker ps --format 'table {{.Names}}\t{{.Status}}'"; sessionId = 'cfg-prod-db-01'; sessionName = 'prod-db-01'; sessionKind = 'ssh'; cwd = '/opt/db'; exitCode = 0; pinned = $false; timestamp = $now - 25 * 60 * 1000 },
        @{ id = 'cmd-4'; command = 'systemctl status nginx --no-pager'; sessionId = 'cfg-prod-web-01'; sessionName = 'prod-web-01'; sessionKind = 'ssh'; cwd = '/srv/app'; exitCode = 1; pinned = $false; timestamp = $now - 35 * 60 * 1000 },
        @{ id = 'cmd-5'; command = 'kubectl get pods -n staging'; sessionId = 'cfg-staging-api-01'; sessionName = 'staging-api-01'; sessionKind = 'ssh'; cwd = '/home/release'; exitCode = 0; pinned = $false; timestamp = $now - 48 * 60 * 1000 },
        @{ id = 'cmd-6'; command = 'journalctl -u nginx -n 50 --no-pager'; sessionId = 'cfg-prod-web-01'; sessionName = 'prod-web-01'; sessionKind = 'ssh'; cwd = '/srv/app'; exitCode = 0; pinned = $true; timestamp = $now - 70 * 60 * 1000 }
    )

    $commandHistory = @{
        schemaVersion = 1
        enabled = $true
        skipSensitive = $true
        entries = $historyEntries
    }

    New-Item -ItemType Directory -Force -Path $appDataDir | Out-Null
    Write-Utf8NoBom -Path (Join-Path $appDataDir 'mobaxtauri-data.json') -Content ($document | ConvertTo-Json -Depth 12)
    Write-Utf8NoBom -Path (Join-Path $appDataDir 'known_hosts.json') -Content ($knownHosts | ConvertTo-Json -Depth 8)
    Write-Utf8NoBom -Path (Join-Path $appDataDir 'command-history.json') -Content ($commandHistory | ConvertTo-Json -Depth 12)
}

try {
    Write-Host 'Backing up existing MobaXTauri app data and webview profile...'
    New-Item -ItemType Directory -Force -Path $backupRoot | Out-Null
    if ($hadAppData) { Copy-Tree -Source $appDataDir -Destination $appDataBackup }
    if ($hadWebview) { Copy-Tree -Source $webviewDir -Destination $webviewBackup }

    Remove-Tree $appDataDir
    Remove-Tree $webviewDir
    New-DemoAppData

    Write-Host 'Starting tauri-driver...'
    $script:DriverProcess = Start-Process -FilePath 'tauri-driver' `
        -ArgumentList @('--port', "$DriverPort", '--native-driver', "`"$NativeDriverPath`"") `
        -PassThru -WindowStyle Hidden

    $driverReady = $false
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 250
        try {
            Invoke-RestMethod -Uri "$base/status" -TimeoutSec 2 | Out-Null
            $driverReady = $true
            break
        } catch {
        }
    }
    if (-not $driverReady) { throw 'tauri-driver did not become ready.' }

    Write-Host "Launching app: $AppPath"
    $appBody = @{
        capabilities = @{
            alwaysMatch = @{
                'tauri:options' = @{ application = $AppPath }
            }
        }
    }
    $sessionResponse = Invoke-Wd -Method 'Post' -Path '/session' -Body $appBody -TimeoutSec 60
    $script:SessionId = $sessionResponse.value.sessionId
    if (-not $script:SessionId) { throw 'WebDriver did not return a session id.' }
    Write-Host "WebDriver session: $($script:SessionId)"

    try {
        Invoke-Wd -Method 'Post' -Path "/session/$($script:SessionId)/window/rect" -Body @{ width = 1602; height = 1009; x = 40; y = 40 } | Out-Null
    } catch {
        Write-Host "Window resize not supported by driver: $($_.Exception.Message)"
    }

    Wait-AppReady
    Start-Sleep -Milliseconds 1000
    Resize-AppWindow

    Invoke-Js @'
return (function () {
  localStorage.setItem('app-theme', 'aurora');
  localStorage.setItem('appearance-mode', 'dark');
  localStorage.setItem('app-density', 'comfortable');
  return true;
})()
'@ | Out-Null
    Refresh-App

    $dark = Invoke-Js 'return document.documentElement.classList.contains("dark") || document.documentElement.getAttribute("data-theme") === "dark";'
    Write-Host "Dark mode active: $dark"

    Save-Screenshot 'dashboard-current.png'

    Refresh-App
    Send-Shortcut -Key 'o' -Shift
    Start-Sleep -Milliseconds 900
    Save-Screenshot 'workspace-library.png'

    Refresh-App
    Send-Shortcut -Key 'k'
    Start-Sleep -Milliseconds 700
    Save-Screenshot 'command-palette.png'

    Refresh-App
    Send-Shortcut -Key 'r' -Shift
    Start-Sleep -Milliseconds 1100
    Save-Screenshot 'command-history.png'

    Refresh-App
    Send-Shortcut -Key ','
    Start-Sleep -Milliseconds 800
    Click-Button 'SSH'
    Start-Sleep -Milliseconds 700
    Save-Screenshot 'settings-ssh.png'

    Click-Button 'History'
    Start-Sleep -Milliseconds 700
    Save-Screenshot 'settings-history.png'

    Click-Button 'Appearance'
    Start-Sleep -Milliseconds 700
    Save-Screenshot 'settings-appearance.png'

    Write-Host "Captured $($script:captured.Count) screenshot(s) into $OutDir"
}
finally {
    Write-Host 'Restoring original MobaXTauri data...'
    if ($script:SessionId) {
        try { Invoke-Wd -Method 'Delete' -Path "/session/$($script:SessionId)" -TimeoutSec 15 | Out-Null } catch {}
    }
    Start-Sleep -Milliseconds 800
    Get-Process mobaxtauri -ErrorAction SilentlyContinue | ForEach-Object {
        try { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
    if ($script:DriverProcess -and -not $script:DriverProcess.HasExited) {
        try { Stop-Process -Id $script:DriverProcess.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
    Start-Sleep -Milliseconds 500

    Remove-Tree $appDataDir
    Remove-Tree $webviewDir
    if ($hadAppData) {
        Copy-Tree -Source $appDataBackup -Destination $appDataDir
    }
    if ($hadWebview) {
        Copy-Tree -Source $webviewBackup -Destination $webviewDir
    }

    if ($script:captured.Count -gt 0 -and -not $KeepBackup) {
        Remove-Tree $backupRoot
    } elseif (Test-Path -LiteralPath $backupRoot) {
        Write-Host "Backup kept at $backupRoot"
    }
    Write-Host 'Restore complete.'
}
