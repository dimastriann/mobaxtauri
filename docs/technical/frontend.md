# Frontend

The frontend is a React 19 + TypeScript single-page app built with Vite. It renders all views inside a Tauri webview, owns terminal emulation with Xterm.js, and communicates with Rust exclusively through Tauri `invoke` commands and event listeners.

## Entry points and shell

- `src/main.tsx` applies initialization before the first render (`initAppTheme()`, appearance preferences) and chooses between the main app and a detached terminal view based on the `?detached=<sessionId>` query parameter.
- `src/App.tsx` renders the navigation rail, title bar, and the Dashboard, Terminals, and Files views. All three views stay mounted; inactive ones are hidden with CSS so terminals and state survive view switches.
- Modals (new/edit session, host-key trust, auth prompt, command palette, command history, workspace drawer, Files search and checksum, sync preview, diagnostics) are orchestrated from `App.tsx` and their owning components.
- `src/theme.ts` defines the Chakra UI system with semantic tokens resolving to CSS variables written by the app-skin layer.

## Zustand stores

| Store | State and responsibilities |
| :--- | :--- |
| `useSessionStore` | Saved sessions, folders, snippets, workspaces, last workspace snapshot, connection history (max 200), open tabs, active session, pane state; CRUD, tab lifecycle, workspace save/restore, debounced persistence (300 ms) with flush on visibility change |
| `useSftpStore` | Remote directory listing, current path, transfer queue rows, conflict prompt state, persisted failed transfers, retry/pause/resume/cancel operations, explicit-path create/rename/remove actions |
| `useLocalFilesStore` | Local pane path, parent, entries, and local filesystem operations |
| `useSyncStore` | Sync preview plan, applying state, error, and last result |
| `useForwardStore` | Tunnel list and add/remove operations per active session |
| `useCredentialStore` | Vault lock state, single-flight unlock with 120 s timeout, save/delete credential helpers |
| `useCommandHistoryStore` | History enabled/skip-sensitive flags, counts, search, pin, delete, clear |
| `useTerminalAppearanceStore` | Built-in terminal theme catalogue, selected theme, font preferences |
| `useAppearancePrefsStore` | Density, reduced motion, status bar visibility, terminal skin sync |
| `useAppThemeStore` | Selected app skin (`aurora`, `graphite-amber`, `nord-frost`) |
| `useLocaleStore` | Locale (`en` or `id`) and `useTranslation()` |

## Hooks

| Hook | Responsibility |
| :--- | :--- |
| `useExportImport` | Full/selective backup export, JSON import with merge/replace, OpenSSH config import, MobaXterm bookmark import |
| `useIdleLock` | Tracks keyboard/mouse/visibility activity and locks the vault after the configured idle timeout |
| `useSftpTransferEvents` | Single `sftp-transfer` listener that updates the queue store and deduplicates completion/failure toasts; re-applies concurrency and bandwidth settings on mount |

## Session, tab, and instance identity

Every open tab has a session ID used as the key for all backend services (SSH session map, SFTP cache, transfers, forwards, diagnostics) and in per-session events.

| Kind | ID convention |
| :--- | :--- |
| First connection from a saved profile | Profile ID |
| Additional instance of a saved profile | `<configId>::instance-<epochMs>-<random>` with `configId` set to the profile ID |
| Quick Connect | `quick-<timestamp>` (ephemeral) |
| Built-in local tab | `local` |
| Additional local profile tab | `local-<timestamp>-<random>` (ephemeral) |

- Vault credentials are keyed by `configId ?? id`, so instances of one profile share a saved password.
- Closing a tab disconnects the backend session; saved profiles remain in the sidebar.
- Restored workspace tabs and tabs opened after **Reopen last workspace on launch** are marked manual-connect and stay disconnected until the user reconnects.
- Detached windows construct an ephemeral session object from the profile ID, attach to the live backend session via `ssh_is_connected` and `attachOnly`, and call `ssh_detach_window` to create or focus the window.

## Terminal pipeline

`src/components/Terminal.tsx` is the largest component and owns the Xterm.js lifecycle:

- **Rendering**: Xterm.js 6 with fit, search, unicode11, web-links, and WebGL addons. WebGL context loss or failure falls back to the DOM renderer; safe mode always uses the DOM renderer.
- **Output**: `terminal-data-<sessionId>` events feed `utils/terminalOutput.ts`, which bounds the queue (4 MiB), marks drops, and writes at most 256 KiB per animation frame. UTF-8 boundary handling happens in Rust before emission.
- **Input**: xterm data goes directly to `ssh_send_data` or `local_shell_write` (the deliberate keystroke-to-IPC path). Password and passphrase prompt modes buffer masked input in refs and never send it to the terminal or broadcast.
- **Resize**: fit changes call `ssh_resize` or `local_shell_resize`; a ResizeObserver refits when split panes change size.
- **Search, links, and selection**: `Ctrl/Cmd+F` drives decorated xterm search with current/total and no-results feedback; Enter/Shift+Enter navigate matches. Hover/click handlers route printed HTTP(S) and OSC 8 links through `terminal_open_http_url`; the right-click `TerminalContextMenu` offers link, selection, clipboard, and select-all actions. The recording pill captures xterm buffer lines and calls `export_terminal_recording` to write an SVG.
- **Auto-reconnect**: `utils/reconnectPolicy.ts` computes `min(2^(attempt-1), maxDelaySecs)` seconds (default max 30 s) and `utils/connectEligibility.ts` decides whether a prompt-free reconnect is possible. The scheduler handles offline/online events, idle timeout exclusions, and safe-mode suppression.
- **Broadcast input**: `utils/broadcastInput.ts` fans input from the focused pane to visible connected SSH panes only.
- **Snippets**: the app emits `snippet-execute-<sessionId>`, which the terminal listener writes to the shell or SSH channel.
- **Command capture**: `utils/commandCapture.ts` parses shell-integration OSC markers (133/633/7) and falls back to reading xterm buffer rows at Enter when no integration is present, skipping password prompts, alternate-screen apps, Ctrl+C/L, and reverse-search prompts.

## Tauri event listeners

| Event | Consumer | Reaction |
| :--- | :--- | :--- |
| `ssh-session-state` | `Terminal.tsx`, `SftpSidebar.tsx` | Update status; handle disconnect reasons and auto-reconnect; reset SFTP state on disconnect |
| `ssh-health` | `App.tsx` → session store | Update or clear session health snapshots |
| `ssh-host-key` | `Terminal.tsx` | Show the host-key trust or mismatch modal |
| `ssh-auth-prompt` | `Terminal.tsx` | Show the keyboard-interactive/MFA prompt modal |
| `terminal-data-<sessionId>` | `Terminal.tsx` | Feed output queue for SSH and local terminals |
| `local-shell-exit-<sessionId>` | `Terminal.tsx` | Mark local shell disconnected and print exit status |
| `sftp-transfer` | `useSftpTransferEvents` | Update transfer rows and show completion/failure toasts |
| `app-close-requested` | `App.tsx` | Show the close confirmation when SSH sessions are live |
| `detached-geometry` | `App.tsx` | Persist detached window size/position per profile |
| `detached-dock` | `App.tsx` | Mark pending attach and reopen the tab in the main window |

Frontend-emitted Tauri events: `snippet-execute-<sessionId>`, `detached-geometry`, and `detached-dock`. See [Events](events.md) for payload shapes.

## Theming, appearance, and localization

- **App skins**: `utils/appThemes.ts` defines dark and light palettes for Aurora, Graphite & Amber, and Nord Frost; `applyAppTheme` writes CSS variables on `<html>` and sets `data-app-theme`. Chakra semantic tokens resolve through these variables.
- **Appearance mode**: `components/ui/color-mode.tsx` stores `appearance-mode` (and legacy `mobaxtauri-theme`) and toggles `html.dark`/`html.light` with system-preference support via `next-themes`.
- **Appearance prefs**: density, reduced motion, status bar visibility, and terminal skin sync are stored in local storage and reflected as `data-density` / `data-reduce-motion` attributes.
- **Terminal themes**: built-in schemes are owned by Rust (`terminal_themes` command, `terminal_theme.rs`); `utils/terminalAppearance.ts` maps them to xterm `ITheme` objects and resolves "match app appearance" to the light/dark default scheme. Font size (8–32, default 14), line height (1–2), weight, family, and scrollback (1,000–200,000, default 10,000) are persisted preferences.
- **Localization**: `src/i18n/en.ts` is the source dictionary of flat dotted keys; `id.ts` must define the same key set, enforced by `i18n.test.ts`. `translate` interpolates `{name}` placeholders, falls back to English, then to the key. Locale comes from `app-locale`, then `navigator.language`, then `en`.

## Local storage keys

Interface preferences live in the webview's local storage rather than the backend app data document.

| Keys | Contents |
| :--- | :--- |
| `app-theme`, `appearance-mode`, `mobaxtauri-theme` | Skin and color mode |
| `app-locale` | Interface language |
| `app-density`, `app-reduce-motion`, `show-status-bar`, `sync-terminal-skin` | Appearance preferences |
| `terminal-theme-id`, `terminal-font-size`, `terminal-font-family`, `terminal-line-height`, `terminal-font-weight`, `terminal-scrollback` | Terminal appearance |
| `ssh-timeout`, `ssh-default-port`, `health-interval`, `ssh-idle-timeout` | SSH defaults and monitor cadence |
| `ssh-auto-reconnect`, `ssh-auto-reconnect-max` | Reconnect policy |
| `sftp-transfer-concurrency`, `sftp-bandwidth-limit-kbps` | Transfer queue limits |
| `mobaxtauri-sftp-failed-transfers` | Persisted failed-transfer retry rows |
| `files-sort-local`, `files-sort-remote` | File pane sort preferences |
| `sidebar-width`, `keyboard-shortcuts`, `local-shell-profile` | Layout, shortcuts, default local shell |
| `vault-auto-lock-minutes` | Idle vault lock timeout |
| `restore-workspace` | Restore last workspace on launch |
| `quick-connect-history` | Recent Quick Connect input (max 8) |
| `detached-geometry:<configId>` | Pop-out window size and position |
| `mobaxtauri-recording-pill-pos` | Recording pill position |

**Settings → About → Clear webview data** clears all of these preferences and caches; backend data (sessions, vault, keys, logs, command history) is unaffected.

## Deliberate frontend-owned logic

Per `AGENTS.md`, the following stay in TypeScript because they require webview context:

- Xterm.js buffer capture, output queuing, and keystroke-to-IPC handling
- Masked password/passphrase prompt state
- Command capture heuristics and shell-integration marker parsing
- Auto-reconnect scheduling, offline detection, and broadcast fan-out
- Failed-transfer retry row persistence in local storage
- Workspace layout normalization, tab naming, selection, and pane ratio helpers
- Import parsers for OpenSSH config and MobaXterm bookmarks and merge/dedupe policy
- UI-only preferences, locale lookup/interpolation, date and file-size formatting, sorting
- Files search and checksum modal state, clipboard actions, search-result reveal/selection, and pane-owned editor navigation
- Terminal hover-tooltip target, Ctrl/Cmd-click modifier checks, right-click menu visibility/state, and local search feedback formatting (URL policy is enforced in Rust)
- Theme resolution and app-skin CSS variable application

Data transformations, validation, and security decisions that do not need the DOM belong in Rust modules with tests.
