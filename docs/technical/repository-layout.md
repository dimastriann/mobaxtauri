# Repository layout

MobaXTauri is a single repository containing the React frontend, the Rust/Tauri backend, documentation sources, CI/release workflows, and small maintenance scripts.

```text
.
├─ src/                         React + TypeScript frontend
│  ├─ App.tsx                   Window shell, views, palette, modal orchestration
│  ├─ main.tsx                  Entry point; routes detached windows
│  ├─ components/               Terminal, Sidebar, Dashboard, SFTP, Settings, modals
│  ├─ store/                    Zustand stores
│  ├─ hooks/                    Transfer events, export/import, idle lock
│  ├─ types/                    IPC payload types and event names
│  ├─ utils/                    Capture, reconnect, layout, sorting, themes, parsers
│  ├─ i18n/                     en.ts source dictionary, id.ts, loader, parity test
│  ├─ test/                     Vitest setup and Tauri mocks
│  ├─ theme.ts                  Chakra system mapped to app skin CSS variables
│  └─ components/ui/            Color mode and UI primitives
├─ src-tauri/                   Tauri + Rust backend
│  ├─ src/lib.rs                Commands, state, services, setup, window events
│  ├─ src/*.rs                  Backend modules (ssh, sftp_*, session_*, ...)
│  ├─ src/test_fixtures/        Synthetic test keys with README
│  ├─ tests/ssh_integration.rs  Integration tests with an in-process SSH server
│  ├─ examples/ssh_stress.rs    Headless stress client
│  ├─ capabilities/             Tauri permission sets (main, detached)
│  ├─ tauri.conf.json           App metadata, window, CSP, bundle targets
│  ├─ Cargo.toml / Cargo.lock   Rust dependencies and versions
│  └─ build.rs                  Tauri build hook + Windows test manifest
├─ docs/                        Zensical documentation sources
│  ├─ index.md
│  ├─ user-guide/               Functional user guide
│  ├─ technical/                Technical guide
│  ├─ maintainers/              Maintainer landing page
│  ├─ smoke-tests/              Platform smoke-test checklists
│  ├─ release-checklist.md      Release verification steps
│  ├─ assets/brand/             Docs logo and favicon
│  ├─ assets/screenshots/       Screenshots used by the guide
│  └─ assets/stylesheets/       Small theme overrides
├─ assets/                      README brand assets and screenshots (kept for README)
├─ scripts/                     Node and PowerShell maintenance/tooling scripts
├─ public/                      Static web assets bundled by Vite
├─ .github/workflows/           ci.yml, release.yml, docs.yml, windows-diagnostics.yml
├─ .agents/skills/              Source-of-truth agent skills (mirrored to .claude/skills)
├─ zensical.toml                Documentation site config and navigation
├─ pyproject.toml / uv.lock     Zensical dependency pin for docs
├─ package.json / package-lock.json
├─ vite.config.ts, tsconfig*.json, eslint.config.js, .prettierrc
├─ rust-toolchain.toml          Pins Rust 1.92.0
├─ README.md, ROADMAP.md, CONTRIBUTING.md, SECURITY.md, CODE_OF_CONDUCT.md
└─ AGENTS.md, CLAUDE.md         Repository workflow guidance
```

`planning-project/`, `tmp/`, `site/`, `.venv/`, `dist/`, `node_modules/`, and `src-tauri/target/` are local-only and ignored by git.

## Frontend directories

| Path | Contents |
| :--- | :--- |
| `src/App.tsx` | Top-level view state (`dashboard`, `terminals`, `files`), quick connect, keyboard shortcuts, sidebar context menus, workspace restore, startup banners |
| `src/components/Terminal.tsx`, `TerminalContextMenu.tsx` | Xterm lifecycle, connect/auth prompting, auto-reconnect, links, search feedback, selection menu, recording, broadcast, snippets, detached attach mode |
| `src/components/Sidebar.tsx` | Session list, folders, multi-select, search, snippets and SFTP/tunnel panel tabs |
| `src/components/SftpWorkspace.tsx`, `FilePane.tsx`, `FileSearchModal.tsx`, `ChecksumModal.tsx` | Dual-pane local/remote workspace, recursive search and reveal, checksums, remote file actions |
| `src/components/SftpSidebar.tsx` | Compact SFTP explorer for the active session |
| `src/components/SettingsModal.tsx` | All settings tabs, trusted hosts, session logs, history settings, About tools |
| `src/components/CommandPalette.tsx`, `CommandHistoryModal.tsx`, `WorkspacesDrawer.tsx` | Searchable overlay workflows |
| `src/components/NewSessionModal.tsx`, `HostKeyModal.tsx`, `SshAuthPromptModal.tsx` | Connection setup and SSH prompts |
| `src/components/SftpPropertiesModal.tsx`, `SftpEditorModal.tsx`, `SftpConflictModal.tsx`, `SyncPreviewModal.tsx` | SFTP operations |
| `src/components/TransferQueue.tsx`, `ForwardSidebar.tsx`, `SshKeyManager.tsx` | Transfer controls, tunnels, key manager |
| `src/store/` | Zustand stores, listed in [Frontend](frontend.md) |
| `src/utils/` | Pure helpers with colocated tests |
| `src/i18n/` | English and Indonesian dictionaries and loader |

## Backend modules

| Path | Role |
| :--- | :--- |
| `lib.rs` | Command implementations, shared state, plugin/service setup, window events |
| `ssh.rs`, `session_types.rs`, `session_manager.rs` | SSH client handler, request/event types, live session registry and monitors |
| `known_hosts.rs`, `credentials.rs`, `vault_key.rs`, `auth_prompts.rs` | Host-key trust, Stronghold vault, keychain/Argon2id key derivation, keyboard-interactive bridge |
| `persistence.rs` | App data schema, migrations, atomic saves, selective backup export |
| `sftp_*.rs`, `file_search.rs`, `file_checksum.rs`, `transfers.rs` | SFTP browsing, recursive search, streaming checksums, transfers, resume, sync, permissions, conflict handling, queue/throttle |
| `port_forward.rs`, `local_shell.rs`, `local_fs.rs` | Tunnels, PTY shells, local filesystem operations |
| `ssh_keys.rs`, `command_history.rs`, `session_log.rs`, `recording.rs`, `terminal_theme.rs`, `terminal_links.rs` | Key manager, history store, plain-text logs, SVG recording, built-in themes, terminal URL validation |
| `startup.rs`, `diagnostics.rs`, `diagnostics_report.rs`, `health.rs` | Startup beacon/safe mode, per-connection diagnostics, support report, remote health probe |
| `test_fixtures/`, `tests/ssh_integration.rs` | Synthetic keys and integration suite |

## Scripts and workflows

| File | Purpose |
| :--- | :--- |
| `scripts/check-version.mjs` | Verifies version consistency across package, Tauri, Cargo, lockfiles, and UI labels |
| `scripts/check-windows-imports.mjs` | Pure-Node PE import-table check used to reject `vertdll.dll` imports |
| `scripts/sync-skills.mjs` | Mirrors `.agents/skills` into `.claude/skills`; `--check` enforces sync in CI |
| `scripts/tauri-stress-run.ps1`, `tauri-stress-driver.ps1` | WebDriver/tauri-driver stress harnesses using app diagnostic hooks |
| `scripts/generate-odoo-api-log.ps1`, `.sh` | Generates large synthetic logs for stress testing |
| `scripts/capture-docs-screenshots.ps1` | Drives the built app via WebDriver to capture sanitized documentation screenshots |
| `.github/workflows/ci.yml` | Frontend, documentation, and Rust checks on PR/push |
| `.github/workflows/release.yml` | Tag-driven draft release builds, portable Windows exe, and `SHA256SUMS.txt` |
| `.github/workflows/docs.yml` | Builds and deploys the Zensical site to GitHub Pages |
| `.github/workflows/windows-diagnostics.yml` | Manual console debug build artifact for startup diagnostics |
