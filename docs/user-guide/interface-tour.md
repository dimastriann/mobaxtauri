# Interface tour

MobaXTauri uses a single window with a title bar, a narrow navigation rail, and persistent views for the dashboard, terminals, and files.

![MobaXTauri dashboard with quick connect, folders, and recent connections](../assets/screenshots/dashboard-current.png)

## Title bar

| Control | Purpose |
| :--- | :--- |
| Brand and version pill | Shows the app name and current version |
| **Local** menu | Opens a local terminal profile: Automatic, PowerShell, cmd, Git Bash, WSL, or a custom shell, plus **New SSH session…** |
| Workspace library button | Opens the Workspaces drawer |
| **Quick Connect** field | Connect with `user@host` or `user@host:port`; right-click for Cut, Copy, Paste, and Select All; suggestions come from saved profiles |
| Shutdown all active sessions | Confirms, then disconnects all SSH tabs and resets the tab strip to the local terminal |
| Light/dark toggle | Switches the current color mode |

## Navigation rail

The left rail switches views:

- **Dashboard**
- **Terminals**
- **Files**
- **Settings** at the bottom

Dashboard, Terminals, and Files stay mounted while hidden, so terminal sessions and command history capture keep running when you switch views.

## Dashboard

The Dashboard combines:

- A quick-connect box with **Connect** and **Clear** controls, suggestion chips, and a **Suggestions** / input history list
- **Folders** cards with session counts and connected/idle summaries; selecting a folder filters the session list
- **Recent & Favorites** cards for saved sessions, with connection status and notes
- Summary tiles for **Total Hosts**, **Active Sessions**, **Saved Snippets**, and **Saved Workspaces**
- A **Recent connections** list populated from the connection history

## Terminals view

![SSH terminal showing remote operating-system information](../assets/screenshots/terminal.png)

The Terminals view contains:

- **Sidebar** — collapsible and resizable (drag the right edge). Its panels are **Sessions**, **SFTP**, **Snippets**, and **Tunnels**. With a narrow sidebar the panel labels collapse to icons with tooltips.
- **Tab bar** — open session tabs, split-layout controls, broadcast input, tab multi-select actions, and a `+` button. Double-click empty tab-bar space to create a session.
- **Terminal area** — one to four panes showing Xterm.js terminals. Draggable dividers resize split panes.
- **Health bar** — appears inside the active connected SSH session's pane when health data is available.
- **Status bar** — spans the bottom of the window when **Show bottom status bar** is enabled.

![Two terminal sessions displayed side by side](../assets/screenshots/split-terminal.png)

## Files view

![SFTP explorer in the sidebar](../assets/screenshots/sftp-explorer.png)

The **Files** view is a full-width dual-pane workspace:

- **Local** pane for local filesystem operations
- **Remote** pane for SFTP operations over an active SSH session
- Header controls for choosing the SSH session, starting **Directory Sync**, and closing the modal
- A transfer queue strip at the top when transfers exist

The **SFTP** sidebar panel offers the same remote operations in a compact explorer for the active session.

## Status bar

The bottom status bar shows:

- The active session name, status dot, and `user@host:port` target (or **Local Terminal**)
- Current view name or `{count} panes` while split
- WebView2 version on wide windows
- Health chip with CPU and RAM percentages when the active session reports health
- Connected SSH session count, or **No active session**

Hide it in **Settings → Appearance → Show bottom status bar**.

## Settings dialog

![Appearance settings with selectable app skins](../assets/screenshots/settings-appearance.png)

Settings opens as a large dialog with a search box that filters navigation tabs. Tabs are grouped into:

| Group | Tabs |
| :--- | :--- |
| Interface | Appearance, Terminal, Startup |
| Connections | SSH, Keys |
| Workflow | Shortcuts, Commands, History |
| App | About |

Every change saves automatically. The footer reminds you that settings are saved automatically and provides **Done**. See [Settings reference](settings-reference.md) for every option.

## Health bar

The health bar appears in the active connected SSH session pane when the session reports health data. It displays CPU, RAM, swap, and disk percentages with color thresholds, a recent CPU sparkline, and a **stale** marker when the last sample is older than about 15 seconds. Click it to expand exact memory and disk values.

Health collection is Linux-focused: it reads `/proc/stat`, `free`, and `df` on the remote host. Adjust or disable monitoring in **Settings → SSH → Health Monitor Interval**.
