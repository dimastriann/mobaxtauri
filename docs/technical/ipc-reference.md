# IPC reference

Tauri commands are registered in the `tauri::generate_handler!` list in `src-tauri/src/lib.rs` (104 commands for v0.24.0). Payload fields use camelCase on the wire. Commands return `Result<T, String>` unless noted; error strings are user-presentation messages, and the frontend only branches on a few documented sentinels.

## SSH session

| Command | Purpose |
| :--- | :--- |
| `ssh_connect` | Connect a session with timeout, saved vault credential, ProxyJump, startup command, optional session log; store session, SFTP, diagnostics; emit state events; returns `Connected to session {id}` |
| `ssh_send_data` | Write input bytes to the shell channel with a 5 s timeout; marks session activity |
| `ssh_disconnect` | Cancel prompts/transfers/forwards, remove session/SFTP cache, emit `disconnected` with reason `requested` |
| `ssh_set_idle_timeout` | Set idle-close seconds (`0` disables) |
| `ssh_is_connected` | Return whether the backend holds a live handle for the session |
| `ssh_detach_window` | Create or focus the pop-out window `detached-<sanitized id>` at `index.html?detached=<id>` |
| `ssh_resize` | Send PTY window change (`cols`, `rows`) with a 3 s timeout |
| `ssh_detect_os` | Probe remote `/etc/os-release` ID or `uname -s`; returns a lowercase OS hint or `unknown` |
| `terminal_open_http_url` | Validate an absolute HTTP(S) URL with a host and no embedded credentials, then open it in the default browser without logging the raw URL |

## Command snippets

| Command | Payload and result |
| --- | --- |
| `snippet_parameters` | Accepts `template` and returns distinct placeholder names in first-use order. |
| `snippet_preview` | Accepts `template` and a `values` object mapping names to strings. Returns the expanded command without sending it. |

Both commands return `invalidTemplate` for malformed templates or templates without placeholders. Preview returns `invalidValue` for missing, blank or control-character values. The optional `parameterized` snippet field enables this workflow when true.

## Authentication, host keys, and credentials

| Command | Purpose |
| :--- | :--- |
| `ssh_trust_host_key` | Upsert the trusted key for `host:port` in `known_hosts.json` |
| `known_hosts_list` | List trusted hosts sorted by host, port, key type |
| `known_hosts_export` | Write trusted hosts JSON to a path; returns count |
| `known_hosts_import` | Merge valid new entries from a JSON backup; returns added count |
| `known_hosts_remove` | Remove all keys for `host:port`; returns whether anything was removed |
| `ssh_auth_respond` | Deliver keyboard-interactive answers (count validated) |
| `ssh_auth_cancel` | Cancel a pending keyboard-interactive prompt |
| `credential_unlock` | Unlock the Stronghold vault using the keychain key or optional master password |
| `credential_lock` | Close the vault and zeroize the cached key |
| `credential_save` | Store or replace a secret for a credential session ID |
| `credential_delete` | Delete a stored secret |

## SFTP

| Command | Purpose |
| :--- | :--- |
| `sftp_list_dir` | List a remote directory (30 s timeout) with name, kind, size, modified, ownership, permissions, and mode |
| `sftp_set_permissions` | Apply access bits (`mode` 0000–7777) while preserving file-type bits |
| `sftp_remove_many` | Remove multiple remote paths, classifying file/directory from live metadata and collecting failures |
| `sftp_download_file` | Resumable chunked download via `.mobaxtauri-part` + sidecar with progress events |
| `sftp_upload_file` | Resumable chunked upload with optional conflict policy (`overwrite`, `rename`, `skip`) |
| `sftp_cancel_transfer` | Mark an active transfer cancelled |
| `sftp_pause_transfer` | Mark a transfer paused; returns whether it exists |
| `sftp_resume_transfer` | Clear pause and wake the transfer; returns whether it exists |
| `sftp_set_bandwidth_limit` | Set global cap in KB/s (max 102400, `0` unlimited) |
| `sftp_set_transfer_concurrency` | Set concurrent transfer limit (1–4) and wake queued waiters |
| `sftp_copy_file` | Remote-to-remote copy via partial file with conflict policy |
| `sftp_open_file` | Download to the OS temp folder (max 256 MiB) and open with the default application |
| `sftp_rename` | Rename or move a remote path |
| `sftp_read_file_content` | Read UTF-8 text up to 5 MiB; returns `{ content, mtime }` |
| `sftp_write_file_content` | Write UTF-8 text after an optional `expectedMtime` check; returns `SFTP FILE CHANGED` on mismatch |
| `sftp_create_file` | Create an empty file after conflict policy resolution |
| `sftp_create_dir` | Create a remote directory |
| `sftp_remove` | Remove a file, or recursively remove a directory tree when `is_dir` is true |
| `sftp_download_folder` | Recursive resumable folder download with snapshot/journal and conflict policy |
| `sftp_upload_folder` | Recursive resumable folder upload with snapshot/journal and conflict policy |
| `sftp_sync_plan` | Build a one-way sync plan for `push`/`pull` and conflict policy |
| `sftp_sync_apply` | Revalidate a submitted plan against fresh trees, then apply creates/updates/deletes |
| `sftp_path_variants` | Return `{ fullPath, relativeToHome, name }` using the cached remote home |
| `sftp_local_entries` | Classify dropped local paths into `{ path, name, isDir }` entries for upload |

## Local shell and local files

| Command | Purpose |
| :--- | :--- |
| `local_shell_open` | Open a PTY shell for a session with size, profile, or explicit shell/args/cwd; emits output/exit events |
| `local_shell_write` | Write input bytes to the local PTY |
| `local_shell_resize` | Resize the local PTY |
| `local_shell_close` | Tear down the local shell and kill the child |
| `local_shell_options` | Detect available local shell profiles (not a `Result`; returns `Vec<LocalShellOption>`) |
| `local_list_dir` | List a local directory; `None`/empty path uses the user home directory |
| `local_create_dir` | Create a single local directory |
| `local_rename` | Rename a local path, refusing an existing destination |
| `local_remove` | Remove a file or directory (optionally recursive); symlinks are removed, not followed |
| `local_remove_many` | Batch local removal continuing past failures |
| `write_text_file` | Write UTF-8 text to a local path |
| `read_text_file` | Read UTF-8 text from a local path |

## Port forwarding

| Command | Purpose |
| :--- | :--- |
| `ssh_forward_add_local` | Bind a local TCP listener forwarding to a fixed target through `direct-tcpip` |
| `ssh_forward_add_dynamic` | Start a local SOCKS5 proxy forwarding CONNECT requests through SSH |
| `ssh_forward_add_remote` | Request a server-side remote listen forwarding to a local target |
| `ssh_forward_list` | List active forwards sorted by ID |
| `ssh_forward_remove` | Stop a forward by ID, releasing its listener or remote listen |

## Health, diagnostics, and startup

| Command | Purpose |
| :--- | :--- |
| `set_health_interval` | Set health monitoring interval (allowed: 0, 2, 5, 15, 60 seconds; 0 maps to a long stop interval) |
| `set_health_visibility` | Mark the health bar visible/hidden; hidden clamps polling to at least 15 s |
| `ssh_health_check` | Run a one-shot remote health snapshot |
| `ssh_diagnostics` | Return stored connection diagnostics for a session |
| `diagnostics_export_report` | Write a redacted diagnostics report to the log directory; returns its path |
| `startup_report` | Return the previous unfinished launch report, if any |
| `startup_phase` | Record a startup phase; `"ready"` deletes the beacon |
| `startup_safe_mode` | Return whether safe mode is active for this launch |

## Persistence and backup

| Command | Purpose |
| :--- | :--- |
| `load_app_data` | Load, migrate, and validate `mobaxtauri-data.json`; returns `Option<AppDataDocument>` |
| `save_app_data` | Force schema version 6, strip transient session fields, write atomically |
| `export_app_data_backup` | Write a selective backup for one session or folder; returns exported session count |

## SSH keys

| Command | Purpose |
| :--- | :--- |
| `ssh_key_list` | List stored key metadata sorted by name |
| `ssh_key_generate` | Generate an Ed25519 or RSA key pair, optionally with passphrase; store under `keys/` |
| `ssh_key_register` | Register an existing external private key (metadata only) |
| `ssh_key_remove` | Remove metadata and, for managed keys, the private key file |
| `ssh_key_export` | Copy the stored private key file to a destination |
| `ssh_key_deploy` | Append a public key to the active session's remote `~/.ssh/authorized_keys` |
| `ssh_agent_list_keys` | Query the local SSH agent identities (`{ fingerprint, algorithm, comment }`) |

## Command history

| Command | Purpose |
| :--- | :--- |
| `command_history_status` | Return `{ enabled, skipSensitive, count, pinnedCount }` |
| `command_history_set_enabled` | Enable/disable recording and persist |
| `command_history_set_skip_sensitive` | Toggle sensitive-command skipping and persist |
| `command_history_record` | Normalize and append an entry when enabled and not filtered; returns the entry or `None` |
| `command_history_search` | Search/filter by text terms, session ID, pinned-only, and limit |
| `command_history_set_pinned` | Pin or unpin an entry |
| `command_history_delete` | Delete one entry |
| `command_history_clear_all` | Delete all entries; returns removed count |

## Session logs

| Command | Purpose |
| :--- | :--- |
| `session_logs_list` | List `.log` files newest first |
| `session_logs_clear` | Delete all session log files; returns count |
| `session_logs_open_folder` | Create and open the session-logs directory with the OS opener |

## Terminal themes and recording

| Command | Purpose |
| :--- | :--- |
| `terminal_themes` | Return the built-in `TerminalTheme` list (not a `Result`) |
| `export_terminal_recording` | Render lines (last 1000, 160 columns max) to an SVG file |

## App and runtime

| Command | Purpose |
| :--- | :--- |
| `quit_app` | Exit the process with code 0 |
| `runtime_info` | Return `{ webviewVersion, appVersion }` |
| `webview_clear_data` | Clear browsing data and local storage for the main webview |
| `open_logs_folder` | Create and open the application log directory |

## Wire payload highlights

- `SshConnectRequest` (`session_types.rs`, camelCase): `sessionId`, `host`, `port`, `user`, `password?`, `privateKeyPath?`, `keyPassphrase?`, `useSavedCredential` (default `false`), `credentialSessionId?`, `useAgent` (default `false`), `allowKeyboardInteractive` (default `true`), `jumpSessionId?`, `startupCommand?`, `logOutput` (default `false`), `connectionTimeoutSecs` (default 15, valid 5–120).
- `ConnectionDiagnostics` (camelCase): `sessionId`, `host`, `port`, `user`, `connectedAt`, `timings: { tcpMs, authMs, shellMs, sftpMs, totalMs }`, `authAttempted: string[]`, `authUsed?`, `serverBanner`, `hostKeyType?`, `hostKeyFingerprint?`, `jumpSessionId?`, `sftpHome?`.
- `PortForward`: `{ id, sessionId, kind: "local" | "dynamic" | "remote", bindHost, bindPort, targetHost, targetPort }`.
- `AppDataDocument`: `{ schemaVersion, sessions, folders, snippets, workspaces, connectionHistory, lastWorkspace? }` where element rows are JSON values owned by the frontend.
- `TransferEvent` (`sftp-transfer`): `{ transferId, sessionId, kind, label, status: "queued" | "running" | "completed" | "cancelled" | "failed", transferred, total, resumed, percent, bytesPerSec, etaSeconds, message }`.
- `SyncPlan`: `{ direction, localRoot, remoteRoot, conflictPolicy, deleteTargetOnly, entries, createCount, updateCount, deleteCount }`; `SyncApplyResult`: `{ appliedCreate, appliedUpdate, appliedDelete, failures }`.
- `HealthSnapshot` is the one snake_case wire type: `{ timestamp, cpu, ram, ram_used, ram_total, swap, swap_used, swap_total, disk }`.
- `SshKeyMetadata`: `{ id, name, path, keyType, fingerprint, publicKey, comment, encrypted, managed, createdAt }`.
- `CommandHistoryEntry`: `{ id, command, sessionId, sessionName, sessionKind, cwd?, exitCode?, pinned, timestamp }`.
- `StartupReport` (snake_case): `{ phase, since_ms, app_version, pid, failures }`.

## Changing a command

1. Implement the `#[tauri::command]` async function in `lib.rs`, delegating to the owning module; keep state behind `State<'_, T>`.
2. Register it in `generate_handler!`; an unregistered command fails at runtime with an "unrecognized command" error.
3. Mirror payload fields in `src/types/` with matching camelCase names and update component/store call sites.
4. Document the command and any new event in this guide.
5. Run both backend and frontend validation gates (`cargo test`, Clippy, rustfmt; `tsc`, ESLint, Prettier, Vitest).
