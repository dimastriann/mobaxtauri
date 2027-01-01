# MobaXTauri roadmap

This roadmap communicates direction rather than fixed deadlines. Priorities may change based on security findings, user feedback, maintainer capacity, and contributor interest.

## Now: safe public beta

- [x] Add known-hosts storage and explicit SSH host-key verification (`security`, `help wanted`)
- [x] Replace the application-managed vault key with a documented user/OS-backed unlock model (`security`)
- [x] Add continuous-integration checks for pull requests
- [x] Normalize existing frontend and Rust formatting, then enforce formatting in CI (`testing`, `good first issue`)
- [x] Reduce the existing frontend lint-warning baseline (`frontend`, `good first issue`)
- [x] Resolve the Rust `type_complexity` and `too_many_arguments` Clippy warnings, then deny warnings in CI (`rust`, `good first issue`)
- [x] Establish repeatable Windows, macOS, and Linux smoke-test checklists (`testing`, `help wanted`)
- [x] Add screenshots and a short demo to the README (`documentation`, `good first issue`)
- [ ] Verify release downloads and installation instructions on each supported platform (`release`, `help wanted`)

## Next: reliability and compatibility

- [x] Support passphrase-protected SSH private keys (`ssh`, `help wanted`)
- [x] Improve authentication and connection error messages (`ssh`, `good first issue`)
- [x] Stream SFTP uploads/downloads instead of buffering whole files (`sftp`, `help wanted`)
- [x] Add transfer progress, cancellation, and conflict handling (`sftp`)
- [x] Add integration tests against a disposable SSH server (`testing`)
- [x] Improve keyboard navigation, focus management, and screen-reader labels (`accessibility`, `help wanted`)

## v0.8.0: SFTP productivity and session workflow

- [x] SFTP multi-select, batch delete, and batch download
- [x] SFTP properties and permission (chmod) editor
- [x] Filename filter for the current SFTP directory
- [x] Transfer speed and ETA in the queue
- [x] Per-session startup command
- [x] Trusted-hosts manager in SSH settings
- [x] EN/ID localization for the SFTP explorer, session form, and SSH settings

## v0.9.0: session instances

- [x] Open multiple independent connections from one saved session config
- [x] Activate the existing tab on double-click; open another via the context menu or Ctrl/Cmd+double-click
- [x] Numbered tab titles for repeated instances (`prod`, `prod (2)`, ...)
- [x] Share the saved vault credential per config
- [x] Resolve ProxyJump against a live instance of the chosen config
- [x] Save and restore multi-instance workspaces
- [x] Migrate app data to schema v2

## v0.10.0: localization, accessibility, key management, release confidence

- [x] Full EN/ID localization across the UI
- [x] Keyboard navigation and screen-reader improvements for sessions, tabs, and SFTP
- [x] SSH key manager: generate, register, copy, export, and deploy keys
- [x] Windows, macOS, and Linux smoke-test checklists
- [x] Release verification checklist and version-consistency CI guard

## v0.11.0: enterprise auth + resilient sessions

- [x] Keyboard-interactive / MFA authentication
- [x] Auto-reconnect with exponential backoff
- [x] Resume and retry interrupted SFTP transfers

## v0.12.0: durable workflows

- [x] Resume folder transfers without re-copying completed files
- [x] Persist failed transfer rows across restarts
- [x] Mark resumed transfers in the transfer queue
- [x] Save and restore one-, two-, and four-pane terminal layouts
- [x] Broadcast input to visible connected panes
- [x] Lock the credential vault manually or after an idle timeout
- [x] Export and import trusted hosts

## v0.13.0: files, transfer control, diagnostics

- [x] Full-width dual-pane local/remote Files workspace
- [x] Drag-and-drop and button transfers between panes
- [x] Local new-folder, rename, and multi-select delete
- [x] Pause, resume, and concurrent-transfer controls
- [x] Connection diagnostics with copy/save reports
- [x] Trusted host-key fingerprints and auth method visibility

## v0.14.0: sync, bandwidth, session logs

- [x] One-way directory sync (push/pull) with a dry-run preview and per-entry results
- [x] Global transfer bandwidth limit with a KB/s setting applied on startup
- [x] Opt-in plain-text session logs with ANSI stripping, retention, and open-folder/clear management

## v0.15.0: workspace controls and idle handling

- [x] Draggable, persisted split ratios for 2/4-pane terminal layouts
- [x] Drag tabs between panes and keep the tab strip aligned with the pane slots
- [x] Pop-out terminal windows with dock-back, keeping the SSH session alive across windows
- [x] SFTP column sorting by name, size, and modified time, remembered per pane
- [x] Optional idle SSH session close (off by default) that never auto-reconnects

## v0.16.0: startup resilience and workspace continuity

- [x] Startup beacon that reports a launch which died before the UI mounted
- [x] Safe mode after repeated failures or `MOBAXTAURI_SAFE_MODE=1` (DOM renderer, no themes, no auto-connect)
- [x] Webview data repair and log-folder helpers in About settings
- [x] Rotated logs with a 2 MB cap, panic capture, and local timestamps
- [x] Optional restore-last-workspace on launch (tabs reopen disconnected)
- [x] Per-session notes and quick-connect suggestions from saved profiles

## v0.17.0: release artifact trust and diagnostics

- [x] Startup logs the OS, architecture, WebView2 version, and resolved data/log directories
- [x] One-click diagnostics report with environment summary, startup state, and redacted log tails
- [x] `SHA256SUMS.txt` published with every release, plus download verification docs
- [x] Console-enabled Windows diagnostic build workflow for crash reports
- [x] Startup-failure troubleshooting guide (beacon phases, event log, Smart App Control, safe mode)
- [x] Detached windows remember size and position per saved profile

## v0.18.0: real local terminal

- [x] Local terminal tabs spawn the user's shell in a PTY (`pwsh`, `powershell`, `cmd` on Windows; `$SHELL`, bash, zsh, sh elsewhere)
- [x] Live keystrokes, resizes, snippet execution, output streaming, and shell-exit handling in the local tab
- [x] Non-blocking PTY teardown that avoids the `ClosePseudoConsole` hang on Windows versions before 11 24H2

## v0.19.0: Aurora appearance and local profiles

- [x] Selectable Aurora, Graphite & Amber, and Nord Frost app skins with system, light, and dark modes
- [x] Aurora-branded title bar, brand mark, and regenerated desktop icons
- [x] Redesigned dashboard, settings dialog with settings search and skin previews, and New Session dialog
- [x] Bottom status bar with active session, view, WebView version, health summary, and connected count
- [x] Terminal skin that follows the selected app theme, with an opt-out setting
- [x] Local Terminal profiles menu with detected shells, Git Bash, WSL distributions, and a custom shell command
- [x] Remembered Local profile selection in Settings and in the default Local tab

## v0.20.0: workspace library and session tools

- [x] Workspaces drawer with search, mini pane previews, saved-at labels, layout/pane chips, and missing-profile warnings
- [x] Save current layout, disconnected restore with stale-profile confirmation, rename, duplicate, and confirmed delete
- [x] Title bar and Sidebar workspace library entry points plus configurable `Ctrl+Shift+O` shortcut
- [x] Sidebar multi-select with hover checkboxes, Ctrl/Cmd toggle, Shift range, batch move to folder, and confirmed batch delete
- [x] Best-effort vault credential cleanup when deleting saved sessions
- [x] Command palette workspace results plus saved-session notes display and workspace actions
- [x] Schema v6 app data migration for workspace saved-at metadata

## v0.21.0: command history and shell integration

- [x] Opt-in, Rust-owned local command history store with atomic writes, retention pruning, and corrupt-file tolerance
- [x] Searchable Command History palette with All/This session/Pinned scopes, session badges, timestamps, cwd/exit details, pin, delete, and clear
- [x] Keyboard navigation plus guarded Enter-to-paste and Ctrl+Enter-to-run actions through the active terminal
- [x] Default-on sensitive-command skip filter and Settings privacy/clear controls under History
- [x] Universal xterm-buffer fallback capture for all SSH/local shells with password and alternate-screen guards
- [x] Optional copyable Bash, Zsh, and PowerShell shell-integration snippets emitting OSC 133/633/7 markers
- [x] Command palette action and configurable Ctrl+Shift+R shortcut

## v0.22.0: SFTP search and file tools

- [x] Recursive cancelable local and remote filename search from the Files workspace with safety caps and result reveal navigation
- [x] Streaming SHA-256 checksum calculation and expected-digest verification for local and SFTP files
- [x] Built-in remote text editor access from the Files workspace and remote search results
- [x] Files workspace remote new folder, rename, recursive batch delete, copy path(s), plus local copy path(s)
- [x] Symlink-safe recursive SFTP batch removal with live metadata classification and per-path failures

## v0.23.0: terminal links and selection tools

- [x] Guarded HTTP(S) and OSC 8 terminal links with actual-target hover and Ctrl/Cmd+click opening through a Rust URL allowlist
- [x] Right-click terminal menu with Open link, Copy link, Copy selection, Paste, and Select all
- [x] Terminal search match decorations, current/total and no-results feedback, Enter/Shift+Enter navigation, and Ctrl/Cmd+F
- [x] Detached-window clipboard read/write permissions for terminal selection actions

## v0.24.0: parameterized command snippets

- [x] Optional named parameters, Rust validation and command preview for saved snippets
- [x] Explicit execution in the selected SSH or local terminal from the sidebar and command palette

## Later: broader workflows

- [x] SSH agent support
- [x] Port forwarding
- [x] ProxyJump / bastion-host support
- [x] Configurable terminal profiles and themes
- [x] Transfer queue and synchronization workflows
- [x] Localization infrastructure

## Suggested starter issues

These are intentionally bounded tasks that can be opened as GitHub issues and labeled for contributors:

1. **Document a Linux smoke-test checklist** — cover installation, password/key connection, terminal resize, and basic SFTP operations.
2. **Add sanitized application screenshots** — capture dashboard, terminal tabs, and SFTP using disposable hosts and fake data.
3. **Improve empty-state accessibility** — audit buttons and interactive elements for accessible names and keyboard focus.
4. **Document supported SSH key formats** — test keys against a disposable server and record supported/unsupported cases.

Before starting a large roadmap item, open an issue describing the intended behavior and design. See [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow.
