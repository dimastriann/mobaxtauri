# SFTP and transfers

SFTP support spans browsing, editing, resumable transfers, folder sync, permissions, and conflict handling. A session's `SftpSession` is opened on the second SSH channel during `ssh_connect` and cached in `AppState.sftp_sessions` keyed by session ID; the remote home directory is cached in `sftp_homes` by canonicalizing `"."`.

## Browsing and limits

- `sftp_list_dir` reads a directory with a 30 s timeout and returns rows with name, kind flags, size, modified time, uid/gid, permission string, and numeric mode.
- `sftp_path_variants` returns the full path, path relative to home (`~` prefix when applicable), and name.
- `sftp_read_file_content` caps editor reads at **5 MiB** and returns content plus `mtime`.
- `sftp_open_file` downloads to the OS temp directory under the basename and opens the default app; capped at **256 MiB**.
- `sftp_remove` and `sftp_remove_many` classify each path with `symlink_metadata` (`lstat`), recurse for real directories, remove symlinks as links, and continue past per-path failures. `sftp_remove` keeps its legacy `is_dir` argument for wire compatibility but relies on live metadata.

## Search, checksums, and removal

- `local_search_files` and `sftp_search_files` run Rust-owned breadth-first recursive search under the pane root, matching entry names with case-insensitive substring matching. The query is trimmed (maximum 256 characters) and empty queries are rejected. Symlinks are skipped, unreadable subdirectories are counted and skipped, and the job stops at 500 results or 2,000 visited directories with `truncated: true`.
- `file_search_cancel` signals the search ID registered by a command; the traversal wakes, stops, and returns its partial results with `cancelled: true`. Closing the modal cancels and ignores late responses.
- `local_checksum` and `sftp_checksum` stream SHA-256 in 64 KiB chunks without buffering whole files or writing a temporary remote copy; folders are rejected. `checksum_verify` normalizes an expected digest (trim, lowercase, optional `sha256:` prefix, spaces, and hyphens) and returns format validity plus a match flag.

## Transfer manager

`TransferManager` in `transfers.rs` owns:

- **Concurrency queue**: default limit 3, allowed 1–4 via `sftp_set_transfer_concurrency`. Excess transfers wait in a FIFO queue on oneshot channels while remaining cancellable. `begin` acquires a slot or queues; `finish` releases a slot only if acquired. Replacing an existing transfer ID cancels the previous transfer with that ID.
- **Pause and cancel handles**: each transfer has atomic `cancelled` and `paused` flags plus `Notify` wakeups. Pause blocks in `wait_until_resumed`; cancel returns `Transfer cancelled` and wakes queued waiters. `cancel_session` marks all transfers for a session cancelled on disconnect.
- **Bandwidth budget**: a global token bucket in bytes per second derived from `limit_kbps * 1024` (0 unlimited, command max 102400 KB/s). Tokens refill by elapsed time and cap at one second's worth; `throttle(bytes)` sleeps for overdraft. Throttling is applied in the **folder upload/download** per-chunk loops; single-file download/upload/copy flows do not call `throttle`.
- **Progress events**: `emit_transfer` sends `sftp-transfer` with queued/running/completed/cancelled/failed status, transferred/total bytes, resumed flag, percent (1 decimal), speed (None during the first 100 ms), ETA (ceil seconds), and a `message` (often the current relative path for folder transfers).

## Single-file transfer flows

All data moves in 64 KiB buffers.

### Download (`sftp_download_file`)

1. Open the remote file and metadata for size and mtime; build a `ResumeSource`.
2. Inspect the local partial `<dest>.mobaxtauri-part` and sidecar `<partial>.json`. If `can_resume` matches (exact path/size/mtime and partial size ≤ source size), open the partial for append and seek the remote file to the partial size; otherwise create a fresh partial and write the sidecar.
3. Emit `queued`, acquire a transfer slot (may wait in queue), emit `running`.
4. Read chunks, write to the partial, update progress, and check pause/cancel between chunks.
5. Flush, remove an existing destination, rename the partial into place, remove the sidecar, and emit `completed`.
6. On cancellation, delete the partial and sidecar and emit `cancelled`. Failed (non-cancel) transfers leave artifacts for retry.

### Upload (`sftp_upload_file`)

1. Resolve the remote destination with the conflict policy first (`skip` returns success without writing).
2. Read local metadata and a `ResumeSource`; inspect the remote partial metadata.
3. Resume by writing to the existing remote partial at its size and seeking the local file to that offset, or create a new remote partial and sidecar.
4. Stream 64 KiB chunks; reads tolerate transient cloud-provider "file not running" errors (`os error 362`) with retries (250/500/1000/2000 ms) and return an actionable error afterward.
5. Flush, remove the existing target, rename the partial to the target, remove the sidecar, emit completion.

### Copy (`sftp_copy_file`)

Remote-to-remote copy streams through a remote partial file, applies the conflict policy, renames the partial into place on success, and deletes the partial on error. Copy has no resume support.

## Folder transfers and resume

Folder download/upload (`sftp_download_folder`, `sftp_upload_folder`):

1. Resolve the destination with the conflict policy and collect the full file/directory tree (sorted, directories parent-first, regular files only; symlinks and special files skipped). The byte total is fixed before transfer for stable progress.
2. Create all target directories.
3. Build a `FolderSnapshot`: `{ version: 1, direction, sourceRoot, targetRoot, files: [{ relativePath, size, modified }] }`. Every relative path is validated: non-empty, not absolute, no backslash, no NUL, slash-separated segments that are not empty, `.` or `..`; duplicates are rejected.
4. If a snapshot already exists at the target root and matches exactly (`.mobaxtauri-folder-resume.json`), read the journal (`.mobaxtauri-folder-resume.log`, JSON lines of completed relative paths). Completed skipping requires every source file to have a modified time; each journal entry is re-verified against destination existence and size before being skipped. Otherwise remove stale artifacts, write the new snapshot, and start from zero.
5. Transfer each remaining file using the single-file partial/sidecar resume rules, append completed relative paths to the journal, and emit progress per chunk with the relative path as the message.
6. On completion or cancellation, remove resume artifacts. Cancellation also deletes partial files and sidecars; failures leave them for retry.

The queue row shows a **Resumed** marker when completed files were reused.

## Directory sync

`sftp_sync.rs` implements a preview-first, one-way sync.

### Planning (`sftp_sync_plan` → `plan_sync_from_trees`)

- Direction is `push` (local source, remote target) or `pull` (remote source, local target); conflict policy is `overwrite`, `skip`, or `rename`.
- Every source file is compared to the target by relative path. Missing in target → `create`; present with equal size **and** modified time → unchanged; otherwise → `update`.
- With `deleteTargetOnly`, target-only files become `delete` entries, and target-only directories become `delete` entries sorted deepest-first.
- Entries sort `delete`, `update`, `create`, then by relative path; counts are returned in the plan.
- Relative paths are validated with the same safety rules as folder resume.

### Apply (`sftp_sync_apply` → `apply_sync`)

1. Re-collect both trees and recompute the plan. If the fresh plan differs from the submitted plan, return `Sync source changed. Run the preview again.`
2. Create missing target directories; collect failures.
3. Run file creates/updates sequentially through `upload_file` (push) or destination resolution plus `download_file` (pull). A `skip` conflict on an update counts as applied; on a create it is skipped. A cancelled transfer aborts the apply; other failures are recorded.
4. Delete files before directories. Push removes remote files/directories non-recursively; pull calls local removal with `recursive = is_directory`.
5. Return applied create/update/delete counts and a failure list.

## Conflict handling

`sftp_conflict.rs` defines two markers:

- `SFTP TARGET EXISTS: <path>` when no policy is supplied for an existing destination (the frontend then opens the conflict dialog and retries with a chosen policy).
- `SFTP FILE CHANGED: <path>` when `sftp_write_file_content`'s `expectedMtime` differs from current remote metadata.

Policies: `overwrite` keeps the target path; `rename` scans suffixes ` (2)` through ` (999)` inserted before the final extension (`archive.tar.gz` → `archive.tar (2).gz`, `.env` → `.env (2)`); `skip` returns `None` and the caller treats it as a no-op.

## Permissions

`sftp_set_permissions` validates the requested mode (≤ `0o7777`), reads current metadata, preserves the file-type bits (`& 0o170000`), and writes `FileAttributes.permissions`. `ssh_key_deploy` uses the same merge helper to set `~/.ssh` to `0700` and `authorized_keys` to `0600`.

## Pause, cancel, retry, and frontend dispatch

- Backend pause/resume flags are exposed as `sftp_pause_transfer` and `sftp_resume_transfer`; the backend does not emit a `paused` status, so the frontend marks the row optimistically.
- Failed transfer requests are persisted in the frontend's local storage (`mobaxtauri-sftp-failed-transfers`) and rehydrated on launch. Retry invokes the original command with a new transfer ID; partials/sidecars on disk enable resume.
- Transfer IDs are client-generated: `upload-<timestamp>`, `download-<timestamp>`, `copy-<timestamp>`, `folder-<timestamp>`, `folder-upload-<timestamp>` (with batch index suffixes), `*-retry-<timestamp>` for retries, and `sync-<nanos>-<relative-path>` for sync pulls.

## Local filesystem safety

`local_fs.rs` backs the local pane: listing sorts directories first then lowercase name; rename refuses an existing target; removal uses `symlink_metadata`, so symlinks are deleted rather than followed; recursive directory removal is explicit. The directory tree walkers used by sync and folder transfers skip symlinks and non-regular entries.
