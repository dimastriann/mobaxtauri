# Security and privacy

MobaXTauri keeps application data on the local machine unless you connect to a remote server. This page summarizes where data lives and how secrets are protected. The authoritative policy and disclosure process is [SECURITY.md](https://github.com/dimastriann/mobaxtauri/blob/main/SECURITY.md).

!!! warning "Early-beta security"
    MobaXTauri is early-beta software and has not yet received broad security review. Use disposable hosts and non-sensitive credentials for evaluation, and report vulnerabilities privately as described in [SECURITY.md](https://github.com/dimastriann/mobaxtauri/blob/main/SECURITY.md) rather than opening a public issue.

## Credential vault

Saved passwords are stored in a local Tauri Stronghold vault (`mobaxtauri-v3.hold` in the app data directory).

- **Vault key**: a random 32-byte per-install key is stored in the OS keychain under service `com.dn201.mobaxtauri`, account `vault-key`. On Windows this is Windows Credential Manager; on macOS the Keychain; on Linux the Secret Service.
- **Fallback**: if no keychain is available, MobaXTauri derives a key from a vault master password using Argon2id (19 MiB memory, 2 iterations, 1 lane) with a random salt stored in `vault-key.json`. If a vault already exists and the keychain is unavailable, the app asks you to restore the keychain rather than re-keying and losing access.
- **Locking**: lock the vault manually with **Settings → SSH → Lock vault now**, or automatically after 5, 15 (default), 30, or 60 minutes without keyboard or mouse activity, or never. Locking does not disconnect open sessions; it clears the cached vault key from memory and drops the vault handle.
- **Unlocking**: vault operations unlock automatically with the OS keychain key, or prompt for the master password when the keychain key is unavailable. A prompt timeout is 120 seconds.
- **Upgrading from 0.3.x**: the vault moved to the new per-install keychain model and the old vault file is not migrated; the app prompts once for saved credentials.

Credentials are only saved when **Save password in vault** is on. Passwords typed into the terminal prompt and private key passphrases are kept in memory for the connection and are not persisted.

## Host-key verification

MobaXTauri uses trust-on-first-use (TOFU):

- Unknown host keys require explicit fingerprint verification before connecting.
- A changed key for a known `host:port` raises a man-in-the-middle warning and requires **Replace key and connect**.
- Certificate host keys are refused.
- Trusted keys live in `known_hosts.json` in the app data directory and can be reviewed, removed, exported, and imported in **Settings → SSH → Trusted Hosts**.
- Importing a trusted-hosts backup trusts every valid key it contains; verify the backup source first.

## What is stored in plain text

| Data | Where | Protection |
| :--- | :--- | :--- |
| Session profiles, folders, snippets, workspaces, connection history | App data `mobaxtauri-data.json` | Plain JSON; includes hostnames, usernames, notes, startup commands, and private-key paths |
| Saved passwords | App data `mobaxtauri-v3.hold` | Stronghold vault with OS keychain key or Argon2id master password |
| Trusted host keys | App data `known_hosts.json` | Plain JSON |
| Managed SSH key metadata and generated private keys | App data `ssh_keys.json`, `keys/` | Plain files; private keys are mode `0600` on Unix; passphrases are not stored |
| Command history (opt-in) | App data `command-history.json` | Plain text; sensitive-command skip is a heuristic |
| Session logs (opt-in per profile) | App data `logs/session-logs/*.log` | Plain text with ANSI escapes stripped; includes input and output |
| Application logs | Log directory | Rotated at 2 MB, three files; may contain diagnostic lines but not credentials by design |
| Webview preferences | WebView profile local storage | Themes, shortcuts, quick-connect history, sort order, sidebar width, failed transfer retry data |

## Data locations

The app identifier is `com.dn201.mobaxtauri`.

| Data | Windows | macOS | Linux |
| :--- | :--- | :--- | :--- |
| App data, vault, known hosts, keys, command history, session logs | `%APPDATA%\com.dn201.mobaxtauri` | `~/Library/Application Support/com.dn201.mobaxtauri` | `~/.config/com.dn201.mobaxtauri` |
| Application logs and diagnostics reports | `%LOCALAPPDATA%\com.dn201.mobaxtauri\logs` | App log directory (use **Open logs folder**) | App log directory (use **Open logs folder**) |
| WebView profile | `%LOCALAPPDATA%\com.dn201.mobaxtauri\EBWebView` | App-specific WebView data directory | App-specific WebView data directory |

Exact paths can vary by packaging. Use **Settings → About → Open logs folder** for the current log directory.

## Backups, exports, and reports

- **Full backup export** includes session profiles (including notes and in-memory fields such as a typed password when vault saving is off), folders, and snippets. Store and share it carefully.
- **Selective session/folder export** is built from persisted data and strips transient fields including `password`.
- **Diagnostics export** redacts lines containing `password`, `passphrase`, `private key`, or `secret`, but review the file before attaching it to an issue.
- **Trusted hosts export** contains hostnames, ports, key types, and fingerprints.
- **Terminal recording export** produces an SVG transcript of terminal output; treat it as sensitive.

## Reporting a vulnerability

Do not file security issues publicly. Follow the instructions in [SECURITY.md](https://github.com/dimastriann/mobaxtauri/blob/main/SECURITY.md), including a minimal reproduction and the affected version, without attaching real credentials or private keys.
