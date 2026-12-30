# Terminal and sessions

The terminal is the core workspace in MobaXTauri. Open SSH tabs, split the view into up to four panes, detach a session to its own window, search output, record a transcript, or run the same input across panes.

## Tabs

![SSH terminal displaying remote operating-system information](../assets/screenshots/terminal.png)

Each terminal tab shows an ordinal, a status dot (green connected, orange connecting, red error, gray otherwise), the session name, and optional bell and pop-out icons. Hovering shows the target `user@host:port`.

- **Open a tab**: connect a saved profile, use Quick Connect, open a local terminal, or double-click empty tab-bar space to open **New SSH Session**.
- **Close a tab**: click `×`, middle-click the tab, or press `Ctrl+W`. Closing a connected SSH session asks for confirmation because it disconnects the session. Saved profiles remain in the sidebar; local tabs close immediately.
- **Switch tabs**: click a tab or use `Ctrl+Tab` / `Ctrl+Shift+Tab`.
- **Repeated instances**: opening the same profile again shows `name (2)`, `name (3)`, and so on.
- **Multi-select tabs**: `Ctrl/Cmd+click` marks tabs; the toolbar shows the count and actions to move selected tabs left/right or close them together. Closing selected tabs confirms if any selected SSH tab is connected.
- **Keyboard tab navigation**: when focus is in the tab strip, use Arrow Left/Right (wrapping), Home/End, and Delete to close the focused tab.
- **Drag tabs**: drag a tab onto another pane to move or swap it there; the tab strip mirrors the pane order.

Bell flashes: terminal output that triggers the bell flashes the terminal border orange for a short time and marks the tab with a bell icon when the tab is not active.

## Split layouts

The tab bar has three layout buttons:

| Button | Layout | Requires |
| :--- | :--- | :--- |
| **Split panes side by side** | Two columns | At least 2 open tabs |
| **Split panes top and bottom** | Two rows | At least 2 open tabs |
| **Four-pane grid** | 2×2 grid | At least 4 open tabs |

Selecting the active layout button again returns to a single pane. Each layout assigns open tabs to panes in order and keeps other tabs alive but hidden; use the tab strip to reach them.

![Two terminal sessions displayed side by side](../assets/screenshots/split-terminal.png)

- Drag the dividers between panes to resize; ratios are clamped between 15% and 85% and default to 50/50.
- Dragging a tab onto a pane swaps a pane-assigned tab or lets the dragged tab take over an empty slot and displace the previous tab to the hidden strip.
- Split ratios and pane assignments are stored in saved workspaces and in the live snapshot used by **Reopen last workspace on launch**.

## Broadcast input

The megaphone button (**Broadcast input to visible panes**) sends keystrokes from the focused pane to every visible, connected SSH pane. It becomes available when at least two panes are open and turns off automatically if the layout drops below two panes.

- Local terminals and hidden tabs are excluded.
- Password and passphrase prompts never enter the broadcast path.
- Send errors are logged without interrupting the focused pane.

## Pop-out windows

Hover a connected SSH tab to reveal the pop-out icon (**Pop out to its own window**). The session moves to a separate window while staying connected in the Rust backend.

- The pop-out window remembers its size and position per saved profile. It has a **Dock back** button to return to the main window without reconnecting.
- Closing the pop-out window disconnects the session.
- Because the pop-out runs a separate webview with its own memory, a password that was only kept in memory is not available there; a dropped session falls back to the normal password prompt or saved vault credential.

## Terminal links

Printed HTTP(S) URLs and OSC 8 hyperlinks in SSH and local terminals are detected without modifying the shell output.

- Hover a link to see a tooltip with the **actual destination URI** and the **Ctrl/Cmd+click to open** hint. For OSC 8 links, the visible label is not trusted; the tooltip always shows the real target.
- **Ctrl/Cmd+left-click** opens the link in your default browser. A plain click keeps normal terminal selection behavior.
- Only absolute `http://` and `https://` links with a host are supported. Links with embedded credentials, local file paths, `file:`, `mailto:`, `javascript:`, and other schemes are rejected.
- Opening goes through MobaXTauri's validated external-opener path. Raw URLs are not written to the application log.

## Terminal search

Press `Ctrl+F` or `Ctrl/Cmd+F` inside a terminal to open the search bar in the upper-right corner.

- Type to search incrementally. Matches are highlighted and the status shows the current position out of the total, such as `2 of 7`, or **No results**.
- `Enter` jumps to the next match and `Shift+Enter` to the previous match; **Previous** and **Next** do the same.
- `Esc` or **Close** closes the search bar and clears highlights. `Ctrl+Shift+F` remains the session-search shortcut.

## Right-click actions

Right-click inside a terminal (not on a search field) to open the terminal menu:

- **Open link** and **Copy link** appear when the pointer is over a supported HTTP(S) or OSC 8 link. Open uses the same validated external-opener path as Ctrl/Cmd+click.
- **Copy selection** appears when text is selected and copies the exact selected terminal text.
- **Paste** reads the clipboard and sends it through the terminal input path, so password-mode and connection guards still apply.
- **Select all** selects the entire terminal buffer.
- Press `Esc` or click outside the menu to dismiss it.

## Recording and export

A small draggable pill in the top-left of each terminal controls recording:

1. Select **Start terminal recording** to begin capturing output from that point. A red **REC** indicator appears.
2. Select **Stop and export recording** to open a save dialog. The default filename is `<session-name>-recording.svg`.
3. The app writes a self-contained SVG transcript: the last 1,000 lines, up to 160 columns per line, with ANSI escapes removed.

Cancelling the save dialog loses the recording because recording stops before the dialog opens.

## Auto-reconnect

Dropped SSH sessions reconnect automatically by default when they can reconnect without prompting (SSH agent, private key, in-memory password, or a saved vault credential).

- Configure it in **Settings → SSH** with **Auto-reconnect dropped sessions** and **Maximum reconnect delay** (default 30 seconds; backoff starts at 1 second and doubles each attempt up to the limit).
- While waiting, the terminal shows the countdown and **Press any key to cancel auto-reconnect.** Pressing any key cancels the timer.
- Manual controls in the disconnected banner: `r` or `R` reconnects, `q` or `Q` closes the tab.
- Auto-reconnect does not run for local terminals, sessions closed by the idle timeout, sessions without directly usable credentials, or while the network is offline.
- When the browser reports the network is offline, MobaXTauri disconnects SSH sessions, shows a waiting notice, and reconnects once when the network returns.
- Auto-reconnect is disabled in safe mode and for tabs restored from a workspace, which open disconnected and wait for `r` or a password prompt.

## Idle session close

In **Settings → SSH → Close idle sessions after**, choose Off (default), 15, 30, or 60 minutes. SSH sessions with no keystrokes and no output for the chosen time are disconnected. Idle-closed sessions deliberately do not auto-reconnect.

## Health monitoring

The health bar in the active connected SSH session pane shows CPU, RAM, swap, and disk usage. Data is collected on the remote host with Linux-oriented commands (`/proc/stat`, `free`, `df`).

- Set **Health Monitor Interval** to Off, 2, 5 (default), 15, or 60 seconds in **Settings → SSH**.
- Hiding the health bar slows polling to at least 15 seconds.
- If the last sample is older than about 15 seconds the bar marks it **stale**.
- Click the bar to expand used/total memory values and disk percentage.

## Session logs

Session logging is opt-in per saved profile with **Log session output to a plain-text file** in the New/Edit Session dialog.

- Logs are written under the app data `logs/session-logs` folder with ANSI escapes and control characters stripped.
- Every session with logging enabled gets a new log file.
- Retention keeps the newest 30 files and at most 50 MB in total.
- Manage logs in **Settings → SSH → Session Logs**: **Open folder**, **Clear logs**, and a file count/size summary.
- The warning matters: logs record everything printed, including anything you type. Treat log files as sensitive.

## Terminal appearance

Terminal styling lives in **Settings → Terminal**:

- **Color Theme** — Match app appearance (default) or a named scheme: MobaXTauri Dark/Light, Dracula, Nord, Solarized Dark/Light, Gruvbox Dark, One Dark, Monokai.
- **Font Size**, **Line Height**, **Weight**, and **Font Family** — saved preferences applied live to open terminals.
- **Scrollback Lines** — 1,000 to 200,000 (default 10,000); applies to new terminal sessions.
- **Local terminal shell** — default local profile, see [Local terminals](local-terminals.md).

**Settings → Appearance** also controls app skins, appearance mode, interface density, status bar visibility, reduced motion, and **Sync terminal skin with app theme**.
