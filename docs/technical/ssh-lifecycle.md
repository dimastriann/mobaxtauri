# SSH lifecycle

An SSH session is owned by the Rust backend from the moment `ssh_connect` is invoked until `ssh_disconnect` or a remote close removes it. The frontend terminal drives connect/reconnect decisions and renders state events; the backend performs the protocol work.

## 1. Request validation and credential resolution

`ssh_connect` in `lib.rs` receives `SshConnectRequest` and:

1. Validates `connectionTimeoutSecs` (5–120 seconds, default 15) through `SshConnectRequest::connection_timeout`.
2. Emits `ssh-session-state` with status `connecting`.
3. Resolves a password from the vault when the request omits `password` and sets `useSavedCredential`, using `credentialSessionId` (the profile's `configId` or ID). `VAULT MASTER PASSWORD REQUIRED` is treated as "no saved credential" so the user can type one; a missing stored entry emits `failed` with `Saved credential is unavailable`.
4. When `jumpSessionId` is set, looks up a live connected session handle (error: `Jump host session is not connected. Connect it before connecting through it.`) and opens a `direct-tcpip` channel to the target host and port.
5. Clears and reads registered remote-forward targets for the session (re-registering remote forwards on reconnect).
6. If `logOutput` is set, opens a session log writer; failures are logged and never block the connection.
7. Runs `SshSession::connect_with_report` inside `tokio::time::timeout`; timeout and failure emit `failed` and return an error string.

## 2. Transport and host-key verification

`SshSession::connect_with_report` (`ssh.rs`) configures russh with keepalive every 15 seconds and a maximum of 3 unanswered keepalives, then connects directly or over the ProxyJump stream.

`ClientHandler` implements the russh handler callbacks:

- `check_server_key`: refuses certificate host keys, computes the SHA-256 fingerprint and algorithm, stores them for diagnostics, and resolves the key against `KnownHostsService`.
  - Matching key for `host:port` → accept.
  - Unknown or mismatched key → emit `ssh-host-key` with `{ sessionId, host, port, keyType, fingerprint, mismatch }` and reject the handshake.
  - Store error → fail closed (reject).
- The frontend shows `HostKeyModal`. **Trust and connect** or **Replace key and connect** calls `ssh_trust_host_key` (upsert for `host:port`) and retries the connection. The backend does not hold the handshake open waiting for confirmation.
- `auth_banner`, `data`, `extended_data`, `channel_eof`, and `channel_close` forward banner/server data and emit disconnect events.

## 3. Authentication

Authentication order in `ssh.rs`:

1. **Agent** (`useAgent`): connects to the Windows OpenSSH named pipe or Pageant, or `SSH_AUTH_SOCK` on Unix; lists identities and tries `authenticate_publickey_with` for each. Signing stays in the agent; errors are logged and the next method is tried.
2. **Public key** (`privateKeyPath`): reads the file, parses the OpenSSH key, and decrypts it with `keyPassphrase` when encrypted. An encrypted key without a passphrase returns `KEY PASSPHRASE REQUIRED`; wrong passphrases and malformed keys fail explicitly rather than falling through.
3. **Password**: `authenticate_password` with the typed or vault-resolved password.
4. **Keyboard-interactive** (`allowKeyboardInteractive`, default `true`): starts keyboard-interactive authentication, up to 10 rounds. Each server prompt round emits `ssh-auth-prompt` and waits up to 120 seconds for `ssh_auth_respond` (answer count validated) or `ssh_auth_cancel`. Empty prompt lists are answered automatically.

`describe_auth_failure` produces a message naming the attempted methods and preserving recognizable substrings such as `Password authentication was rejected` so the frontend can re-prompt for a password.

## 4. Shell, startup command, and SFTP channel

After authentication:

1. Open a session channel, request a PTY (`xterm-256color`, 80×24), and request a shell.
2. If `startupCommand` is non-empty after trimming, write it followed by a newline to the shell.
3. Open a second session channel, request the `sftp` subsystem, and construct `SftpSession::new(stream)`.
4. Build `ConnectReport` with timings (`tcpMs`, `authMs`, `shellMs`, `sftpMs`, `totalMs`) and metadata (`authAttempted`, `authUsed`, `serverBanner`, host-key details).

## 5. Registration and runtime tasks

`ssh_connect` registers the session in `SessionManager`:

- Emits `ssh-health` with `None` to clear stale health data.
- `SessionManager::insert` splits the shell channel into read/write halves, spawns a **drain task** that consumes the read half (preventing the russh connection loop from stalling on a full queue), spawns a **health monitor task**, and stores the handle, shell channel ID, write half, a per-session write lock, a `last_activity` atomic timestamp, and task handles.
- Canonicalizes the SFTP root (`"."`) into `sftp_homes` for relative-path helpers; errors are ignored.
- Records `ConnectionDiagnostics` (see below).
- Emits `ssh-session-state` `connected` and returns `Connected to session {id}`.

## 6. Output pipeline

Shell output flows from handler callbacks into an unbounded channel consumed by `spawn_terminal_output`:

- Batches up to `256 KiB` per emission; when at least `64 KiB` is queued, waits `4 ms` to coalesce more.
- Splits trailing incomplete UTF-8 sequences and carries them to the next chunk.
- Writes decoded text to the optional `SessionLogWriter`.
- Emits `terminal-data-<sessionId>` and marks session activity.

The frontend then queues output into a bounded buffer and writes at most 256 KiB per animation frame to Xterm.js.

## 7. Input, resize, and activity

- `ssh_send_data` marks activity and acquires the per-session write lock before writing input (5 s timeout), so concurrent sends are serialized.
- `ssh_resize` sends a PTY window change (`cols`, `rows`) with a 3 s timeout.
- Both keystrokes and output update `last_activity` for idle close.

## 8. Health monitoring and idle close

Each session has a health task that sleeps `effective_interval` seconds:

- The configured interval comes from `set_health_interval` (allowed 0, 2, 5, 15, 60; 0 stores 86,400). When the health bar is hidden, the effective interval is at least 15 seconds.
- Each tick calls `collect_health`: one remote exec channel runs `/proc/stat` sampling (two reads with `sleep 1`), `free -m`, and `df -h /` with 5 s timeouts. Values are parsed into `HealthSnapshot` (CPU/RAM/swap/disk percentages) and emitted as `ssh-health`.
- If an idle timeout is configured and `now - last_activity >= timeout`, the monitor disconnects by application, emits `ssh-session-state` `disconnected` with reason `idle_timeout`, and exits. The frontend shows an inactivity notice and does not auto-reconnect.

## 9. Remote close and disconnect cleanup

- `channel_eof` emits `disconnected` with reason `remote_eof`; `channel_close` emits `remote_closed`.
- `ssh_disconnect` cancels pending auth prompts, removes the session from `SessionManager` (aborting monitor and drain tasks), cancels all session transfers, removes session forwards and remote-forward targets, drops the SFTP session and home cache, and emits `disconnected` with reason `requested`.
- Removing a session replaces any prior session with the same ID (cancelling its tasks).

## 10. Frontend reconnect policy

`Terminal.tsx` reacts to `ssh-session-state`:

- `reason: "requested"` stops without a banner.
- `reason: "idle_timeout"` prints the inactivity message and never auto-reconnects.
- Other disconnects schedule reconnect when `auto-reconnect` is enabled, the session is SSH, `canConnectDirectly` is true (agent, key, in-memory password, or saved credential), the view is online, and safe mode is off.
- Backoff delay is `min(2^(attempt-1), maxDelaySecs)` seconds; default max is 30 s (allowed 1–300). The banner shows the countdown and any key cancels it.
- Offline (`window` `offline`) disconnects SSH sessions and suppresses auto-reconnect; online triggers one immediate reconnect attempt.
- Workspace-restored tabs are marked manual-connect and never auto-connect; a disconnected terminal accepts `r`/`R` to reconnect or `q`/`Q` to close.

## 11. Connection diagnostics

For each successful connection, `lib.rs` stores `ConnectionDiagnostics` in `DiagnosticsService` keyed by session ID:

- Target (`user@host:port`), connected Unix timestamp, ProxyJump session ID
- Timings for TCP, authentication, shell, SFTP, and total
- `authAttempted` list, `authUsed`, server banner, host-key type and fingerprint, SFTP home

No secrets are included. The frontend retrieves it with `ssh_diagnostics` and can copy or save a plain-text report.

## 12. Session logging

`session_log.rs` writes opt-in plain-text logs to `<app_data>/logs/session-logs/<unix_nanos>-<sanitized session id>.log`:

- `SessionLogWriter` strips ANSI CSI/OSC sequences and control bytes while preserving line semantics (`\r\n` newline vs `\r` line restart, backspace).
- Lines are capped at 8 KiB; the writer flushes on close.
- Retention prunes to the newest 30 `.log` files and at most 50 MiB total when a new log starts.
- `session_logs_list`, `session_logs_clear`, and `session_logs_open_folder` back the Settings controls.
