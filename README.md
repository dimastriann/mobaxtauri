# MobaXTauri

> An open-source SSH terminal and SFTP desktop client built with Tauri, Rust, React, and TypeScript.

[![Release](https://img.shields.io/github/v/release/dimastriann/mobaxtauri?style=flat-square)](https://github.com/dimastriann/mobaxtauri/releases)
[![License](https://img.shields.io/github/license/dimastriann/mobaxtauri?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue?style=flat-square)](#download)
[![Status](https://img.shields.io/badge/status-early%20beta-orange?style=flat-square)](#project-status)

MobaXTauri is a lightweight, cross-platform desktop application for organizing SSH connections, working in multiple terminal sessions, and browsing remote files over SFTP. It is inspired by MobaXterm and is being developed in the open as a full-stack desktop application.

## Screenshots

![MobaXTauri dashboard showing organized SSH sessions and environment summaries](assets/img/dashboard.png)

| SSH terminal | Split terminal |
| :---: | :---: |
| ![SSH terminal displaying remote operating-system information](assets/img/terminal.png) | ![Two terminal sessions displayed side by side](assets/img/split-terminal.png) |

| Workspace library | New SSH session |
| :---: | :---: |
| ![Workspace library drawer with previews, layout chips, and restore actions](assets/img/workspaces.png) | ![New SSH session dialog with authentication method cards](assets/img/new-session.png) |

| SFTP explorer | App settings |
| :---: | :---: |
| ![SFTP explorer browsing a remote Linux filesystem](assets/img/sftp-explorer.png) | ![Appearance settings with selectable app skins](assets/img/settings.png) |

| Command snippets | Configurable shortcuts |
| :---: | :---: |
| ![Saved command snippets in the sidebar](assets/img/snippets.png) | ![Keyboard shortcut settings including the workspace library shortcut](assets/img/setting-shortcut.png) |

## Project status

MobaXTauri is **early-beta software**. The main workflows are implemented, but it has not yet received broad platform, server, or security testing. It is suitable for evaluation and development; do not use it for production-sensitive systems yet.

In particular, upgrading from a 0.3.x release prompts once for saved credentials: the credential vault moved from an application-managed key to a per-install key stored in the OS keychain (Windows Credential Manager, macOS Keychain, or Linux Secret Service), and the old vault file is not migrated automatically.

## Features

| Area | Current capability |
| :--- | :--- |
| SSH terminal | Multiple Xterm.js terminal tabs backed by asynchronous Rust SSH sessions, plus local terminal profiles (PowerShell, cmd, Git Bash, WSL distributions, and the system shell) running in a PTY |
| Authentication | Password, OpenSSH private-key, SSH agent, and keyboard-interactive/MFA (OTP) authentication |
| SFTP | Dual-pane local/remote Files workspace with drag and drop, browse, sortable columns (name/size/modified, remembered per pane), recursive cancelable filename search with result reveal, multi-select, upload, download, copy, remote/local create/rename/delete, recursive remote batch delete, copy path(s), streaming SHA-256 checksum verification, built-in remote editor from the pane and search results, local file operations, one-way directory sync (push/pull with a dry-run preview), resume interrupted transfers, retry persisted failures, pause/resume/concurrency controls, and a global bandwidth limit |
| SSH keys | Generate Ed25519/RSA keys, register existing keys, copy public keys, export keys, and deploy them to `authorized_keys` |
| Session management | Folders, drag and drop, environment tags, a searchable workspace library with pane previews, saved-at timestamps, stale-profile warnings, rename/duplicate/delete, and disconnected restore, plus sidebar multi-select batch folder moves and confirmed batch deletion with vault cleanup, saved tab workspaces with 1/2/4-pane layouts with draggable split ratios, optional restore of the last workspace on launch, per-session notes, quick connect with saved-host suggestions, multiple tabs from one saved profile, optional per-session startup commands, broadcast input, detachable pop-out terminal windows, optional idle-session close, automatic reconnect with backoff, and opt-in plain-text session logs with retention and open-folder/clear management |
| Productivity | Command snippets with optional parameters and preview, command palette with workspace results and session notes, configurable shortcuts including the workspace library shortcut, terminal search with match counts, clickable HTTP(S)/OSC 8 links with hover targets, right-click copy/paste selection menu, and recording export |
| Command history | Opt-in, Rust-owned local command history across SSH and local tabs with a searchable `Ctrl+Shift+R` palette, All/This session/Pinned scopes, session badges, cwd/exit details, pin/delete/clear, sensitive-command skipping, and optional Bash/Zsh/PowerShell shell-integration snippets |
| Import and export | Application backup/restore, OpenSSH config import, and MobaXterm bookmark import |
| Host information | Linux-focused OS detection and CPU, memory, swap, and disk health display |
| Reliability | Crash-aware startup beacon with a next-launch report, safe mode after repeated failures, webview data repair, rotated logs with panic capture, a one-click diagnostics report, an open-logs helper, and published SHA-256 checksums for release downloads |
| Security | SSH host-key verification with trust prompt (TOFU), a trusted-hosts manager with export/import, saved passwords stored in a local Stronghold vault keyed by a per-install OS keychain key with an Argon2id fallback, manual/idle vault locking, and connection diagnostics with auth, timing, banner, and fingerprint details |
| Interface | Responsive dashboard, three selectable app skins (Aurora, Graphite & Amber, Nord Frost) with system/light/dark modes, restyled workspace library, session and settings dialogs with settings search, a bottom status bar with session and health info, terminal skin sync, persistent background terminal views, keyboard/screen-reader improvements, and English/Bahasa Indonesia localization across the UI |

## Architecture

MobaXTauri demonstrates a complete desktop stack:

```text
React + TypeScript UI
        │ Tauri commands and events
        ▼
Rust async backend (Tokio)
        │
        ├── russh / russh-sftp ──► remote SSH servers
        ├── Tauri Stronghold ─────► local credential vault
        └── Tauri Store ──────────► local sessions and preferences
```

| Layer | Technology |
| :--- | :--- |
| Desktop runtime | Tauri v2 |
| Frontend | React 19, TypeScript, Chakra UI v3 |
| State management | Zustand |
| Terminal | Xterm.js |
| Backend | Rust and Tokio |
| SSH / SFTP | `russh` and `russh-sftp` |
| Credential storage | Tauri Stronghold and Argon2id |
| Tooling | Vite, Vitest, Testing Library, ESLint, Prettier, Clippy |

## Download

Published builds are available on the [GitHub Releases page](https://github.com/dimastriann/mobaxtauri/releases). Because this is early-beta software, review the release notes and known limitations before running a build.

The release workflow is configured to produce Windows MSI/NSIS installers and a portable executable, a macOS DMG, and Linux DEB/AppImage packages. A package appearing in the workflow does not yet mean it has been tested on every OS distribution or hardware configuration.

## Documentation

The functional user guide and technical guide are published at [https://dimastriann.github.io/mobaxtauri/](https://dimastriann.github.io/mobaxtauri/). The site is built with [Zensical](https://zensical.org/) from `docs/` and configured in `zensical.toml`.

To preview or validate it locally (Python 3.11+ and `uv`):

```bash
uv sync
npm run docs:dev      # live preview at http://localhost:8000
npm run docs:check    # strict build used by CI
```

## Development setup

### Prerequisites

- Node.js 20 or newer (the release workflow uses Node.js 22)
- Rust stable
- Platform prerequisites from the [Tauri v2 documentation](https://v2.tauri.app/start/prerequisites/)

On Ubuntu/Debian, the release workflow installs:

```bash
sudo apt-get update
sudo apt-get install -y libgtk-3-dev libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
```

### Run locally

```bash
git clone https://github.com/dimastriann/mobaxtauri.git
cd mobaxtauri
npm install
npm run tauri dev
```

Build installers for the current platform with:

```bash
npm run tauri build
```

Build artifacts are written under `src-tauri/target/release/bundle/`.

## Quality checks

| Command | Purpose |
| :--- | :--- |
| `npm run test -- --run` | Run frontend unit/component tests once |
| `npm run build` | Type-check and build the frontend |
| `npm run lint` | Run ESLint |
| `npm run format:check` | Check frontend formatting |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Run Rust tests |
| `npm run lint:rust` | Run Clippy |
| `npm run project:check` | Run the combined TypeScript, lint, formatting, and Clippy checks |
| `npm run docs:check` | Run the strict Zensical documentation build |

Tagged releases run frontend and Rust tests, then build draft releases on Windows, macOS, and Ubuntu through GitHub Actions.

## Data and security

Application data stays on the local machine unless you explicitly connect to a remote SSH server. Session metadata and preferences use Tauri Store. Passwords selected for saving are kept separately in a Tauri Stronghold vault.

| Data | Windows | macOS | Linux |
| :--- | :--- | :--- | :--- |
| Session store | `%APPDATA%\\com.dn201.mobaxtauri` | `~/Library/Application Support/com.dn201.mobaxtauri` | `~/.config/com.dn201.mobaxtauri` |
| Credential vault | Application data directory, `vault-v2.hold` | Application data directory, `vault-v2.hold` | Application data directory, `vault-v2.hold` |

Exact application-data paths can vary by OS packaging. See [SECURITY.md](SECURITY.md) for the current security model, limitations, and responsible disclosure instructions.

## Contributing

Contributions are welcome, including documentation, tests, platform reports, UX improvements, and Rust or React changes. Start with:

1. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
2. Review the [roadmap](ROADMAP.md).
3. Choose an issue labeled `good first issue` or `help wanted`, or open a proposal before a large change.
4. Submit a focused pull request with tests or clear manual verification notes.

Security vulnerabilities should not be filed as public issues; follow [SECURITY.md](SECURITY.md).

## License

MobaXTauri is available under the [MIT License](LICENSE).
