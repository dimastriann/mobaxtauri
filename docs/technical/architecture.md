# Architecture

MobaXTauri is a Tauri v2 desktop application: a React/TypeScript webview renders the UI, Tauri IPC connects it to an asynchronous Rust backend in the same process, and the backend talks to SSH servers over `russh`/`russh-sftp` and to local files, the OS keychain, and the filesystem.

```mermaid
flowchart TD
    UI["React 19 + TypeScript + Chakra UI v3 + Xterm.js"] -->|"invoke(command, args)"| IPC["Tauri 2 IPC - src-tauri/src/lib.rs"]
    IPC -->|"listen(event)"| UI
    IPC --> SM["SessionManager + ssh.rs (russh)"]
    IPC --> SFTP["SFTP commands + transfers + sftp_* modules"]
    IPC --> SEC["KnownHosts, Credentials (Stronghold), VaultKey, AuthPrompts"]
    IPC --> DATA["Persistence, CommandHistory, SessionLog, SshKeys, Startup"]
    IPC --> LOCAL["LocalShell (portable-pty), LocalFs, PortForward"]
    SM --> REMOTE["Remote SSH servers"]
    SFTP --> REMOTE
    SFTP --> FS["Local filesystem"]
    SEC --> KEYCHAIN["OS keychain / Argon2id fallback"]
    DATA --> APPDATA["App data directory"]
    LOCAL --> OS["OS PTYs / local filesystem"]
```

## Runtime stack

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| Desktop runtime | Tauri 2 (resolved 2.10.x) | Window management, IPC, plugins, capabilities |
| Frontend | React 19, TypeScript 5.8, Chakra UI v3, Zustand 5 | Vite 7 build; Vitest + Testing Library tests |
| Terminal | Xterm.js 6 with fit, search, unicode11, and WebGL addons | WebGL falls back to the DOM renderer |
| Backend | Rust (edition 2021), Tokio | Rust toolchain pinned to 1.92.0; Clippy and rustfmt enforced |
| SSH / SFTP | `russh` 0.63.3 (`ring`, `flate2`), `russh-sftp` 3.0.1 | Keepalive 15 s / max 3; async channels and tasks |
| Vault | `iota_stronghold` 2.1, `keyring` 4, `argon2` 0.5, `zeroize` 1 | Stronghold vault with OS keychain or master-password key |
| Local terminals | `portable-pty` 0.9 | Native PTYs on Windows, macOS, and Linux |
| Tauri plugins | store, log, dialog, opener, clipboard-manager | Registered in `lib.rs::run` |

Versions come from `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `package.json`, and `rust-toolchain.toml`.

## Process and window model

- The application is one Rust process with a `main` Tauri window. Each pop-out terminal creates an additional Tauri webview window (`detached-<sanitized-session-id>`) that loads the same frontend bundle with `index.html?detached=<session-id>`.
- The backend holds all live SSH connections in the main app process. A pop-out window attaches to the still-running backend session instead of reconnecting.
- Tauri capabilities restrict each window: `capabilities/default.json` grants the main window core, opener, dialog, clipboard, store, and log permissions; `capabilities/detached.json` grants detached windows only core defaults plus window close/destroy and dialog permissions.
- Closing the main window is intercepted when live SSH sessions exist: the backend prevents the close and emits `app-close-requested`; the frontend confirms and then calls `quit_app`.

## Application state and services

`AppState` in `src-tauri/src/lib.rs` holds the core shared state:

| Field | Type | Responsibility |
| :--- | :--- | :--- |
| `ssh_sessions` | `SessionManager` | Live SSH handles, write locks, health monitors, idle timeout tracking |
| `sftp_sessions` | `Mutex<HashMap<String, Arc<SftpSession>>>` | Cached SFTP client per session ID |
| `sftp_homes` | `Mutex<HashMap<String, String>>` | Cached remote home directory per session ID |
| `diagnostics` | `DiagnosticsService` | Last connection diagnostics report per session ID |

Additional services are registered with Tauri's managed state in `run()`: `PersistenceService`, `CredentialService`, `KnownHostsService`, `CommandHistoryService`, `AuthPromptService`, `SshKeyService`, `TransferManager`, `ForwardManager`, `LocalShellManager`, and `StartupService`. `StartupService` and `CommandHistoryService` attach to the `AppHandle` in `.setup()` so they can resolve app data paths.

Plugin setup in `run()`: Tauri store, log (Info level, 3 rotated files, 2 MiB max, local timezone), opener, dialog, and clipboard manager. A panic hook logs unhandled panics.

## Core data flows

### Terminal I/O

1. **Input**: `Terminal.tsx` captures xterm data and calls `ssh_send_data` or `local_shell_write` directly over IPC. Input is serialized per session by a write lock and marks the session active for idle-timeout purposes.
2. **Output**: Rust tasks decode output into UTF-8 safe chunks, emit `terminal-data-<sessionId>` events, optionally write to the session log, and mark activity. The frontend queues output into a bounded buffer and writes it to xterm in animation-frame slices.
3. **Resize**: xterm fit changes call `ssh_resize` or `local_shell_resize`, which update the PTY window size.

### Connection lifecycle

`ssh_connect` resolves saved credentials, opens an optional ProxyJump channel, runs the SSH handshake and authentication order (agent → public key → password → keyboard-interactive), opens the shell and SFTP channels, records timings and diagnostics, and registers the session with `SessionManager`. `ssh-session-state`, `ssh-host-key`, `ssh-auth-prompt`, and `ssh-health` events keep the frontend in sync.

See [SSH lifecycle](ssh-lifecycle.md) for the full sequence.

### SFTP and transfers

SFTP browsing commands reuse the cached `SftpSession` for the session ID. Transfers are orchestrated by `TransferManager`, which enforces global concurrency (default 3, range 1–4) and a token-bucket bandwidth budget, and emits `sftp-transfer` events. Every transfer kind (single file, copy, folder, sync) shares the 64 KiB streaming and resume primitives in `sftp_transfer.rs`.

See [SFTP and transfers](sftp-transfers.md).

### Persistence

The frontend owns the shape of session, folder, snippet, workspace, and connection-history rows and sends an `AppDataDocument` to `save_app_data`. The Rust `PersistenceService` forces schema version 6, strips transient session fields, and writes `mobaxtauri-data.json` atomically via a temp file and rename. Secrets live separately in Stronghold.

See [Persistence and vault](persistence-vault.md).

## Architectural principles

- **Rust-first**: data assembly, aggregation, policy, validation, and security decisions belong in Rust modules with unit tests. TypeScript keeps what inherently needs the webview: Xterm.js buffer/keystroke handling, rendering, locale/date formatting, and pure view state.
- **Thin commands**: `#[tauri::command]` functions validate arguments, delegate to a module, and map results to `Result<T, String>`. Error strings are user-facing messages; the frontend only branches on documented sentinels.
- **Session-scoped isolation**: events for streams carry the session ID in the event name (`terminal-data-<id>`, `local-shell-exit-<id>`), and backend maps are keyed by session ID so parallel tabs do not interfere.
- **Fail closed on trust**: host-key verification fails closed when the known-hosts store errors; vault loading never overwrites an existing vault that cannot be opened.
- **Atomicity where it matters**: app data, command history, and the startup beacon use temp-file-and-rename writes; partial transfers keep explicit resume metadata rather than renaming incomplete files into place.
