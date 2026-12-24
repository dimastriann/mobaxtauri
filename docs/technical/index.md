# Technical Guide

This guide describes how MobaXTauri is built: its architecture, frontend and backend modules, the Tauri IPC boundary, SSH and SFTP internals, persistence, diagnostics, testing, and release engineering. It documents the `0.21.0` source tree; when documentation and code disagree, the code is authoritative.

If you are looking for task walkthroughs, start with the [User Guide](../user-guide/index.md). If you are contributing code, also read the repository's `AGENTS.md` and `CONTRIBUTING.md`.

## Guide map

| Page | What it covers |
| :--- | :--- |
| [Architecture](architecture.md) | Layers, runtime stack, process model, state and services, core data flows |
| [Repository layout](repository-layout.md) | Directories, key files, scripts, workflows, test fixtures |
| [Frontend](frontend.md) | Entry points, Zustand stores, hooks, Tauri listeners, terminal pipeline, theming, i18n, local storage |
| [Backend modules](backend.md) | Rust module map, ownership, and key invariants |
| [IPC reference](ipc-reference.md) | Every registered Tauri command grouped by domain |
| [Events](events.md) | Rust-emitted events, payload shapes, frontend listeners, in-app events |
| [SSH lifecycle](ssh-lifecycle.md) | Connection phases, authentication order, host keys, health, idle close, reconnect, diagnostics, session logs |
| [SFTP and transfers](sftp-transfers.md) | SFTP operations, streaming, resume, folder journals, sync, conflicts, bandwidth, path validation |
| [Persistence and vault](persistence-vault.md) | App data schema and migrations, atomic writes, Stronghold vault, host keys, command history, backups |
| [Startup, logging, and diagnostics](diagnostics-startup.md) | Startup beacon, safe mode, logging, panic capture, support reports, recovery tools |
| [Testing](testing.md) | Frontend and Rust test suites, integration server, fixtures, quality gates, stress tooling |
| [Build and release](build-release.md) | Local build, CI, release workflow, version consistency, Windows import guard, docs deployment |
| [Security model](security-model.md) | Trust boundaries, secret handling, validation rules, capabilities, limitations |

## Conventions

- Rust modules are plain services owned by Tauri's managed state, not separate plugins. Tauri commands in `src-tauri/src/lib.rs` stay thin and delegate to modules.
- The frontend owns rendering, Xterm.js buffering, keystroke capture, and view state; the Rust backend owns SSH/SFTP, persistence, policy, aggregation, and security-sensitive transformations.
- All data transformations that do not require webview context belong in Rust with unit tests. See `AGENTS.md` for the repository's Rust-first architecture principle.
- Session-scoped backend services and per-session events are keyed by the frontend session ID. Saved profile IDs and instance IDs (for additional connections from one profile) are distinguished by the `configId` and `::instance-` naming convention.
