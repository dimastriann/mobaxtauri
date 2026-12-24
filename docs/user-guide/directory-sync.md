# Directory sync

Directory Sync compares a local folder and a remote folder and applies a one-way sync: either push local changes to the server or pull remote changes down. Nothing is changed until you preview the plan and select **Apply sync**.

## Open Directory Sync

1. Connect an SSH session and open the **Files** workspace.
2. Choose the session in the header.
3. Select **Directory Sync**. The dialog opens with the current local and remote paths filled in.
4. Adjust **Local path** and **Remote path** if needed.

## Options

| Option | Values | Default |
| :--- | :--- | :--- |
| **Direction** | **Push local → remote**, **Pull remote → local** | Push |
| **Conflict policy** | **Overwrite target**, **Skip existing**, **Rename existing** | Overwrite target |
| **Delete target-only entries** | Off / On | Off |

When **Delete target-only entries** is enabled, a warning explains that the action removes entries from the target that no longer exist in the source. Push deletes remote entries that do not exist locally; pull deletes local entries that do not exist remotely.

## Preview and apply

1. Select **Preview**. The app compares the two trees by relative path, size, and modified time.
2. Review the summary counts: **{count} to create**, **{count} to update**, **{count} to delete**, and the list of affected relative paths. If nothing differs, the dialog reports that the trees are already in sync.
3. Select **Apply sync**. To change options, use **Back** to clear the plan first.
4. The preview paths and options are locked while a plan exists.

The comparison treats files with the same size and modified time as unchanged. If a file changes between preview and apply, the apply step revalidates the plan and refuses to continue; run the preview again.

## Apply behavior

- Conflicting files are handled with the chosen conflict policy (`Skip` leaves them unchanged; `Rename` creates a suffixed copy; `Overwrite` replaces the target).
- Missing target directories are created first.
- File copies use the normal resumable transfer flow and contribute to the transfer queue.
- With deletion enabled, files are removed before directories; remote directories are removed non-recursively after they are empty.
- The result notification reports how many entries were created, updated, and deleted. Partial failures are listed for review.

## Limitations

- Sync is one-way only; there is no two-way merge mode.
- Entries are compared by size and modified time, not content hashes.
- Only regular files and directories are included; symlinks and special files are skipped.
- Every relative path is validated to stay inside the selected root.
