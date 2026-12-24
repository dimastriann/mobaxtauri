# Events

MobaXTauri uses Tauri events for backend-to-frontend streaming and notifications, plus a few frontend-emitted Tauri events for cross-window coordination. Browser DOM events are used for local UI preferences. All Rust emissions use global `emit`; per-session streams include the session ID in the event name.

## Rust-emitted events

| Event name | Payload | Emitted by | Consumed by |
| :--- | :--- | :--- | :--- |
| `ssh-session-state` | `{ sessionId, status: "connecting" \| "connected" \| "disconnected" \| "failed", message?, reason?: "requested" \| "remote_eof" \| "remote_closed" \| "idle_timeout" }` | `ssh_connect`, `ssh_disconnect`, SSH channel EOF/close handlers, health monitor idle close | `Terminal.tsx` (status, auto-reconnect, banners), `SftpSidebar.tsx` (reset SFTP state) |
| `ssh-health` | `{ sessionId, health: HealthSnapshot \| null }` | Connect (clear), periodic health monitor | `App.tsx` → session store; `HealthBar.tsx` |
| `ssh-host-key` | `{ sessionId, host, port, keyType, fingerprint, mismatch }` | `ClientHandler::check_server_key` on unknown or mismatched key | `Terminal.tsx` → `HostKeyModal` |
| `ssh-auth-prompt` | `{ sessionId, name, instructions, prompts: [{ prompt, echo }] }` | `AuthPromptService::request` | `Terminal.tsx` → `SshAuthPromptModal` |
| `terminal-data-<sessionId>` | `string` (decoded UTF-8 output chunk, may contain ANSI escapes) | `spawn_terminal_output` in `ssh.rs`; `local_shell.rs` output task | `Terminal.tsx` output queue for SSH and local terminals |
| `local-shell-exit-<sessionId>` | `number` (exit code; `u32::MAX` on wait error) | `local_shell.rs` waiter thread | `Terminal.tsx` (marks disconnected, prints exit message) |
| `sftp-transfer` | `TransferEvent` (see below) | `TransferManager::emit_transfer`, called from transfer flows and sync apply | `useSftpTransferEvents.ts` → SFTP store and toasts |
| `app-close-requested` | none (`()`) | `on_window_event` `CloseRequested` when live SSH sessions exist | `App.tsx` close confirmation → `quit_app` |

### Transfer event payload

```json
{
  "transferId": "upload-1712345678901",
  "sessionId": "cfg-1",
  "kind": "upload",
  "label": "report.pdf",
  "status": "running",
  "transferred": 1048576,
  "total": 4194304,
  "resumed": false,
  "percent": 25.0,
  "bytesPerSec": 512000.0,
  "etaSeconds": 6,
  "message": null
}
```

- `kind`: `upload`, `download`, `copy`, `folder_upload`, `folder_download`.
- `status`: `queued`, `running`, `completed`, `cancelled`, `failed`.
- The backend does not emit a `paused` status. Pause/resume are flags; the frontend optimistically marks the row `paused` after `sftp_pause_transfer` succeeds.

## Frontend-emitted Tauri events

| Event name | Emitter | Listener | Payload |
| :--- | :--- | :--- | :--- |
| `snippet-execute-<sessionId>` | `App.tsx` when running a snippet | `Terminal.tsx` | `string` command (newline appended by the emitter if missing) |
| `detached-geometry` | `DetachedTerminalView.tsx` before closing | `App.tsx` | `{ configId, width, height, x?, y? }` |
| `detached-dock` | `DetachedTerminalView.tsx` on Dock back | `App.tsx` | `string` session ID |

## Browser DOM events and drag-drop

| Event | Source | Listener | Purpose |
| :--- | :--- | :--- | :--- |
| `vault-auto-lock-changed` | `utils/idleLock.ts` | `hooks/useIdleLock.ts` | Refresh idle-lock timer after timeout setting changes |
| `keyboard-shortcuts-changed` | `utils/keyboardShortcuts.ts` | `App.tsx` | Rebind global shortcut handlers |
| Tauri webview drag-drop event | `getCurrentWebview().onDragDropEvent` | `SftpSidebar.tsx` | OS file drop onto the SFTP panel uploads paths |

## Event naming and typing rules

- Rust event name constants live in `session_types.rs` (`SSH_SESSION_STATE_EVENT`, `SSH_HEALTH_EVENT`, `SSH_HOST_KEY_EVENT`), `auth_prompts.rs` (`SSH_AUTH_PROMPT_EVENT`), and `transfers.rs` (`SFTP_TRANSFER_EVENT`).
- Frontend type mirrors live in `src/types/ssh.ts`, `src/types/sftp.ts`, `src/types/diagnostics.ts`, and `src/types/startup.ts`.
- Per-session stream events always suffix the session ID (`terminal-data-<id>`, `local-shell-exit-<id>`), and the frontend filters incoming events by the active session ID.
- Most event structs serialize as camelCase; `HealthSnapshot` and `StartupReport` use snake_case fields. Check the serde attributes in the Rust type before consuming a payload.
- Adding a new event: define a constant and serde struct near its emitter, mirror the shape in `src/types/`, add the listener cleanup on unmount, and document it in this table.
