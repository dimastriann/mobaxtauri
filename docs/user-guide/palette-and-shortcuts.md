# Command palette and shortcuts

The command palette puts sessions, workspaces, snippets, settings, and app actions behind one search box. Keyboard shortcuts can be remapped in Settings.

![Command palette searching demo sessions, snippets, settings, and actions](../assets/screenshots/command-palette.png)

## Command palette

Press `Ctrl+K` to open or close the command palette. The search box accepts multiple whitespace-separated terms; every term must match.

### Results

| Category | Items |
| :--- | :--- |
| **Sessions** | Every saved/open session with name, host or `Local terminal` detail, and notes; selecting one opens and activates it |
| **Workspaces** | Saved workspaces with tab-label summaries and missing-profile counts; selecting one restores it |
| **Snippets** | Shown when there is an active session; selecting one runs the snippet in that session |
| **Actions** | **Open command history**, **Open workspace library**, **Save current workspace**, **Open Settings**, **New Session**, **Show Dashboard**, **Show Terminals** |
| **Settings** | The **Open Settings** action appears under the Settings category |

Use the arrow keys to move through results and `Enter` to run the selected item; hover or click also selects. `Esc` closes the palette. The palette shows **No commands found** when nothing matches.

## Default keyboard shortcuts

![Keyboard shortcut settings including the workspace library shortcut](../assets/screenshots/setting-shortcut.png)

| Action | Default binding |
| :--- | :--- |
| New session | `Ctrl+Shift+N` |
| Close active tab | `Ctrl+W` |
| Next tab | `Ctrl+Tab` |
| Previous tab | `Ctrl+Shift+Tab` |
| Search sessions | `Ctrl+Shift+F` |
| Command palette | `Ctrl+K` |
| Open settings | `Ctrl+,` |
| Workspace library | `Ctrl+Shift+O` |
| Command history | `Ctrl+Shift+R` |

### Other shortcuts in the app

| Context | Shortcut | Action |
| :--- | :--- | :--- |
| Terminal | `Ctrl+F` | Open terminal search; `Enter` next match, `Esc` close |
| Remote editor | `Ctrl/Cmd+S` | Save file |
| Remote editor | `Tab` | Insert two spaces |
| Command history palette | `Enter` | Paste command into the active terminal |
| Command history palette | `Ctrl/Cmd+Enter` | Paste and run command |
| Sidebar session row | `Enter` | Open session |
| Sidebar session row | `Space` | Toggle multi-select |
| Sidebar search / multi-select | `Esc` | Clear search or selection |
| Tab strip | Left/Right/Home/End | Move focus between tabs |
| Disconnected terminal | `r` / `R` | Reconnect |
| Disconnected terminal | `q` / `Q` | Close tab |
| Local shell exited | `R` / `Q` | Start a new shell / close tab |

## Remap shortcuts

Open **Settings → Shortcuts**:

1. Click the shortcut row to start recording; it shows **Press keys?**.
2. Press the new key combination. It saves immediately.
3. Press `Esc` or leave the field to cancel recording.
4. Select **Reset** to restore all defaults.

Keyboard shortcuts are stored in the webview's local storage, so **Clear webview data** in **Settings → About** resets them along with other interface preferences. The default bindings use `Ctrl`; when recording on macOS, `Cmd` is stored as `Meta`. Duplicate bindings are highlighted and a warning explains that only the first matching action runs.

## Snippets

Snippets (also called **Quick Command Presets**) are reusable commands that run in the active terminal:

- Add from the **Snippets** sidebar panel → **New Snippet**, or from **Settings → Commands**.
- Enter a **Preset name** and **Command**, then select **Add**.
- Select a snippet in the sidebar or palette to send its command to the active SSH or local terminal.
- Delete snippets from the row's delete button in **Settings → Commands** or the sidebar context menu.

### Parameterized snippets

Enable **Use parameters** when adding or editing a snippet. For example, save `printf '%s\n' "{{path}}" "{{path}}"` for a POSIX shell. Both occurrences use the same value.

Names start with an ASCII letter or underscore and may also contain digits. Enter a nonblank value for each name. Values replace placeholders literally in one pass. Supply quoting appropriate to your shell and review the expanded command before running it.

Select the snippet in the sidebar or palette. Check the session name, connection type and **Command preview**, then choose **Run**. If the target changes, closes or disconnects, reopen the snippet to select a new target. **Cancel** and Escape dismiss the dialog.

The app clears parameter values when the dialog closes. Executed commands can appear in history and session logs. Avoid entering secrets.

Full application backups include the template and its parameter setting. Older snippets run directly, even when their text contains double braces. OpenSSH and MobaXterm imports leave snippets unchanged.
