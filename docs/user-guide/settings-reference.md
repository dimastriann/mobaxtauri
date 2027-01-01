# Settings reference

Open Settings from the gear icon in the navigation rail, by pressing `Ctrl+,`, or from the command palette → **Open Settings**. Settings are saved automatically and changes apply immediately unless noted. The search box filters navigation tabs by name (and History keywords); it does not search individual option labels.

## Appearance

![Appearance settings with selectable app skins](../assets/screenshots/settings-appearance.png)

| Option | Default | Notes |
| :--- | :--- | :--- |
| **App theme** | Aurora | Choose **Aurora** (deep navy, mint-to-periwinkle), **Graphite & Amber** (charcoal, amber, teal), or **Nord Frost** (polar slate, frost blue, lavender) |
| **Appearance mode** | System | **System**, **Light**, or **Dark**; System follows the OS preference |
| **Language** | English | English or Bahasa Indonesia; affects UI strings and date formatting |
| **Interface density** | Comfortable | **Comfortable** or **Compact**; changes row height in sidebar, tabs, and tables |
| **Show bottom status bar** | On | Shows active session, view, WebView2 version, health chip, and connected count |
| **Reduce motion** | Off | Minimizes transitions and terminal bell flash |
| **Sync terminal skin with app theme** | On | Prompt and accents follow the selected app skin |
| **Font & size → Configure…** | — | Jumps to the Terminal tab |

## Terminal

| Option | Default | Notes |
| :--- | :--- | :--- |
| **Color Theme** | Match app appearance | Named schemes: MobaXTauri Dark/Light, Dracula, Nord, Solarized Dark/Light, Gruvbox Dark, One Dark, Monokai |
| **Font Size** | 14 px | Range 8–32; applies live |
| **Line Height** | 1.0 | Range 1–2, step 0.1; applies live |
| **Weight** | Normal | Normal or Bold; applies live |
| **Font Family** | `"Cascadia Code", Menlo, "Courier New", monospace` | Applies live |
| **Scrollback Lines** | 10,000 | Range 1,000–200,000; applies to new terminal sessions |
| **Local terminal shell** | Automatic (detect) | Default shell for the built-in Local Terminal tab; applies next time a local shell starts |

Theme and font changes apply immediately; scrollback applies to new sessions.

## Startup

| Option | Default | Notes |
| :--- | :--- | :--- |
| **Reopen last workspace on launch** | Off | Restores tabs and pane layout as disconnected sessions; connect each by pressing `R` |

## SSH

![SSH settings showing reconnect, timeout, transfer, vault, and host controls](../assets/screenshots/settings-ssh.png)

### SSH Defaults

| Option | Default | Notes |
| :--- | :--- | :--- |
| **Health Monitor Interval** | 5 seconds | Off, 2, 5, 15, or 60 seconds. Choosing Off applies for the current launch; startup re-applies only non-zero stored values |
| **Close idle sessions after** | Off | Off, 15, 30, or 60 minutes idle; disconnects SSH sessions with no keystrokes and no output and does not auto-reconnect |
| **Default Port** | 22 | Range 1–65535; used by saved session forms, not Quick Connect |
| **Connection Timeout** | 15 seconds | Range 5–120 seconds |
| **Auto-reconnect dropped sessions** | On | Retries when credentials are available without a prompt |
| **Maximum reconnect delay** | 30 seconds | Range accepted 1–300; backoff starts at 1 second and doubles up to this limit |
| **Concurrent transfers** | 3 | 1 to 4; extra transfers wait in the queue |
| **Bandwidth limit (KB/s)** | 0 | 0 = unlimited; caps combined transfer speed across all sessions; max 102400 |

### Credential Vault

| Option | Default | Notes |
| :--- | :--- | :--- |
| **Auto-lock after** | 15 minutes | Never, 5, 15, 30, or 60 minutes without keyboard or mouse activity; locking does not disconnect open sessions |
| Status | — | Shows **Vault is unlocked** or **Vault is locked** |
| **Lock vault now** | — | Locks the vault immediately and zeroizes the cached key |

### Trusted Hosts

Lists accepted host keys with `host:port`, key type, fingerprint, and first-seen date.

- **Export** / **Import** trust backups as JSON. Importing warns that every host key in the backup becomes trusted, merges valid entries, and skips duplicates.
- Remove a host (trash button) to require verification again; removal confirms once and deletes all keys for that `host:port`.

### Session Logs

Manage opt-in plain-text session logs.

- Shows `{count} log file(s), {size}` and a loading/empty/error state
- **Open folder** opens the session-logs directory
- **Clear logs** deletes all files after confirmation

Retention keeps the newest 30 files and at most 50 MB. Enable logging per profile in the New/Edit Session dialog.

## Keys

See [SSH keys](ssh-keys.md) for the key manager: generate, register, copy public keys, deploy to `authorized_keys`, export, and remove.

## Shortcuts

See [Command palette and shortcuts](palette-and-shortcuts.md) for the default table, remapping workflow, duplicate warning, and **Reset**.

## Commands

Manage **Quick Command Presets** (snippets): list existing presets, add a preset with **Preset name** and **Command** (both required), and delete presets. Enable **Use parameters** to prompt for values before running a command. Edit a preset from the sidebar **Snippets** context menu.

## History

![History settings with command capture, sensitive-command filter, and shell integration](../assets/screenshots/settings-history.png)

- **Command History** — **Capture command history** (off by default), **Skip sensitive-looking commands** (on by default), **Clear command history**, and the **Shell integration** card with Bash/Zsh/PowerShell snippets and **Copy snippet**.
- **Connection History** — recent connection attempts and disconnects with session name, status, timestamp, host, and optional error. Select **Clear** to remove the stored activity.

See [Command history](command-history.md) for capture, storage, retention, and privacy details.

## About

| Control | Behavior |
| :--- | :--- |
| Version | Shows the current app version |
| **Open logs folder** | Opens the application log directory |
| **Export diagnostics** | Writes `diagnostics-report-<timestamp>.txt` to the log directory and shows the saved path |
| **Clear webview data** | Confirms, then clears cached webview data and local storage (themes, shortcuts, sort order, quick-connect history, and other interface preferences); saved sessions, vault, keys, and logs are unaffected |

The diagnostics report contains versions, safe mode state, data and log directories, startup beacon state, and redacted log tails (lines mentioning password, passphrase, private key, or secret are dropped). Review the report before sharing it publicly.
