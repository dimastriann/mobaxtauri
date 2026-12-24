# Saved connections

Saved connections are reusable SSH profiles stored in the local app data store. They can be grouped into folders, tagged, searched, duplicated, exported, and opened multiple times.

![New SSH session dialog with authentication method cards](../assets/screenshots/new-session.png)

## Create and edit profiles

Open **New SSH Session** from any of these entry points:

- `+` in the sidebar or tab bar
- The dashboard's new-session button
- The **Local** menu → **New SSH session…**
- `Ctrl+Shift+N`
- The command palette → **New Session**

Right-click a saved session in the sidebar to open **Edit Session**, **Duplicate Session**, or **Open New Connection**.

### Profile fields

| Field | Notes |
| :--- | :--- |
| **Session Name (Optional)** | Display name; falls back to `user@host` when blank |
| **Folder** | `Uncategorized` or any existing folder |
| **Tag** | None, Production (red), Staging (orange), or Development (green); shown as a colored row border |
| **Remote Host**, **Port**, **Username** | Required connection details; the port defaults to the **Default Port** setting (22) |
| **Authentication** | Password, Private Key, or SSH Agent — see [Authentication and host keys](authentication.md) |
| **Allow keyboard-interactive (MFA) prompts** | On by default; useful for OTP/2FA and servers that reject plain password auth |
| **Jump Host (ProxyJump)** | Optional saved session to reach this host through; connect the jump host first |
| **Startup Command (Optional)** | Runs in the shell after connecting, for example `tmux attach \|\| tmux new` |
| **Log session output to a plain-text file** | Off by default; records everything printed, including what you type |
| **Notes** | Shown in the sidebar tooltip, dashboard card, and command palette results |

The **Password** card includes **Save password in vault** (on by default). When editing a profile that already has a saved password, leaving the password field empty keeps the saved credential; turning the switch off deletes it. **Duplicate Session** creates a copy without copying any saved vault password.

### Saving and connecting

Selecting **Connect** or **Save Changes**:

1. Saves the password to the vault when password saving is on, prompting for a vault master password if the OS keychain key is unavailable.
2. Adds or updates the profile and opens a terminal tab in the connecting state.
3. The terminal performs the actual SSH connection, handles host-key or passphrase prompts, and reports failures.

If a vault save fails for a new session, the dialog reports the error and lets you retry or disable vault saving. During an edit, the profile details are saved and a notice explains that the vault update failed.

## Sidebar sessions list

The **Sessions** panel lists saved profiles, folders, and the fixed **Local Terminal** row at the bottom.

- **Folders** — create with **New Folder**, toggle collapse by clicking the header. Drag a session onto a folder to move it, or onto empty list space to make it uncategorized. Folder context menu: **Rename Folder**, **Delete**, **Export Folder**.
- **Tags** — colored left border on each row.
- **Notes** — full text is shown in the row tooltip.
- **Session context menu** — Edit Session, Open New Connection, Connection diagnostics, Duplicate Session, Tag: Prod/Staging/Dev/None, Export Session, Delete Session.
- **Search** — type in **Search sessions** (or `Ctrl+Shift+F`) to filter by name, host, tag, or notes. Start of the list shows matches; folders expand automatically while searching.
- **Snippets** — see the [Snippets](#snippets-quick-commands) section below.

### Open a saved session

- **Double-click** a row to activate the existing open instance, or open it when it is not open.
- **Ctrl/Cmd+double-click** opens another independent connection from the same profile.
- Extra connections from one profile appear as `name`, `name (2)`, `name (3)`, and so on. They share the profile's saved vault credential.
- Rows are keyboard-focusable; press Enter to open or Space to toggle selection while selecting.

### Multi-select and batch actions

Hover a session row to reveal its checkbox.

- Click the checkbox or use `Ctrl/Cmd+click` to toggle selection; use `Shift+click` to select a range.
- Press `Space` on a focused row to toggle selection, `Escape` to clear it.
- The selection toolbar shows `{count} selected`, **Move to…**, **Delete**, and **Clear**.
- **Move to…** assigns selected sessions to a folder and clears the selection.
- **Delete** confirms once, disconnects any live instances, removes the profiles and their workspace references, and performs a best-effort cleanup of saved vault credentials.

## Multiple connections from one profile

A saved configuration can back several simultaneous sessions. Each instance gets its own session ID (`<configId>::instance-<timestamp>-<random>`) while credentials remain keyed by the profile. A jump-host or ProxyJump profile resolves to a live connected instance of its configuration.

## Quick connect versus saved profiles

| Behavior | Quick Connect | Saved profile |
| :--- | :--- | :--- |
| Persisted | No | Yes |
| Listed in sidebar | No | Yes |
| Credential | Prompt in terminal | Vault, private key, agent, or prompt |
| Startup command, notes, tags, folders | No | Yes |
| Default port | 22 | **Default Port** setting |
| Multiple instances | One tab per connect | Yes, via profile context menu or Ctrl/Cmd+double-click |

## Connection diagnostics

Right-click a saved session and choose **Connection diagnostics** to open the diagnostics dialog for the open instance, or for the profile when it is closed. The dialog shows:

- **Target** (`user@host:port`) and **Connected at**
- **ProxyJump session** when applicable
- Phase timings: **TCP**, **Authentication**, **Shell**, **SFTP**, **Total**
- **Auth attempted** and **Auth used**
- **Server banner**, **Host key type**, **Host key fingerprint**, **SFTP home**

Use **Copy report** to copy a plain-text report or **Save report** to write a `.txt` file. Diagnostics never include passwords or private keys. See the [Technical Guide](../technical/ssh-lifecycle.md#11-connection-diagnostics) for how timings are collected.

## Snippets (Quick Commands)

The **Snippets** sidebar panel stores reusable commands. Select **New Snippet**, enter a **Snippet Name** and **Command**, and click a snippet to send it to the active terminal (SSH or local). Snippets can also be added and deleted in **Settings → Commands**. They are included in full application backups.
