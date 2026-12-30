# Backend modules

The Rust backend lives in `src-tauri/src/`. `lib.rs` declares modules, owns `AppState`, implements all Tauri commands, and wires services. Each service is a plain struct registered with Tauri's managed state; there are no Tauri plugin crates beyond the official store, log, dialog, opener, and clipboard plugins.

## Module map

| Module | Key type(s) | Responsibility |
| :--- | :--- | :--- |
| `lib.rs` | `AppState` | Commands, managed services, setup, window close policy, startup logging |
| `session_types.rs` | `SshConnectRequest`, event structs, status enums | Shared SSH request/event contracts and timeout validation |
| `session_manager.rs` | `SessionManager`, `ManagedSshSession` | Live session registry, write locks, output drain task, health monitor, idle timeout |
| `ssh.rs` | `ClientHandler`, `SshSession`, `ConnectReport` | russh handler, host-key checks, authentication, shell/SFTP channel setup, output batching |
| `known_hosts.rs` | `KnownHostsService`, `KnownHost` | TOFU host-key storage and matching in `known_hosts.json` |
| `credentials.rs` | `CredentialService`, `CredentialVault` | Stronghold vault open/lock, credential save/get/delete |
| `vault_key.rs` | `VaultKeyService` | OS keychain key storage and Argon2id master-password fallback |
| `auth_prompts.rs` | `AuthPromptService` | Keyboard-interactive prompt bridge with 120 s timeout |
| `persistence.rs` | `PersistenceService`, `AppDataDocument` | App data load/migrate/validate, atomic save, selective backup export |
| `transfers.rs` | `TransferManager`, `TransferEvent` | Queue, concurrency limit, pause/cancel handles, token-bucket bandwidth throttle |
| `sftp_transfer.rs` | Transfer flows | Streaming single-file, copy, folder download/upload with resume and progress events |
| `sftp_resume.rs` | `ResumeSource`, sidecars | Single-file partial resume metadata and validation |
| `sftp_folder_resume.rs` | `FolderSnapshot`, journal helpers | Folder snapshot/journal resume and safe relative-path checks |
| `sftp_sync.rs` | `SyncPlan`, `SyncApplyResult` | Pure sync planning and revalidated apply |
| `sftp_conflict.rs` | `ConflictPolicy` | Conflict markers, destination resolution, suffixed rename generation |
| `sftp_permissions.rs` | `set_permissions` | Preserve file-type bits while changing access mode |
| `sftp_remove.rs` | `RemoveManyResult` | Single and batch remote removal with lstat classification, recursive folders, symlink-safe traversal, and per-path failures |
| `file_search.rs` | `SearchManager`, `SearchOutcome` | Cancelable recursive local/SFTP filename search with result and visited-directory caps |
| `file_checksum.rs` | `ChecksumResult`, `ChecksumVerification` | Streaming SHA-256 for local/SFTP files plus expected-digest normalization and comparison |
| `sftp_utils.rs` | path/tree helpers | Path join, tree walkers, permissions formatting/merging, upload chunk retry |
| `port_forward.rs` | `ForwardManager`, `PortForward` | Local, dynamic SOCKS5, and remote forwards |
| `local_shell.rs` | `LocalShellManager`, `LocalShellOption` | Shell profile discovery, PTY spawn, output/exit events |
| `local_fs.rs` | `LocalListing`, `LocalRemoveManyResult` | Local directory listing and file operations |
| `ssh_keys.rs` | `SshKeyService`, `SshKeyMetadata` | Key generation, registration, metadata, export, deployment |
| `command_history.rs` | `CommandHistoryService`, entries | Opt-in history storage, sensitive filter, search, pin/delete/clear |
| `session_log.rs` | `SessionLogService`, `SessionLogWriter` | Opt-in plain-text logging, ANSI stripping, retention |
| `recording.rs` | `export_svg` | SVG terminal transcript export |
| `terminal_theme.rs` | `TerminalTheme` | Nine built-in terminal color schemes |
| `terminal_links.rs` | `validate_external_http_url` | Strict HTTP(S) URL allowlist before terminal links reach the OS opener |
| `startup.rs` | `StartupService`, `StartupReport` | Startup beacon phases, failure counter, safe-mode decision |
| `diagnostics.rs` | `DiagnosticsService`, `ConnectionDiagnostics` | Per-session connection timings and metadata |
| `diagnostics_report.rs` | `build_report`, `redact_line` | Redacted support report from environment, beacon, and log tails |
| `health.rs` | `HealthSnapshot`, `collect_health` | Linux-oriented remote CPU/RAM/swap/disk probe |

`lib.rs` exports most modules publicly; `credentials`, `diagnostics_report`, `health`, `persistence`, `recording`, `session_manager`, `session_types`, `sftp_conflict`, and `vault_key` are private to the crate.

## Key invariants

### SSH sessions

- Every session has one shared write lock serializing `ssh_send_data`, and a drain task consuming the shell channel read half so the russh connection loop cannot block on a full queue.
- Output is split at UTF-8 boundaries before emission, batched up to 256 KiB (64 KiB coalescing with a 4 ms delay), optionally logged, and emitted as `terminal-data-<sessionId>`.
- Activity timestamps update on input writes and output batches; the health monitor uses them for idle-session close.
- Disconnecting removes the session handle, SFTP cache/home, cancels session transfers and forwards, and cancels pending auth prompts.
- Host-key verification fails closed if the known-hosts store cannot be read; certificate host keys are refused.

### Terminal links and clipboard

- Terminal links are restricted to absolute HTTP(S) URLs with a host; embedded credentials, whitespace/control characters, local paths, and other schemes are rejected before opening.
- `terminal_open_http_url` owns the final policy check and the opener call; raw URLs are never logged. Printed URLs use the default `@xterm/addon-web-links` HTTP(S) regex, while OSC 8 uses xterm's built-in link handler with `allowNonHttpProtocols: false`.
- Both link mechanisms require Ctrl/Cmd+left-click and report the actual target on hover. Context-menu Paste uses the clipboard plugin followed by `term.paste`, keeping the normal input and password-mode paths; detached windows grant only clipboard text read/write.

### Transfers

- All file data moves in 64 KiB chunks.
- Single-file partials are `<dest>.mobaxtauri-part` with a `.json` sidecar recording source path, size, and modified time. Resume requires an exact match and a partial not larger than the source.
- Folder transfers keep a snapshot file and JSON-lines journal; relative paths are validated to be non-empty, relative, slash-separated, without NUL, and without `.` or `..` segments. Resume requires an exact snapshot match; journal entries are re-verified against destination size before skipping.
- A cancelled transfer deletes partial files and resume artifacts; a failed transfer keeps them for retry.
- Conflict resolution happens before writing: `overwrite`, `rename` (suffix ` (N)` before the extension, scanning 2–999), or `skip`; missing policy returns `SFTP TARGET EXISTS: <path>`.

### Files search, checksums, and removal

- Search is read-only, breadth-first, case-insensitive filename substring matching; it skips symlinks, skips unreadable subdirectories with a count, and stops at 500 results or 2,000 visited directories with `truncated` set.
- Searches are registered by client-generated ID; `file_search_cancel` signals a watch channel so pending remote listing awaits wake and return partial results with `cancelled: true`; a drop guard removes the registration.
- Checksums stream SHA-256 in 64 KiB chunks for local files and SFTP handles; remote checksums never download a temporary copy. Digest normalization accepts optional `sha256:` prefixes, case, whitespace, and hyphen separators.
- Remote delete classifies paths with `symlink_metadata` (`lstat`); directories recurse, symlinks are removed as links, and batch delete continues after per-path failures.

### Vault and key derivation

- An existing Stronghold vault is never overwritten when it cannot be opened; a failed key returns an explicit error.
- If `vault-key.json` exists, master-password mode wins over the keychain and missing passwords return the sentinel `VAULT MASTER PASSWORD REQUIRED`.
- Locking drops the Stronghold handle and zeroizes the cached 32-byte key; `zeroize` is used for the key buffer.

### Local files and shells

- Local removal checks `symlink_metadata` so symlinks are removed rather than followed; recursive directory removal is explicit.
- Local shell teardown drops the PTY master on a detached thread because `ClosePseudoConsole` can block on older Windows 11 builds.
- Shell profiles are detected on the blocking thread pool; each shell emits `terminal-data-<id>` and `local-shell-exit-<id>` with a generation guard so a stale waiter cannot remove a newer shell.

### Persistence and background stores

- App data and command history write via a temp file and rename, guarded by a mutex.
- The startup beacon and vault key file use temp-file workflows; known hosts, SSH key metadata, and folder resume files are direct writes under their owning locks.
- `load_app_data` migrates old schemas and validates the result is version 6; corrupt command history or known-hosts stores fall back to safe defaults (history disabled, hosts empty) with warnings.

See the domain pages for detailed flows: [SSH lifecycle](ssh-lifecycle.md), [SFTP and transfers](sftp-transfers.md), [Persistence and vault](persistence-vault.md), and [Startup, logging, and diagnostics](diagnostics-startup.md).
