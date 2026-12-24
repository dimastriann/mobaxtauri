# Troubleshooting

This page covers common connection and file-transfer problems, followed by the startup-failure checklist. For release builds, include your app version, operating system, and any redacted diagnostics when reporting a problem.

## Connection problems

### The host-key dialog appears

This is expected on a host you have not connected to before. Compare the SHA-256 fingerprint with the server operator or provider, then choose **Trust and connect**. If the host was previously trusted and the dialog says **Host key mismatch**, treat it as a potential man-in-the-middle warning: verify the change out of band before choosing **Replace key and connect**, or reject and investigate.

Manage stored keys in **Settings → SSH → Trusted Hosts**. Removing a host requires verification again on the next connection.

### Password authentication is rejected

The terminal re-prompts for a password when a saved password is rejected. Check the username, host, and port, and whether the server allows password authentication. If the server requires OTP/2FA or rejects plain password auth, keep **Allow keyboard-interactive (MFA) prompts** enabled so the keyboard-interactive prompt can run.

If the SSH agent is also selected, the app tries all agent identities first and then falls back to the password method.

### The vault asks for a master password

MobaXTauri normally unlocks the vault with a per-install key from the OS keychain. When that key is unavailable (for example a headless Linux session without Secret Service), the app falls back to an Argon2id key derived from a vault master password. Enter the master password you set when the vault was created. If a vault already exists and the keychain key is lost, restore the keychain entry; the vault cannot be re-keyed without losing existing credentials.

Unlock has a 120-second timeout. Locking the vault does not disconnect active sessions, but saved credentials are unavailable until it is unlocked again.

### ProxyJump fails

The jump-host profile must already be **connected** in an open tab. MobaXTauri reuses a live instance of the selected jump profile; it does not prompt for the jump host automatically. Connect the jump host first, then connect the target profile.

### A prompt times out

Keyboard-interactive prompts wait up to 120 seconds for an answer. Submit or cancel the dialog before the timeout, or reconnect and try again. The connection timeout in **Settings → SSH** (default 15 seconds, range 5–120) applies to the TCP, authentication, shell, and SFTP phases of the initial connection.

### Sessions reconnect repeatedly or stop reconnecting

Auto-reconnect runs only when the session can reconnect without a prompt: SSH agent, private key path, an in-memory password, or a saved vault credential. It is skipped for local tabs, sessions closed by idle timeout, sessions restored from a workspace, safe mode, and while the network is offline.

Press any key during the reconnect countdown to cancel it. In a disconnected terminal, `r` reconnects manually and `q` closes the tab.

### The vault is locked and a session cannot reconnect

Saved credentials are unreadable while the vault is locked. Unlock the vault (or provide the password prompt the terminal shows) before reconnecting. Adjust **Settings → SSH → Credential Vault → Auto-lock after** if the default 15 minutes is too aggressive.

## File-transfer problems

### A transfer failed or the app was closed mid-transfer

Single-file transfers keep a `.mobaxtauri-part` partial file and sidecar; folder transfers keep a snapshot and journal. Failed transfer rows are persisted and reappear after restarting so you can select **Retry**. Resume works only when the source file still matches the sidecar (path, size, and modified time). Cancelling a transfer removes its partial files and resume artifacts.

### A transfer seems stuck in the queue

Check **Settings → SSH → Concurrent transfers** (default 3, range 1–4). Additional transfers wait until a slot is available. Pause/resume and cancel controls are on each queue row. If the session disconnected, its transfers are cancelled.

### Bandwidth looks lower than expected

A global **Bandwidth limit (KB/s)** of `0` means unlimited. A non-zero value caps the combined speed across all sessions. Throttling is applied to folder uploads/downloads; single-file transfers are not throttled per chunk.

### The remote editor refuses to save

A `Destination already exists` or changed-file warning means the server copy changed after loading. Choose **Reload from server** to inspect the other change or **Overwrite anyway** to replace it. Files larger than 5 MB cannot be edited in the built-in editor (use **Edit File** → download or an external editor workflow instead). **Open File** supports files up to 256 MB.

### A sync apply refuses to run

Directory Sync revalidates the preview plan against fresh local and remote trees. If anything changed after the preview, the apply is refused; run **Preview** again. Entries are compared by relative path, size, and modified time.

### SFTP is unavailable

SFTP requires an active, connected SSH tab. The built-in Local Terminal cannot browse remote files. Reconnect the tab if the SFTP panel says **SESSION DISCONNECTED**, and ensure the server allows the SFTP subsystem.

## Startup failure

MobaXTauri closes a few seconds after launch on a machine, but builds run from source work? Work through this list; each step narrows down whether the backend, the webview, or the operating system stopped the app.

### 1. Collect the diagnostic files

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
**Settings → About → Open logs folder** opens the directory.

### 2. Read the Windows event log

Event Viewer → Windows Logs → Application: look for `Application Error` entries
for `MobaXTauri.exe` in the launch window and note the **faulting module**
(`WebView2Loader.dll`, `msedgewebview2.exe`, `ntdll.dll`, ...).

Useful PowerShell:

```powershell
Get-WinEvent -FilterHashtable @{ LogName='Application'; StartTime=(Get-Date).AddMinutes(-10) } |
  Where-Object { $_.Message -match 'MobaXTauri' } | Format-List TimeCreated, Id, Message
```

### 3. Check whether the OS is blocking the downloaded binary

Every GitHub release publishes `SHA256SUMS.txt` next to the installers.
Verify a download before running it:

```powershell
Get-FileHash .\MobaXTauri_0.21.0_x64_en-US.msi -Algorithm SHA256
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

Also check Windows Security → Protection history for blocked items. If Smart
App Control (enforce) is the blocker, the unsigned download cannot run; use a
locally built binary or disable Smart App Control (Windows does not allow
turning it back on without a reset).

### 4. Retry in safe mode

Safe mode disables GPU rendering, custom themes, automatic connections, and
workspace restore:

```powershell
$env:MOBAXTAURI_SAFE_MODE = '1'
.\MobaXTauri_Portable.exe
```

If the app survives in safe mode, the failure is in the GPU/webview path:
**Settings → About → Clear webview data** resets the WebView2 profile, and
GPU-related crashes usually point at the graphics driver or blocked
`msedgewebview2.exe` processes.

On Windows, repeated abnormal launches (two consecutive failed startups) also
enable safe mode automatically for the next launch. Use **Turn off for this
session** in the safe-mode banner to re-enable normal behavior for the current
run.

### 5. Run the console debug build

The `Windows diagnostics` workflow (Actions → Windows diagnostics → Run
workflow) produces an unsigned debug binary as an artifact. Debug builds keep
a console window, so Rust panic messages and log lines are printed there.
Launch it from PowerShell to capture the output:

```powershell
.\mobaxtauri.exe *> debug-output.txt
```

Attach `debug-output.txt`, the log tail, and `startup-state.json` when
reporting the crash.

### 6. Verify the WebView2 runtime

```powershell
Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -Name pv
```

The installers download the WebView2 bootstrapper when the runtime is missing;
the portable executable does not, so the runtime must already be installed.

### Known crash: faulting module vertdll.dll (fixed in 0.17.1)

Release binaries built with newer Rust toolchains imported `WaitOnAddress` and `WakeByAddressAll` (Rust std thread parking) from `vertdll.dll`. That export access-violates (0xC0000005) on some Windows 11 builds. 0.17.1 pins Rust 1.92.0, which binds the symbols through the `api-ms-win-core-synch-l1-2-0` API set, and the release workflow fails the build if `vertdll.dll` appears in the import table. If you see this crash signature on an older download, upgrade to 0.17.1 or later.

## Reporting a problem

1. Open **Settings → About** and select **Export diagnostics** to write a redacted support report, then note the path shown.
2. Attach the diagnostics report, the newest application log if relevant, and `startup-state.json` if the app failed to start.
3. Remove any hostnames, usernames, commands, or paths you do not want to share. Never attach private keys, passwords, real session logs, or command history.
4. Report bugs on the [issue tracker](https://github.com/dimastriann/mobaxtauri/issues) and vulnerabilities privately per [SECURITY.md](https://github.com/dimastriann/mobaxtauri/blob/main/SECURITY.md).
