//! Batch and recursive removal for SFTP selections. Each path is classified
//! from its current metadata so a stale client-side `is_dir` flag cannot pick
//! the wrong removal operation. Symlinks are removed as links and never
//! traversed.

use russh_sftp::client::SftpSession;
use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveFailure {
    pub path: String,
    pub message: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoveManyResult {
    pub removed: Vec<String>,
    pub failures: Vec<RemoveFailure>,
}

/// Recursively remove one remote directory and its contents.
async fn remove_dir_recursive(sftp: &SftpSession, path: &str) -> Result<(), String> {
    let entries = sftp
        .read_dir(path)
        .await
        .map_err(|error| format!("Read dir failed during delete: {error:?}"))?;

    for entry in entries {
        let name = entry.file_name();
        if name == "." || name == ".." {
            continue;
        }
        let full_path = crate::sftp_utils::join_sftp_path(path, &name);
        let metadata = entry.metadata();
        if metadata.is_dir() && !metadata.is_symlink() {
            Box::pin(remove_dir_recursive(sftp, &full_path)).await?;
        } else {
            sftp.remove_file(&full_path)
                .await
                .map_err(|error| format!("Remove file failed: {error:?}"))?;
        }
    }

    sftp.remove_dir(path)
        .await
        .map_err(|error| format!("Remove directory failed: {error:?}"))
}

/// Remove one remote path, recursing for real directories and removing
/// symlinks as links. Uses lstat metadata so a symlink to a directory is not
/// mistaken for a directory.
pub async fn remove_entry(sftp: &SftpSession, path: &str) -> Result<(), String> {
    let metadata = sftp
        .symlink_metadata(path)
        .await
        .map_err(|error| format!("Failed to inspect remote entry: {error:?}"))?;
    if metadata.is_dir() && !metadata.is_symlink() {
        remove_dir_recursive(sftp, path).await
    } else {
        sftp.remove_file(path)
            .await
            .map_err(|error| format!("Remove failed: {error:?}"))
    }
}

/// Remove every path, continuing after individual failures so one bad
/// entry does not strand the rest of the selection.
pub async fn remove_many(sftp: &SftpSession, paths: Vec<String>) -> RemoveManyResult {
    let mut result = RemoveManyResult::default();
    for path in paths {
        match remove_entry(sftp, &path).await {
            Ok(()) => result.removed.push(path),
            Err(message) => result.failures.push(RemoveFailure { path, message }),
        }
    }
    result
}
