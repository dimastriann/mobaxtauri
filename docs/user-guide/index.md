# User Guide

This guide walks through everything you can do in MobaXTauri, from your first SSH connection to saved workspaces, file transfers, and recovery tools. It is written for end users and administrators; implementation details live in the [Technical Guide](../technical/index.md).

## How to read this guide

- UI labels appear in **bold**, for example **New Session** or **Settings → SSH**.
- Changes in Settings apply immediately and are saved automatically unless a page says otherwise.
- Keyboard shortcuts use the default `Ctrl` bindings; `Ctrl` is shown literally on every platform. You can remap them in **Settings → Shortcuts**. On macOS, recording `Cmd` saves the binding as `Meta`.
- Screenshots use demo data. Never test with production hosts or commit real credentials to screenshots or reports.
- Because MobaXTauri is early-beta software, review the [Security and privacy](security-privacy.md) page before storing credentials or enabling plain-text logs and history.

## Guide map

| Section | What it covers |
| :--- | :--- |
| [Getting started](getting-started.md) | Install, verify downloads, connect for the first time, and open the main views |
| [Interface tour](interface-tour.md) | Title bar, navigation rail, dashboard, terminals, files, status bar, and Settings |
| [Saved connections](connections.md) | Profiles, folders, tags, search, batch actions, multiple instances, and diagnostics |
| [Authentication and host keys](authentication.md) | Password, private key, agent, MFA prompts, ProxyJump, and host-key trust |
| [Terminal and sessions](terminal.md) | Tabs, split panes, broadcast input, pop-out windows, clickable links, match-count search, right-click selection actions, recording, reconnect, idle close, health, and logs |
| [Local terminals](local-terminals.md) | Local shell profiles, Git Bash, WSL, custom shells, and the default local terminal |
| [Files and SFTP](files-sftp.md) | SFTP sidebar, Files workspace, recursive search, batch file actions, checksum verification, transfers, resume, conflicts, permissions, remote editor, and properties |
| [Directory sync](directory-sync.md) | Preview-first push/pull sync between a local and remote folder |
| [SSH keys](ssh-keys.md) | Generate, register, copy, export, deploy, and remove keys |
| [Workspaces](workspaces.md) | Save and restore layouts, workspace library, missing profiles, and startup restore |
| [Command palette and shortcuts](palette-and-shortcuts.md) | Command palette, default keyboard shortcuts, and remapping |
| [Command history](command-history.md) | Opt-in capture, history palette, privacy filter, and shell integration |
| [Port forwarding](port-forwarding.md) | Local, dynamic SOCKS5, and remote tunnels |
| [Import and export](import-export.md) | Backups, selective session/folder export, OpenSSH config, and MobaXterm bookmarks |
| [Settings reference](settings-reference.md) | Every Settings tab and option |
| [Security and privacy](security-privacy.md) | Vault, OS keychain, data locations, logs, history, and reporting |
| [Troubleshooting](troubleshooting.md) | Startup failures, connection issues, safe mode, and diagnostics |
