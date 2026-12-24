# Workspaces

Workspaces save a terminal layout — open tabs, split arrangement, pane assignments, and split ratios — so you can reopen a working set later.

![Workspace library drawer with previews, layout chips, and restore actions](../assets/screenshots/workspace-library.png)

## Open the workspace library

- Select the workspace layers icon in the title bar.
- Select **WORKSPACES** in the sidebar, or its save icon to capture the current layout immediately.
- Press `Ctrl+Shift+O`.
- Use the command palette → **Open workspace library** or **Save current workspace**.

The drawer shows **Workspaces**, the subtitle **Saved layouts with live tab previews**, a **Save current layout** button, and a search box that matches workspace names and tab labels.

## Save a workspace

1. Arrange the tabs and panes you want to keep.
2. Select **Save current layout** (or the sidebar save icon).
3. Enter a **Workspace Name** and confirm.

A workspace snapshot stores:

- Each open tab mapped to its saved profile configuration (extra instances collapse to the same profile, preserving duplicates for multi-instance layouts)
- The active tab, pane assignments, active pane, and normalized layout (four panes become a grid; two rows become rows; otherwise columns)
- Column and row split ratios
- A saved timestamp

Saving with no open tabs does nothing. Workspaces are stored locally in app data; they are not included in full backup export or selective session/folder export.

## Workspace cards

Each card shows:

- A mini pane preview grid with the active pane highlighted
- Workspace name and a relative saved time with an absolute timestamp tooltip
- Tab labels joined with `·`
- Layout chip (**Columns**, **Rows**, or **Grid**) and pane count
- A red **missing profile** chip when referenced profiles were deleted, with the missing names in the tooltip

Cards are sorted newest first.

## Restore a workspace

Select **Restore** on a card:

1. If any referenced profile no longer exists, confirm **Restore this workspace without the missing profiles** to skip those tabs.
2. Current open tabs are closed, disconnecting any live SSH sessions.
3. Saved tabs are recreated as **disconnected** sessions and the Terminals view opens. Press `r` in a tab (or provide a password when prompted) to connect it.

Restored tabs deliberately do not auto-connect.

## Rename, duplicate, and delete

| Action | Behavior |
| :--- | :--- |
| Rename | Prompts for a new name |
| Duplicate | Copies the layout with the name `{name} (copy)` |
| Delete | Confirms, then removes only the workspace |

## Reopen the last workspace on launch

Enable **Settings → Startup → Reopen last workspace on launch** (off by default). MobaXTauri continuously records the live tab and pane layout and restores it on the next launch as disconnected tabs. This is separate from named workspaces and does not appear in the library.

If the saved layout has missing profiles or the app is in safe mode, restored tabs stay disconnected until you connect them manually.
