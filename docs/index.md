# MobaXTauri

MobaXTauri is a lightweight, cross-platform desktop application for organizing SSH connections, working in multiple terminal sessions, and browsing remote files over SFTP. It is inspired by MobaXterm and built with Tauri v2, Rust, React, and TypeScript.

![MobaXTauri dashboard showing saved sessions and connection overview](assets/screenshots/dashboard-current.png)

!!! beta "Early-beta software"
    MobaXTauri is **early-beta software**. The main workflows are implemented, but the app has not yet received broad platform, server, or security testing. Use it for evaluation and development, not for production-sensitive systems.

    If you are upgrading from a 0.3.x release, the app prompts once for saved credentials: the vault moved from an application-managed key to a per-install key stored in the OS keychain, and the old vault file is not migrated automatically.

## Choose your guide

| [User Guide](user-guide/index.md) | [Technical Guide](technical/index.md) | [Maintainers](maintainers/index.md) |
| :--- | :--- | :--- |
| Task-oriented walkthroughs for connecting, using terminals, transferring files, managing keys, workspaces, and settings. | Architecture, frontend and backend modules, IPC command and event reference, persistence, SSH and SFTP internals, testing, and release engineering. | Release checklist, per-platform smoke-test checklists, and contribution entry points. |

## What you can do

| Area | Capabilities |
| :--- | :--- |
| SSH terminal | Multiple Xterm.js tabs backed by asynchronous Rust SSH sessions, plus local terminal profiles running in a PTY |
| Authentication | Password, OpenSSH private key, SSH agent, keyboard-interactive/MFA (OTP), and ProxyJump through a saved jump host |
| SFTP and files | Sidebar SFTP explorer and a full-width dual-pane local/remote Files workspace with drag and drop, recursive cancelable filename search with result reveal, streaming SHA-256 checksum verification, remote/local batch file actions, built-in remote editor, transfer queue controls, resume, conflict handling, permissions editor, and one-way directory sync with a dry-run preview |
| SSH keys | Generate Ed25519 or RSA keys, register existing keys, copy public keys, export keys, and deploy them to a connected server's `authorized_keys` |
| Sessions and workspaces | Folders, tags, notes, search, multi-select batch actions, multiple instances from one saved profile, 1/2/4-pane layouts with draggable split ratios, saved workspaces, and optional restore of the last workspace on launch |
| Productivity | Command palette, configurable shortcuts, command snippets, command history with shell integration, tab search, terminal search with match counts, clickable HTTP(S)/OSC 8 links, right-click selection/copy/paste menu, terminal recording export, and broadcast input |
| Security | SSH host-key verification with trust prompts, a trusted-hosts manager, a local Stronghold credential vault keyed by the OS keychain, and manual or idle vault locking |
| Reliability | Auto-reconnect with backoff, crash-aware startup beacon, safe mode, rotated logs with panic capture, one-click diagnostics report, and WebView data repair |
| Interface | Dashboard, three app skins (Aurora, Graphite & Amber, Nord Frost), system/light/dark modes, bottom status bar, and English/Bahasa Indonesia localization |

## Project links

- [Source code](https://github.com/dimastriann/mobaxtauri)
- [Releases and downloads](https://github.com/dimastriann/mobaxtauri/releases)
- [Roadmap](https://github.com/dimastriann/mobaxtauri/blob/main/ROADMAP.md)
- [Contributing](https://github.com/dimastriann/mobaxtauri/blob/main/CONTRIBUTING.md)
- [Security policy](https://github.com/dimastriann/mobaxtauri/blob/main/SECURITY.md)
- [License (MIT)](https://github.com/dimastriann/mobaxtauri/blob/main/LICENSE)
