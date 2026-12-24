# Startup, logging, and diagnostics

MobaXTauri records each launch, detects repeated startup failures, falls back to safe mode, and collects redacted support data. These mechanisms exist because a webview or GPU failure can terminate a Tauri desktop app before the frontend can report anything.

## Startup beacon and safe mode

`StartupService` (`startup.rs`) writes `startup-state.json` in the app data directory with `StartupReport`:

```json
{
  "phase": "init",
  "since_ms": 1712345678901,
  "app_version": "0.21.0",
  "pid": 12345,
  "failures": 0
}
```

### Phases

| Phase | Recorded when |
| :--- | :--- |
| `init` | `StartupService::attach` during Tauri setup |
| `page-load` | Tauri's `on_page_load` hook fires for the window |
| `ready` | Frontend calls `startup_phase("ready")` on mount, which deletes the beacon |

`startup_phase` also accepts arbitrary non-`ready` phase strings.

### Previous-launch report and failure counting

- On launch, `attach` reads the beacon. If the previous report exists with `phase != "ready"`, it is kept as `previous_report`, the failure count increments from the previous count, and a warning is logged.
- If the previous launch reached `ready` (beacon deleted), failures reset to 0.
- The frontend calls `startup_report` and `startup_safe_mode` on mount and shows the previous-crash banner and **Dismiss** unless safe mode is active.

### Safe-mode triggers

Safe mode is enabled when either:

- `MOBAXTAURI_SAFE_MODE` is set to `1`, `true`, or `yes` (trimmed, case-insensitive), or
- failures are at least `2` (`SAFE_MODE_FAILURE_THRESHOLD`).

Backend state is exposed via `startup_safe_mode`. Frontend effects (`utils/runtimeMode.ts`, `Terminal.tsx`):

- Skips the WebGL addon and uses the DOM renderer.
- Ignores custom/user terminal themes and app-skin sync (falls back to built-in light/dark xterm themes).
- Disables automatic connections; restored/opened tabs wait for `R`.
- Hides the previous-crash banner.
- Shows the safe-mode banner with **Turn off for this session**, which calls the exported `setSafeMode(false)` and hides the banner for the current run.

## Logging

`tauri-plugin-log` is configured in `lib.rs::run`:

- Level: `Info`.
- Rotation: keep the 3 most recent files, 2 MiB maximum per file.
- Timezone: local time.
- A `std::panic::set_hook` logs `Unhandled panic: {info}`.

At startup the backend logs app version, PID, OS, architecture, WebView version, and the resolved app data and log directories. Page loads and close requests are also logged. `open_logs_folder` creates and opens the application log directory with the OS opener.

## Support diagnostics report

`diagnostics_export_report` builds a plain-text report and writes `diagnostics-report-<unix_ms>.txt` into the log directory:

- Header: app version, OS/architecture, WebView version, safe mode flag, app data directory, log directory.
- Startup state: the raw `startup-state.json` content or `<no startup-state.json; the last launch reached the UI>`.
- Logs: up to 3 `.log` files in the log directory, newest first by modification time, each tail limited to 64 KiB (a partial first line from a mid-file seek is dropped). Any line whose lowercase text contains `password`, `passphrase`, `private key`, or `secret` is omitted. If no logs exist the section says `<no log files>`.

The report path is returned to the frontend and shown in **Settings → About → Export diagnostics**. The redaction is keyword-based, so review the report before sharing it publicly.

## Per-session connection diagnostics

`ssh_connect` stores `ConnectionDiagnostics` in `DiagnosticsService` (`diagnostics.rs`) after every successful connection:

- Target details, connected timestamp, ProxyJump session ID
- Phase timings: TCP, authentication, shell, SFTP, total
- Authentication methods attempted and used, server banner, host-key type and fingerprint, SFTP home

The frontend retrieves it with `ssh_diagnostics` for the Connection diagnostics modal and copies/saves a plain-text report. No passwords, passphrases, or private keys are included.

## Webview data repair

`webview_clear_data` calls `clear_all_browsing_data` on the main webview window. It is exposed as **Settings → About → Clear webview data** with a confirmation explaining that cached webview data and local storage (themes, shortcuts, sort order, quick-connect history) reset. Saved sessions, the vault, keys, logs, and command history are backend data and are not affected. The frontend does not reload automatically.

## Diagnostic workflows

- **Windows diagnostics** (`.github/workflows/windows-diagnostics.yml`) is a manual workflow that builds a debug binary with a console subsystem and uploads it as `MobaXTauri-console-debug`. Debug builds print Rust panics and logs to the console.
- The application exposes a one-click support report and an open-logs helper in **Settings → About**.
- Startup failures are investigated with the beacon phases, rotated logs, OS event log, WebView2 runtime check, and safe mode. The user-facing steps live in [Troubleshooting](../user-guide/troubleshooting.md#startup-failure).
