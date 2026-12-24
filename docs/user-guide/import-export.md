# Import and export

MobaXTauri can back up and restore session profiles, export individual sessions or folders, import OpenSSH client configuration, and import MobaXterm bookmarks.

## Full backup export

Select the export icon in the sidebar (**Export Bookmarks**). The app writes a JSON file with:

```json
{
  "version": 1,
  "app": "mobaxtauri",
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "sessions": [],
  "folders": [],
  "snippets": []
}
```

- The built-in `local` session is excluded.
- Workspaces, connection history, and the last-workspace snapshot are not included.
- The full export copies the current in-memory session records (minus status, errors, and last-activity data). Saved passwords normally live only in the encrypted vault, but if you entered a password for a session with password saving turned off, **avoid full backup export while that session is open** or review the JSON before sharing.
- Treat backups as sensitive: they contain hostnames, usernames, notes, and folder structure.

## Selective session or folder export

Right-click a saved session or folder and choose **Export Session** or **Export Folder**. The backend reads the persisted app data and writes the same backup shape with:

- For a session: the session plus its parent folder if it has one
- For a folder: the folder plus all member sessions

Transient session fields (`password`, `status`, `error`, `lastActivity`, `health`, `healthHistory`, `hasBell`) are stripped. The default filename is `<sanitized-name>-session.json` or `-folder.json`. Only saved profiles can be exported; quick-connect and ephemeral local sessions are not persisted.

## Import a MobaXTauri backup

Select the import icon in the sidebar and choose **Import MobaXTauri Backup (JSON)**.

1. Pick a JSON backup file. Files must contain `"app": "mobaxtauri"` or the import fails with **Invalid backup file format.**
2. Choose the import mode in the confirmation dialog:
   - **Yes** — merge imported items with your existing data
   - **No** — replace folders and sessions (the built-in local session is kept)
3. Select **OK**.

Merge rules:

- Folders are added only when both the folder ID and name are new.
- Sessions are added only when the ID and the `host + user + port` combination are new.
- Snippets are added only when the ID and name are new.
- Existing workspaces and connection history are always preserved.

Replace mode replaces folders and snippets, keeps the built-in local session, adds imported non-local sessions as disconnected, and leaves workspaces and connection history untouched.

## Import OpenSSH config

Sidebar import menu → **Import SSH Config File**. The parser reads `Host` blocks and supports:

| Directive | Used as |
| :--- | :--- |
| `Host <alias>` | Session name |
| `HostName` | Remote host |
| `User` | Username |
| `Port` | Port (default 22) |
| `IdentityFile` | Private key path |

Blank lines and `#` comments are ignored. Blocks missing a host or user are skipped. Wildcard hosts, `Include`, `ProxyJump`, and other directives are not parsed. Imported sessions are deduplicated against existing sessions by `host + user + port`.

## Import MobaXterm bookmarks

Sidebar import menu → **Import MobaXterm Bookmarks** and choose a MobaXterm `.ini` file.

- `[Bookmarks]` entries become uncategorized sessions.
- `[Bookmarks_<FolderName>]` sections create or reuse a folder with that name.
- `#109#...` bookmark values are parsed for host, port, and user; the bookmark key becomes the session name.
- `SubRep` and `imgnum` keys are skipped.
- Sessions are deduplicated by `host + user + port`.

Messages report how many sessions were imported, that all hosts already exist, or that the file contained no valid SSH bookmarks.

## Export limitations

- Password vault contents are stored separately and are not exported.
- OpenSSH config export and MobaXterm export are not provided; only imports are available.
- Backups do not include app preferences, keyboard shortcuts, trusted hosts, SSH keys, or command history. Trusted hosts have their own export/import controls in **Settings → SSH**.
