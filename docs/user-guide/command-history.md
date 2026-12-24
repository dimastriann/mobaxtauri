# Command history

![Command history palette with demo commands, scopes, and shell integration settings](../assets/screenshots/command-history.png)

MobaXTauri can record commands you run in SSH and local terminals, then let you search, pin, paste, and re-run them from a dedicated palette. Recording is **off by default** and stored locally in plain text.

## Enable command history

Enable capture in either place:

- **Settings → History → Command History** → **Capture command history**
- Open the **Command history** palette (`Ctrl+Shift+R` or command palette) and select **Enable command history** on the disabled screen

Two related options live in **Settings → History**:

- **Skip sensitive-looking commands** — on by default. Skips commands that look like they contain credentials.
- **Clear command history** — deletes all stored entries after confirmation.

## What gets captured

- Capturing works in SSH and local terminal tabs.
- The app records a command when you press `Enter` using a universal fallback that reads the terminal buffer, bounded by prompt and cursor position.
- Password and passphrase prompt input is never captured; alternate-screen programs (for example `less` or `top`), cancelled input (`Ctrl+C`), clear-screen (`Ctrl+L`), and reverse history search are skipped.
- With optional shell integration enabled, shells send explicit command boundaries plus the exit code and working directory through OSC markers instead of the fallback.
- Commands longer than 4,000 characters and empty commands are dropped.

### Sensitive-command filter

The default sensitive filter skips a whole command (it does not redact it) when it matches patterns such as:

- Flags like `--password`, `--token`, `--secret`, `--api-key`, `--access-key`, `--private-key`
- Assignments such as `PASSWORD=...`, `TOKEN=...`, `API_KEY=...`, `SECRET_KEY=...`, or keys ending in `_password`, `_token`, `_secret`, `_api_key`, or `_access_key`
- `sshpass ... -p...`
- `curl` with `-u user:pass` or `--user=user:pass`

The filter is a heuristic: when in doubt, keep the filter on and clear history before sharing logs or machines.

## Storage and retention

- Command history is stored in `command-history.json` in the app data directory as plain text, not encrypted.
- Up to 2,000 unpinned entries are kept; older unpinned entries are pruned automatically. Pinned entries are never pruned.
- Clearing history deletes all entries immediately and cannot be undone.
- Search history, saved command sessions, and exit codes remain on the local machine; nothing is uploaded.

## Command history palette

Open with `Ctrl+Shift+R`, or from the command palette → **Open command history**.

| Control | Behavior |
| :--- | :--- |
| Search | Matches all whitespace-separated terms across command text, session name, and working directory |
| **All** / **This session** / **Pinned** | Scope filters; **This session** uses the active session's saved profile |
| Row badges | Session name, working directory, exit code (`exit 0` green, others red), relative time, pinned star |
| Pin / unpin | Keeps an entry out of retention pruning |
| Delete | Removes one entry |
| `Enter` / click | Pastes the command into the active terminal without running it |
| `Ctrl/Cmd+Enter` | Pastes and runs the command |
| **Clear all** | Deletes all stored entries after confirmation |

Paste and run actions require a connected terminal that is not showing a password, passphrase, or disconnected prompt. Otherwise the palette footer explains that no connected terminal can accept the command.

## Shell integration snippets

The universal fallback works without modifying your shell, but optional shell integration reports exact command text, exit codes, and working directories.

In **Settings → History → Shell integration**, choose **Bash** (`~/.bashrc`), **Zsh** (`~/.zshrc`), or **PowerShell** (`$PROFILE`), copy the snippet, and add it to that profile. The snippets use OSC 133/633/7 markers and guarded initialization so sourcing the file repeatedly is safe. The integration is optional; leave it off if you cannot modify the remote shell configuration.
