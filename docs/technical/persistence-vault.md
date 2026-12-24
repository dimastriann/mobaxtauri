# Persistence and vault

MobaXTauri separates durable application data, encrypted credentials, and smaller JSON stores into files under the Tauri app data directory (identifier `com.dn201.mobaxtauri`). The frontend owns the shape of session, folder, snippet, workspace, and connection-history rows; Rust owns validation, migration, atomic writes, and secret storage.

## App data files

| File / directory | Producer | Contents |
| :--- | :--- | :--- |
| `mobaxtauri-data.json` | `persistence.rs` | App data document (schema v6), pretty JSON |
| `mobaxtauri-data.json.backup` | legacy/fallback | Only read as a fallback when the main file is missing; removed after a successful save |
| `mobaxtauri-v3.hold` | `credentials.rs` | Stronghold credential vault |
| `vault-key.json` | `vault_key.rs` | Master-password fallback key derivation parameters (salt, Argon2 params) |
| `known_hosts.json` | `known_hosts.rs` | Trusted host-key entries |
| `ssh_keys.json`, `keys/` | `ssh_keys.rs` | Key metadata and managed private key files |
| `command-history.json` | `command_history.rs` | Command history and capture settings |
| `startup-state.json` | `startup.rs` | Startup beacon for the current launch |
| `logs/session-logs/*.log` | `session_log.rs` | Opt-in plain-text session logs |
| `sessions.bin` | legacy `tauri-plugin-store` | Read only when `load_app_data` returns `None` |

The application log directory is separate (see [Startup, logging, and diagnostics](diagnostics-startup.md)) and holds `MobaXTauri*.log` files plus exported support reports.

## App data document (schema v6)

```json
{
  "schemaVersion": 6,
  "sessions": [],
  "folders": [],
  "snippets": [],
  "workspaces": [],
  "connectionHistory": [],
  "lastWorkspace": null
}
```

`AppDataDocument` in `persistence.rs` stores rows as `serde_json::Value`:

- `sessions` — frontend `Session` objects. The frontend excludes the built-in local/quick/ephemeral sessions from persistence and omits `configId`; the backend strips transient fields before writing.
- `folders` — `{ id, name, isCollapsed }`.
- `snippets` — `{ id, name, command }`.
- `workspaces` — `{ id, name, configIds, activeIndex, paneIndices, activePaneIndex, paneLayout, paneSplitRatios, savedAt }`.
- `connectionHistory` — recent connection attempts; capped at 200 entries by the frontend store.
- `lastWorkspace` — the continuously updated live layout snapshot used by **Reopen last workspace on launch**.

### Load, migrate, validate

`PersistenceService::load`:

1. Reads `mobaxtauri-data.json`; if it does not exist, falls back to `.json.backup`.
2. Migrates older schemas.
3. Validates that the document is schema version 6; unknown future versions are rejected.

Migrations in `persistence.rs`:

| Version | Change |
| :--- | :--- |
| 1 → 2 | Workspace `sessionIds` → `configIds`; `activeSessionId` → `activeIndex` index |
| 2 → 3 | Add `paneIndices`, `activePaneIndex`, `paneLayout: "columns"` |
| 3 → 4 | Add `paneSplitRatios: { columnRatio: 0.5, rowRatio: 0.5 }` |
| 4 → 5 | Schema bump; `last_workspace` field added with default |
| 5 → 6 | Add workspace `savedAt` (derived from `workspace-<epoch ms>` IDs when present) |

On the frontend, `useSessionStore.initialize` loads data and migrates any legacy plaintext `password` fields found in sessions into the vault best-effort, then re-saves without them.

### Save and atomic writes

`save_app_data`:

1. Acquires `PersistenceService.write_lock`.
2. Forces `schemaVersion` to 6.
3. Strips transient session fields: `password`, `status`, `error`, `lastActivity`, `health`, `healthHistory`, `hasBell`.
4. Serializes pretty JSON, writes `mobaxtauri-data.json.tmp`, renames it over the target, and removes a stale `.json.backup`; on rename failure the temp file is removed and the existing file stays intact.

The frontend schedules saves with a 300 ms debounce and flushes pending saves when the window becomes hidden and before selective exports.

### Backup formats and import

- **Selective export** (`export_app_data_backup` → `build_backup_export`): `{ "version": 1, "app": "mobaxtauri", "exportedAt", "sessions", "folders" }`. A session export includes its parent folder; a folder export includes its member sessions. Transient fields are stripped from sessions. Returns the exported session count or an error when nothing matches.
- **Full export** (frontend `useExportImport`): same envelope plus `snippets`, excluding the built-in `local` session. It copies current in-memory session objects after removing status/error/last-activity fields, so review exports for any in-memory-only password.
- **Import** validates `app === "mobaxtauri"`, then offers merge (dedupe by IDs and `host + user + port`) or replace (keeps the local session, imported sessions become disconnected, workspaces and connection history untouched).

## Credential vault

`CredentialService` wraps `iota_stronghold::Stronghold` stored at `mobaxtauri-v3.hold` with client name `mobaxtauri_client`.

### Key resolution (`vault_key.rs`)

1. If `vault-key.json` exists, master-password mode wins: read the salt and parameters, derive a 32-byte key with Argon2id (`m_cost = 19_456` KiB, `t_cost = 2`, `p_cost = 1`, version `0x13`). A missing password returns the sentinel `VAULT MASTER PASSWORD REQUIRED`.
2. Otherwise read the 32-byte key (stored as hex) from the OS keychain using service `com.dn201.mobaxtauri`, account `vault-key`.
3. If the keychain is reachable but has no entry, generate 32 random bytes, store them, and use that key.
4. If the keychain is unavailable and no vault file exists yet, require a non-empty master password, generate a random 16-byte salt, derive the key, and write `vault-key.json`.
5. If the keychain is unavailable but a vault file already exists, return an error instructing the user to restore the keychain instead of re-keying.

Failures are not cached, so retrying with a master password works. Unlocking an existing vault with the wrong key fails explicitly and never creates a new vault over it.

### Lock and unlock behavior

- `credential_unlock` is a no-op when the vault is already open. Creation is only allowed when no vault file exists.
- `credential_lock` drops the Stronghold handle and zeroizes the cached key buffer; open SSH sessions are unaffected.
- Credential operations auto-unlock with no master password when possible; otherwise the frontend's `useCredentialStore` prompts for a master password with a 120 s timeout and detects the `VAULT MASTER PASSWORD REQUIRED` sentinel.
- Idle auto-lock is a frontend hook (`useIdleLock`) using `vault-auto-lock-minutes` (default 15; options 0/5/15/30/60, 0 = never), activity events, and visibility changes. It calls `credential_lock` when idle.
- `ssh_connect` with `useSavedCredential` treats a master-password-required state as "no credential" so the terminal can prompt for a password.

## Trusted hosts store

`known_hosts.json` is a JSON array of `{ host, port, keyType, fingerprint, firstSeen }` (serde also accepts `key_type` / `first_seen`).

- Fingerprints use the `SHA256:<base64>` format; `firstSeen` is Unix seconds.
- Resolution: any stored fingerprint match for `host:port` accepts; otherwise a stored different key for the host is a mismatch; no stored entry is unknown.
- Trusting a host replaces all entries for that `host:port` with the new entry.
- Import validates non-empty host and key type and a `SHA256:` fingerprint prefix, skips duplicates, and persists valid entries; a corrupt existing store logs a warning and starts empty (never trusts silently).

## Command history store

`command-history.json` (schema 1) contains `{ schemaVersion, enabled, skipSensitive, entries }` with defaults `enabled: false`, `skipSensitive: true`.

- Unpinned entries are capped at 2,000 (oldest pruned by timestamp); pinned entries are never pruned. Commands longer than 4,000 characters are dropped.
- `looks_sensitive` matches password/token/secret flags, credential-style `KEY=VALUE` assignments, `sshpass -p`, and `curl -u user:pass`; a match skips the entire command rather than redacting it.
- Writes use a temp file and rename under the service mutex. Unsupported schema versions or corrupt files start empty with a warning.

## Session logs and recordings

- Session logs live under `logs/session-logs/<unix_nanos>-<sanitized session id>.log`; retention keeps the newest 30 files and at most 50 MiB total, pruning when a new log starts.
- Terminal recordings are not persisted by Rust; the frontend captures xterm lines and `export_terminal_recording` renders an SVG with the last 1,000 lines and 160 columns.
