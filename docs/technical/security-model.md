# Security model

This page describes the security boundaries and invariants implemented in the codebase. The public vulnerability disclosure process and supported-version policy live in [SECURITY.md](https://github.com/dimastriann/mobaxtauri/blob/main/SECURITY.md). For security-sensitive changes to SSH, credentials, vault, or host-key code, follow the repository's `.agents/skills/ssh-security` skill.

!!! warning "Early-beta security posture"
    MobaXTauri has not received a broad independent security review. Treat it as evaluation software and use disposable test hosts for anything sensitive.

## Trust boundaries

| Boundary | Trust decision |
| :--- | :--- |
| Webview frontend ↔ Rust backend | Tauri IPC commands and events; the webview is not trusted to hold secrets beyond active prompts, so vault operations, host-key checks, path validation, and transfer policy live in Rust |
| Local machine ↔ SSH server | Verified by host-key checking before authentication; unknown keys require explicit fingerprint confirmation; mismatches raise a man-in-the-middle warning; certificate host keys are refused |
| App process ↔ OS keychain | Per-install vault key stored under service `com.dn201.mobaxtauri`, account `vault-key`; a keychain failure falls back to an Argon2id master password rather than silently re-keying |
| App data ↔ backups/imports | Local plain JSON files; importers validate markers and fields; exports may contain sensitive metadata and must be handled accordingly |
| Capability scopes | Main window has core/opener/dialog/clipboard/store/log capabilities; detached windows get a reduced set (core defaults, window close/destroy, dialog) |

Tauri capability definitions are in `src-tauri/capabilities/default.json` and `detached.json`.

## Secret handling invariants

- **Vault**: secrets are stored in `mobaxtauri-v3.hold` via Stronghold. The cache key is zeroized on lock (`zeroize`), and locking does not depend on closing sessions. An existing vault that cannot be opened is never overwritten.
- **Master-password fallback**: Argon2id with OWASP-minimum parameters (`m_cost = 19_456` KiB, `t_cost = 2`, `p_cost = 1`), random 16-byte salt, 32-byte output. The `vault-key.json` file contains only parameters, never plaintext passwords.
- **Prompt secrets**: passwords and private-key passphrases typed into the terminal prompt are held in frontend refs and submitted only to `ssh_connect`; they are not written to terminal buffers, command history, broadcast input, or logs.
- **Keyboard-interactive responses**: `AuthPromptService` passes answers straight to russh; responses are never logged or persisted, and the pending prompt times out after 120 seconds.
- **Logs and reports**: diagnostics reports drop log lines containing `password`, `passphrase`, `private key`, or `secret`; per-connection diagnostics omit secret material by type; startup logs record environment and paths, not credentials.
- **Command history**: recording is opt-in and disabled by default; the sensitive-command filter skips matching commands entirely instead of storing a redacted version. The feature is documented as plain-text local storage.
- **Session logs**: opt-in per profile, plain text, with the UI warning that everything printed and typed is recorded.
- **Host keys**: the known-hosts store fails closed on read errors during a connection; corrupt files start empty rather than trusting unknown keys.

## Filesystem and path safety

- Folder-resume snapshots and sync plans validate every relative path: non-empty, relative, slash-separated, no backslash, no NUL, no empty, `.` or `..` segments, and no duplicates.
- Directory tree walkers skip symlinks and special files. Local removal checks `symlink_metadata` and removes symlinks rather than following them; recursive directory removal is explicit.
- `sftp_open_file` downloads into the OS temp directory using the basename only and is capped at 256 MiB; the inline editor caps reads at 5 MiB.
- Partial transfers use explicit `.mobaxtauri-part` files and sidecars, which are renamed into place only after flush; cancellation removes them.
- Managed SSH private keys are written with owner-only permissions (`0o600` on Unix). Deploying a public key creates `~/.ssh` with `0700` and `authorized_keys` with `0600`.
- `sftp_remove` recurses explicitly and skips `.`/`..` directory entries.

## Validation and destructive actions

- `load_app_data` migrates schemas and rejects anything that does not validate as the current version.
- `ssh_trust_host_key` replaces all entries for a `host:port`; import validates non-empty host/key type and a `SHA256:` fingerprint prefix and skips duplicates.
- Backup import requires `"app": "mobaxtauri"` and prompts before replacing existing data. Selective session/folder export strips transient fields including `password` from persisted data.
- Full backup export copies current in-memory session records after removing status/error/last-activity fields. Because a password typed with vault saving disabled lives in memory on that session object, avoid running a full export while such a session is open, and review backups before sharing them.
- Destructive UI actions (closing connected tabs, deleting sessions/folders, clearing history/logs, clearing webview data, trusted-host removal/import, workspace delete, overwriting files) require confirmation dialogs.
- Import parsers for OpenSSH config and MobaXterm bookmarks parse only documented fields (`Host`/`HostName`/`User`/`Port`/`IdentityFile`; bookmark sections and `#109#` values) and ignore unsupported directives.

## Known limitations

- Application metadata (sessions, folders, snippets, workspaces, connection history, known hosts, key metadata and managed private keys without passphrases) is stored as plain local files with OS permissions as the only access control.
- Command history and session logs are plain text and may contain sensitive values despite heuristics and user warnings.
- The sensitive-command filter is heuristic and intentionally conservative; it is not a guarantee.
- Release builds are currently unsigned; Windows Smart App Control or Defender may block downloads.
- There is no automatic update mechanism; users install new releases manually and should verify `SHA256SUMS.txt`.
- MobaXTauri does not run arbitrary plugins or extensions.

## Checklist for security-sensitive changes

1. Keep secret parsing, storage, and policy in Rust; do not move trust decisions into TypeScript.
2. Preserve the credential sentinel contract (`VAULT MASTER PASSWORD REQUIRED`, `KEY PASSPHRASE REQUIRED`, `SFTP FILE CHANGED`, `SFTP TARGET EXISTS`) when changing error paths.
3. Never log credentials, passphrases, private keys, tokens, or full host-key response payloads; keep diagnostics redaction effective.
4. Fail closed on trust-store errors and host-key/authentication ambiguity.
5. Add or update unit and integration tests for both success and rejection paths.
6. Run the backend gates (`cargo test`, Clippy with `-D warnings`, `cargo fmt --check`) and frontend gates if the IPC contract changes.
7. Do not include real secrets or real infrastructure details in tests, fixtures, docs, or screenshots; use synthetic fixtures from `src-tauri/src/test_fixtures/` and demo data.
