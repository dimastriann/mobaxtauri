# Troubleshooting a startup failure

MobaXTauri closes a few seconds after launch on a machine, but builds run from
source work? Work through this list; each step narrows down whether the backend,
the webview, or the operating system stopped the app.

## 1. Collect the diagnostic files

Paths use the app identifier (`com.dn201.mobaxtauri`).

| What | Where |
| --- | --- |
| Startup beacon | `%APPDATA%\com.dn201.mobaxtauri\startup-state.json` |
| Application log | `%LOCALAPPDATA%\com.dn201.mobaxtauri\logs\MobaXTauri*.log` |
| WebView2 profile | `%LOCALAPPDATA%\com.dn201.mobaxtauri\EBWebView` |

After a failed launch:

- If `startup-state.json` is missing, the app reached the UI and then exited
  (or was killed) after startup. Look at the log and the OS events below.
- If it contains `"phase": "init"`, the Rust setup did not finish.
- If it contains `"phase": "page-load"`, the backend was running but the window
  never reported ready. This points at WebView2 or the frontend bundle.

The log records panics (the panic hook was added in 0.16.0) and rotates at
2 MB, keeping the three most recent files. From inside the app,
**Settings - About - Open logs folder** opens the directory.

## 2. Read the Windows event log

Event Viewer - Windows Logs - Application: look for `Application Error` entries
for `MobaXTauri.exe` in the launch window and note the **faulting module**
(`WebView2Loader.dll`, `msedgewebview2.exe`, `ntdll.dll`, ...).

Useful PowerShell:

```powershell
Get-WinEvent -FilterHashtable @{ LogName='Application'; StartTime=(Get-Date).AddMinutes(-10) } |
  Where-Object { $_.Message -match 'MobaXTauri' } | Format-List TimeCreated, Id, Message
```

## 3. Check whether the OS is blocking the downloaded binary

Every GitHub release publishes `SHA256SUMS.txt` next to the installers.
Verify a download before running it:

```powershell
Get-FileHash .\MobaXTauri_0.17.0_x64_en-US.msi -Algorithm SHA256
```

Downloaded executables carry the Mark-of-the-Web, and Windows 11 Smart App
Control or Defender can terminate unsigned downloads shortly after launch while
locally built binaries keep working.

```powershell
# Smart App Control state: 0 = off, 1 = enforce, 2 = evaluation
Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name VerifiedAndReputablePolicyState

# Mark-of-the-Web on a downloaded file
Get-Item .\MobaXTauri_Portable.exe -Stream * | Select-Object Stream, Length

# Remove the download marker and retry
Unblock-File .\MobaXTauri_Portable.exe
```

Also check Windows Security - Protection history for blocked items. If Smart
App Control (enforce) is the blocker, the unsigned download cannot run; use a
locally built binary or disable Smart App Control (Windows does not allow
turning it back on without a reset).

## 4. Retry in safe mode

Safe mode disables GPU rendering, custom themes, automatic connections, and
workspace restore:

```powershell
$env:MOBAXTAURI_SAFE_MODE = '1'
.\MobaXTauri_Portable.exe
```

If the app survives in safe mode, the failure is in the GPU/webview path:
**Settings - About - Clear webview data** resets the WebView2 profile, and
GPU-related crashes usually point at the graphics driver or blocked
`msedgewebview2.exe` processes.

## 5. Run the console debug build

The `Windows diagnostics` workflow (Actions - Windows diagnostics - Run
workflow) produces an unsigned debug binary as an artifact. Debug builds keep
a console window, so Rust panic messages and log lines are printed there.
Launch it from PowerShell to capture the output:

```powershell
.\mobaxtauri.exe *> debug-output.txt
```

Attach `debug-output.txt`, the log tail, and `startup-state.json` when
reporting the crash.

## 6. Verify the WebView2 runtime

```powershell
Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -Name pv
```

The installers download the WebView2 bootstrapper when the runtime is missing;
the portable executable does not, so the runtime must already be installed.

## Known crash: faulting module vertdll.dll (fixed in 0.17.1)

Release binaries built with newer Rust toolchains imported `WaitOnAddress` and `WakeByAddressAll` (Rust std thread parking) from `vertdll.dll`. That export access-violates (0xC0000005) on some Windows 11 builds. 0.17.1 pins Rust 1.92.0, which binds the symbols through the `api-ms-win-core-synch-l1-2-0` API set, and the release workflow fails the build if `vertdll.dll` appears in the import table. If you see this crash signature on an older download, upgrade to 0.17.1 or later.
