# Files and SFTP

MobaXTauri provides two ways to work with remote files over SFTP:

- The **SFTP** sidebar panel for quick browsing and operations on the active SSH session
- The full-width **Files** workspace with local and remote panes side by side

Both require an active, connected SSH session. The built-in local terminal cannot browse remote files.

![SFTP explorer browsing a remote Linux filesystem](../assets/screenshots/sftp-explorer.png)

## SFTP sidebar

Open the **SFTP** panel in the sidebar while an SSH tab is active. If the active tab is local or disconnected, the panel explains what is needed. The location always starts at `/` when a session connects.

### Navigation

- Use the breadcrumbs (starting at **Root**) or double-click folders to navigate.
- **Up** goes to the parent folder; **Refresh** reloads the listing.
- **Filter this folder…** filters the current listing by name. `Esc` clears the filter and selection.
- Rows show name, size, permissions, owner/group, and modified time. Use the arrow keys, Home/End, and Enter to navigate; Space toggles selection.

### File operations

| Action | Where | Notes |
| :--- | :--- | :--- |
| **New Folder** / **New File** | Toolbar or blank-area context menu | Created in the current folder; existing names open the conflict dialog |
| **Upload File** / **Upload Folder** | Toolbar or blank-area menu | Streamed with resume support |
| Drag files from your OS | Drop onto the sidebar panel | Multiple dropped paths upload; a conflict stops remaining entries at the first prompt |
| **Download** / **Download Folder** | File/folder context menu | Choose the local destination |
| **Download {count} items** | Context menu of a multi-selection | Downloads to a chosen folder; folder conflicts use **Rename copy** automatically |
| **Open File** | File context menu or double-click | Downloads to the OS temp folder and opens with the default app; 256 MB limit |
| **Edit File** | File context menu | Opens the built-in text editor, see below |
| **Duplicate** | File context menu | Copies to `copy_<name>` and asks on conflict |
| **Rename** | Context menu | Inline edit; Enter or blur saves, Esc cancels |
| **Delete** | Context menu | Single confirms by name; multiple confirms with count; folders are removed recursively |
| **Properties** | Context menu | Shows metadata and permission editor |
| **Copy Full Path** / **Copy Relative Path** / **Copy Name** | Context menu | Copies to the clipboard; relative paths use the remote home directory |
| **Refresh** | Toolbar or blank-area menu | Reloads the folder |

Selection: click a row, `Ctrl/Cmd+click` to toggle, or `Shift+click` for a range. Right-clicking an unselected row selects it first so batch actions apply to what you right-clicked.

## Files workspace

Select **Files** in the navigation rail for a dual-pane workspace:

- **Local** pane on the left
- **Remote** pane on the right, bound to an SSH session chosen in the header
- A **Directory Sync** button and the transfer queue at the top

Choose an SSH session from the header selector. The local pane opens in your home directory; the remote pane starts at `/`.

### Panes and sorting

Both panes list **Name**, **Size**, and **Modified** columns. Click a column header to sort; clicking again reverses direction. Folders always group first. Sort choices are remembered per pane (local and remote separately). The path field accepts a path and navigates on Enter.

### Drag and drop between panes

- Drag local entries onto the remote pane to upload them to the current remote folder.
- Drag remote entries onto the local pane to download them into the current local folder.

The drop target highlights while dragging.

### Recursive file search

Each pane's toolbar has **Search**, which opens the **Search files** dialog scoped to that pane's current folder. The root path is captured when the dialog opens.

- Enter part of a filename in **Filename search** and select **Search**. Matching is case-insensitive substring matching on each entry's name, applied recursively to files and folders under the root.
- **Cancel search** stops an in-progress scan. Results already collected are kept and marked with a cancelled notice. Closing the dialog also cancels the search.
- Search stops at **500 results** or **2,000 visited folders**. Reaching either limit shows a truncated notice and partial results.
- Symlinks are skipped. Unreadable subfolders are skipped and counted rather than aborting the whole search; an unreadable root is reported as an error.
- Results show the entry name, relative path, size for files, and modified time. Use Up/Down/Home/End in the results list; Enter, double-click, or **Reveal in folder** navigates that pane to the result's parent folder and selects and scrolls to the entry.
- Remote regular-file results also expose **Edit** in the dialog footer to open the built-in remote editor directly.

### Local pane actions

- **New folder** in the toolbar creates a folder in the current local folder after a prompt
- **Search** runs the recursive filename search described above
- **Upload ({count})** sends selected local entries to the current remote folder
- **Rename** is available when exactly one entry is selected
- **Checksum** is available for a single selected file and opens the SHA-256 checksum dialog
- **Copy path** copies the selected entry path; with multiple selected entries, **Copy paths ({count})** copies the paths newline-separated
- **Delete** removes the selected entries after confirmation; directories are recursive and symlinks are removed as links
- Double-click a local folder to open it; double-click a local file does nothing

### Remote pane actions

- **New folder** in the toolbar creates a folder in the current remote folder after a prompt
- **Search** runs the recursive remote filename search described above
- **Download ({count})** saves selected remote entries into the current local folder
- **Edit** opens the built-in remote editor for a single selected file
- **Rename** is available when exactly one entry is selected
- **Checksum** opens the SHA-256 checksum dialog for a single selected file
- **Copy path** / **Copy paths ({count})** copies the selected remote paths to the clipboard, newline-separated for multiple entries
- **Delete** confirms the selected entry count, then removes files and recursively removes folders and their contents without following symlinks. Per-entry failures are reported in a toast.
- Double-click a folder to open it; double-click a file opens it with the OS default application
- **Directory Sync** opens the sync dialog - see [Directory sync](directory-sync.md)

## Transfer queue

Transfers appear in a queue at the top of the Files workspace and in the sidebar. Each row shows the transfer kind, item label, transferred/total size, percent, speed, ETA, and a **Resumed** marker when partial data was reused.

- **Pause** pauses a running transfer; **Resume** continues it.
- **Cancel** stops a transfer and deletes its partial files/resume artifacts.
- Failed transfers remain in the queue with **Retry** and **Dismiss**. Failed rows are persisted and reappear after restarting the app so they can be retried.
- Completed and cancelled rows disappear after a few seconds.
- Toast notifications summarize completed and failed transfers.

Configure transfer concurrency and bandwidth in **Settings → SSH**:

- **Concurrent transfers** — 1 to 4, default 3. Additional transfers wait in the queue.
- **Bandwidth limit (KB/s)** — 0 means unlimited (default); caps the combined speed across all sessions.

### Resume and retry

- Single files download and upload in 64 KiB chunks to a `.mobaxtauri-part` partial file with a sidecar recording source size and modified time. A retry resumes from the partial file when the source still matches.
- Folder transfers keep a snapshot and journal, skip files that already completed, and mark the queue row **Resumed**.
- Cancelling removes partial files and resume data; failures keep them for retry.
- Transfers are also cancelled when the SSH session disconnects.

## Conflict handling

When a destination already exists, MobaXTauri shows **Destination already exists** with three choices:

| Choice | Result |
| :--- | :--- |
| **Skip** | Leaves the existing item unchanged |
| **Rename copy** | Saves the new item under a suffixed name such as `report (2).pdf` or `archive.tar (2).gz` |
| **Overwrite** | Replaces the existing file |

The suffix is inserted before the final extension, starting at `(2)` and scanning upward for the first free name. Dotfiles such as `.env` become `.env (2)`.

## Properties and permissions

Select **Properties** from a remote item's context menu to view:

- Name, type (Folder or File), size for files, **Owner:Group**, and **Last modified**
- **Current permissions** in symbolic form (`drwxr-xr-x`)
- A **Change permissions** editor with an octal field and Owner/Group/Other × Read/Write/Execute checkboxes

Enter an octal value from `0000` to `7777` or toggle checkboxes, then select **Save Permissions**. File-type bits are preserved; only access bits change. Invalid values report `Use an octal value between 0000 and 7777.`

## Checksum verification

Select a single local or remote file in the Files workspace and choose **Checksum** to open the **SHA-256 checksum** dialog.

- MobaXTauri streams the file in 64 KiB chunks and computes SHA-256 without buffering the whole file. Remote checksums are read over SFTP directly and never create a temporary remote copy.
- The result shows the algorithm, the full digest, and the file size. **Copy digest** copies the hash to the clipboard and changes to **Copied**.
- To verify a published value, enter it in **Expected SHA-256** and choose **Verify**. Surrounding whitespace, upper/lower case, an optional `sha256:` or `sha-256:` prefix, and spaces or hyphens between hex groups are accepted. The dialog reports **Checksums match.**, **Checksums do not match.**, or that the expected value is not a 64-character SHA-256 digest.
- Folders are rejected. If the read fails, the error is shown with **Retry**. Checksum reads are read-only.

## Remote text editor

**Edit File** in the SFTP sidebar, **Edit** on a selected remote file in the Files workspace, or **Edit** on a remote search result opens the remote file in a text editor modal with syntax highlighting and a language badge based on the extension.

- Save with `Ctrl/Cmd+S` or the **Save** button; `Tab` inserts two spaces; the footer shows line/column and **Modified** or **Saved**.
- The editor reads files up to 5 MB.
- If the server copy changes after loading, saving shows a warning banner with **Overwrite anyway**, **Reload from server**, and **Dismiss** so you can avoid overwriting someone else's changes.
- Closing the modal discards unsaved edits without a prompt.
