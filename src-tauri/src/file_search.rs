//! Cancelable recursive filename search for the local Files pane and remote
//! SFTP panes.
//!
//! Traversal is bounded by result and visited-directory caps. Local and
//! remote searches are read-only, skip symlinks, and return partial results
//! when cancelled. The frontend owns the modal state; this module owns
//! matching, traversal, cancellation, and the result contract.

use russh_sftp::client::SftpSession;
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};
use tokio::sync::Notify;

pub const MAX_SEARCH_RESULTS: usize = 500;
pub const MAX_SEARCH_DIRECTORIES: usize = 2_000;
const MAX_QUERY_CHARS: usize = 256;
const REMOTE_LIST_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SearchLimits {
    pub max_results: usize,
    pub max_directories: usize,
}

impl Default for SearchLimits {
    fn default() -> Self {
        Self {
            max_results: MAX_SEARCH_RESULTS,
            max_directories: MAX_SEARCH_DIRECTORIES,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileSearchResult {
    pub name: String,
    pub path: String,
    pub parent_path: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<u64>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchOutcome {
    pub results: Vec<FileSearchResult>,
    pub cancelled: bool,
    pub truncated: bool,
    pub scanned_directories: usize,
    pub scanned_entries: usize,
    pub skipped_directories: usize,
}

/// Cooperative cancellation for a single search. `cancel` is sticky and wakes
/// any pending traversal await.
#[derive(Clone, Debug, Default)]
pub struct SearchCancel {
    flag: Arc<AtomicBool>,
    wake: Arc<Notify>,
}

impl SearchCancel {
    pub fn cancel(&self) {
        self.flag.store(true, Ordering::Release);
        self.wake.notify_waiters();
    }

    pub fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::Acquire)
    }

    pub async fn cancelled(&self) {
        if self.is_cancelled() {
            return;
        }
        let notified = self.wake.notified();
        if self.is_cancelled() {
            return;
        }
        notified.await;
    }
}

/// Registry of in-flight searches keyed by the frontend-generated search id.
#[derive(Clone, Default)]
pub struct SearchManager {
    searches: Arc<Mutex<HashMap<String, SearchCancel>>>,
}

impl SearchManager {
    fn lock_searches(&self) -> std::sync::MutexGuard<'_, HashMap<String, SearchCancel>> {
        self.searches
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn register(&self, search_id: &str) -> Result<SearchGuard, String> {
        if search_id.trim().is_empty() {
            return Err("Search id cannot be empty".into());
        }
        let mut searches = self.lock_searches();
        if searches.contains_key(search_id) {
            return Err(format!(
                "A file search with id '{search_id}' is already running"
            ));
        }
        searches.insert(search_id.to_string(), SearchCancel::default());
        drop(searches);
        Ok(SearchGuard {
            manager: self.clone(),
            search_id: search_id.to_string(),
        })
    }

    pub fn cancel(&self, search_id: &str) -> bool {
        let searches = self.lock_searches();
        if let Some(cancel) = searches.get(search_id) {
            cancel.cancel();
            true
        } else {
            false
        }
    }

    fn remove(&self, search_id: &str) {
        self.lock_searches().remove(search_id);
    }
}

/// Removes a search registration even if the command future is dropped.
pub struct SearchGuard {
    manager: SearchManager,
    search_id: String,
}

impl SearchGuard {
    pub fn cancel_signal(&self) -> Option<SearchCancel> {
        self.manager.lock_searches().get(&self.search_id).cloned()
    }
}

impl Drop for SearchGuard {
    fn drop(&mut self) {
        self.manager.remove(&self.search_id);
    }
}

fn normalize_query(query: &str) -> Result<String, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("Enter a filename to search for".into());
    }
    if trimmed.chars().count() > MAX_QUERY_CHARS {
        return Err(format!(
            "Search query is too long (maximum {MAX_QUERY_CHARS} characters)"
        ));
    }
    Ok(trimmed.to_lowercase())
}

fn child_relative(relative: &str, name: &str) -> String {
    if relative.is_empty() {
        name.to_string()
    } else {
        format!("{relative}/{name}")
    }
}

fn local_modified(metadata: &std::fs::Metadata) -> Option<u64> {
    metadata
        .modified()
        .ok()
        .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
}

fn add_result(outcome: &mut SearchOutcome, limits: SearchLimits, result: FileSearchResult) -> bool {
    if outcome.results.len() >= limits.max_results {
        outcome.truncated = true;
        return true;
    }
    outcome.results.push(result);
    if outcome.results.len() >= limits.max_results {
        outcome.truncated = true;
        return true;
    }
    false
}

/// Search filenames recursively under a local directory using breadth-first
/// traversal. Matching is case-insensitive substring on each entry's name.
pub async fn search_local(
    root: &Path,
    query: &str,
    limits: SearchLimits,
    cancel: &SearchCancel,
) -> Result<SearchOutcome, String> {
    if root.as_os_str().is_empty() {
        return Err("Local search folder cannot be empty".into());
    }
    let needle = normalize_query(query)?;
    let root_metadata = tokio::fs::metadata(root)
        .await
        .map_err(|error| format!("Failed to inspect local folder {}: {error}", root.display()))?;
    if !root_metadata.is_dir() {
        return Err(format!("Search root is not a folder: {}", root.display()));
    }

    let mut outcome = SearchOutcome::default();
    let mut queue: VecDeque<(PathBuf, String)> = VecDeque::new();
    queue.push_back((root.to_path_buf(), String::new()));
    let root_display = root.to_string_lossy().into_owned();

    'walk: while let Some((directory, relative)) = queue.pop_front() {
        if cancel.is_cancelled() {
            outcome.cancelled = true;
            break;
        }
        if outcome.scanned_directories >= limits.max_directories {
            outcome.truncated = true;
            break;
        }
        outcome.scanned_directories += 1;

        let mut reader = match tokio::fs::read_dir(&directory).await {
            Ok(reader) => reader,
            Err(error) => {
                if relative.is_empty() {
                    return Err(format!(
                        "Failed to open local folder {}: {error}",
                        directory.display()
                    ));
                }
                log::warn!(
                    "Skipping unreadable local folder {} during search: {error}",
                    directory.display()
                );
                outcome.skipped_directories += 1;
                continue;
            }
        };

        let mut entries = Vec::new();
        loop {
            if cancel.is_cancelled() {
                outcome.cancelled = true;
                break 'walk;
            }
            match reader.next_entry().await {
                Ok(Some(entry)) => entries.push(entry),
                Ok(None) => break,
                Err(error) => {
                    if relative.is_empty() {
                        return Err(format!(
                            "Failed to read local folder {}: {error}",
                            directory.display()
                        ));
                    }
                    log::warn!(
                        "Stopped reading local folder {} during search: {error}",
                        directory.display()
                    );
                    outcome.skipped_directories += 1;
                    break;
                }
            }
        }

        entries.sort_by(|left, right| {
            left.file_name()
                .to_string_lossy()
                .to_lowercase()
                .cmp(&right.file_name().to_string_lossy().to_lowercase())
                .then_with(|| left.file_name().cmp(&right.file_name()))
        });

        let mut child_directories = Vec::new();
        for entry in entries {
            if cancel.is_cancelled() {
                outcome.cancelled = true;
                break 'walk;
            }
            outcome.scanned_entries += 1;
            let name = entry.file_name().to_string_lossy().into_owned();
            if name == "." || name == ".." {
                continue;
            }
            let file_type = match entry.file_type().await {
                Ok(file_type) => file_type,
                Err(error) => {
                    log::warn!(
                        "Skipping local entry {} during search: {error}",
                        entry.path().display()
                    );
                    continue;
                }
            };
            if file_type.is_symlink() {
                continue;
            }
            let is_dir = file_type.is_dir();
            if !is_dir && !file_type.is_file() {
                continue;
            }

            let path = entry.path();
            let parent_path = path
                .parent()
                .map(|parent| parent.to_string_lossy().into_owned())
                .unwrap_or_else(|| root_display.clone());
            let relative_path = child_relative(&relative, &name);

            if name.to_lowercase().contains(&needle) {
                let metadata = match entry.metadata().await {
                    Ok(metadata) => metadata,
                    Err(error) => {
                        log::warn!(
                            "Skipping local entry {} during search: {error}",
                            path.display()
                        );
                        if is_dir {
                            child_directories.push((path, relative_path));
                        }
                        continue;
                    }
                };
                let result = FileSearchResult {
                    name,
                    path: path.to_string_lossy().into_owned(),
                    parent_path,
                    relative_path: relative_path.clone(),
                    is_dir,
                    size: if is_dir { 0 } else { metadata.len() },
                    modified: local_modified(&metadata),
                };
                if add_result(&mut outcome, limits, result) {
                    break 'walk;
                }
            }

            if is_dir {
                child_directories.push((path, relative_path));
            }
        }

        for child in child_directories {
            queue.push_back(child);
        }
    }

    Ok(outcome)
}

/// Search filenames recursively under a remote SFTP directory. Uses the same
/// matching, caps, and cancellation contract as [`search_local`].
pub async fn search_remote(
    sftp: &SftpSession,
    root_path: &str,
    query: &str,
    limits: SearchLimits,
    cancel: &SearchCancel,
) -> Result<SearchOutcome, String> {
    let root_path = root_path.trim();
    if root_path.is_empty() {
        return Err("Remote search folder cannot be empty".into());
    }
    let needle = normalize_query(query)?;
    let root = if root_path == "/" {
        "/".to_string()
    } else {
        root_path.trim_end_matches('/').to_string()
    };

    let mut outcome = SearchOutcome::default();
    let mut queue: VecDeque<(String, String)> = VecDeque::new();
    queue.push_back((root.clone(), String::new()));

    'walk: while let Some((directory, relative)) = queue.pop_front() {
        if cancel.is_cancelled() {
            outcome.cancelled = true;
            break;
        }
        if outcome.scanned_directories >= limits.max_directories {
            outcome.truncated = true;
            break;
        }
        outcome.scanned_directories += 1;

        let listing = tokio::select! {
            _ = cancel.cancelled() => {
                outcome.cancelled = true;
                break 'walk;
            }
            result = tokio::time::timeout(REMOTE_LIST_TIMEOUT, sftp.read_dir(&directory)) => result,
        };
        let entries = match listing {
            Ok(Ok(entries)) => entries,
            Ok(Err(error)) => {
                if relative.is_empty() {
                    return Err(format!(
                        "Failed to read remote folder {directory}: {error:?}"
                    ));
                }
                log::warn!(
                    "Skipping unreadable remote folder {directory} during search: {error:?}"
                );
                outcome.skipped_directories += 1;
                continue;
            }
            Err(_) => {
                if relative.is_empty() {
                    return Err(format!(
                        "Timed out reading remote folder {directory} after {} seconds",
                        REMOTE_LIST_TIMEOUT.as_secs()
                    ));
                }
                log::warn!(
                    "Timed out reading remote folder {directory} during search; skipping it"
                );
                outcome.skipped_directories += 1;
                continue;
            }
        };
        let mut entries: Vec<_> = entries.collect();
        entries.sort_by(|left, right| {
            left.file_name()
                .to_lowercase()
                .cmp(&right.file_name().to_lowercase())
                .then_with(|| left.file_name().cmp(&right.file_name()))
        });

        let mut child_directories = Vec::new();
        for entry in entries {
            if cancel.is_cancelled() {
                outcome.cancelled = true;
                break 'walk;
            }
            outcome.scanned_entries += 1;
            let name = entry.file_name();
            if name == "." || name == ".." {
                continue;
            }
            let metadata = entry.metadata();
            if metadata.is_symlink() {
                continue;
            }
            let is_dir = metadata.is_dir();
            if !is_dir && !metadata.is_regular() {
                continue;
            }
            let path = crate::sftp_utils::join_sftp_path(&directory, &name);
            let relative_path = child_relative(&relative, &name);

            if name.to_lowercase().contains(&needle) {
                let result = FileSearchResult {
                    name,
                    parent_path: crate::sftp_utils::get_parent_path(&path),
                    path: path.clone(),
                    relative_path: relative_path.clone(),
                    is_dir,
                    size: metadata.len(),
                    modified: metadata.mtime.map(u64::from),
                };
                if add_result(&mut outcome, limits, result) {
                    break 'walk;
                }
            }

            if is_dir {
                child_directories.push((path, relative_path));
            }
        }

        for child in child_directories {
            queue.push_back(child);
        }
    }

    Ok(outcome)
}

#[cfg(test)]
mod tests {
    use super::{
        search_local, SearchCancel, SearchLimits, SearchManager, MAX_SEARCH_DIRECTORIES,
        MAX_SEARCH_RESULTS,
    };
    use std::path::PathBuf;

    fn temp_root(name: &str) -> PathBuf {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock after epoch")
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "moba-file-search-{name}-{}-{unique}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).expect("create test root");
        root
    }

    #[tokio::test]
    async fn matches_names_case_insensitively_and_recurses() {
        let root = temp_root("matches");
        std::fs::create_dir_all(root.join("Report Folder")).expect("create nested folder");
        std::fs::write(
            root.join("Report Folder").join("inside-REPORT.txt"),
            b"hello",
        )
        .expect("write nested file");
        std::fs::write(root.join("report.txt"), b"hi").expect("write top file");
        std::fs::write(root.join("other.log"), b"ignored").expect("write nonmatch");
        std::fs::write(root.join("Report Folder").join("alpha.txt"), b"no match")
            .expect("write nonmatch nested");

        let outcome = search_local(
            &root,
            "rEpOrT",
            SearchLimits::default(),
            &SearchCancel::default(),
        )
        .await
        .expect("search succeeds");

        assert!(!outcome.cancelled);
        assert!(!outcome.truncated);
        assert_eq!(outcome.scanned_directories, 2);
        assert_eq!(outcome.skipped_directories, 0);
        let names: Vec<&str> = outcome
            .results
            .iter()
            .map(|result| result.name.as_str())
            .collect();
        assert_eq!(
            names,
            vec!["Report Folder", "report.txt", "inside-REPORT.txt"]
        );
        let nested = &outcome.results[2];
        assert_eq!(nested.relative_path, "Report Folder/inside-REPORT.txt");
        assert_eq!(
            nested.parent_path,
            root.join("Report Folder").to_string_lossy()
        );
        assert!(!nested.is_dir);
        assert_eq!(nested.size, 5);
        assert!(nested.modified.is_some());

        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn matches_filename_only_not_parent_path() {
        let root = temp_root("filename-only");
        std::fs::create_dir_all(root.join("alpha")).expect("create folder");
        std::fs::write(root.join("alpha").join("notes.txt"), b"x").expect("write file");

        let outcome = search_local(
            &root,
            "alpha/notes",
            SearchLimits::default(),
            &SearchCancel::default(),
        )
        .await
        .expect("search succeeds");
        assert!(outcome.results.is_empty());

        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn truncates_when_result_cap_is_reached() {
        let root = temp_root("result-cap");
        for name in ["match-1.txt", "match-2.txt", "match-3.txt", "other.txt"] {
            std::fs::write(root.join(name), b"x").expect("write file");
        }
        let outcome = search_local(
            &root,
            "MATCH",
            SearchLimits {
                max_results: 2,
                max_directories: 100,
            },
            &SearchCancel::default(),
        )
        .await
        .expect("search succeeds");

        assert!(outcome.truncated);
        assert_eq!(outcome.results.len(), 2);
        assert_eq!(outcome.results[0].name, "match-1.txt");
        assert_eq!(outcome.results[1].name, "match-2.txt");

        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn truncates_when_directory_cap_is_reached() {
        let root = temp_root("dir-cap");
        std::fs::create_dir_all(root.join("nested")).expect("create folder");
        std::fs::write(root.join("match-root.txt"), b"x").expect("write root file");
        std::fs::write(root.join("nested").join("match-nested.txt"), b"x")
            .expect("write nested file");

        let outcome = search_local(
            &root,
            "match",
            SearchLimits {
                max_results: 100,
                max_directories: 1,
            },
            &SearchCancel::default(),
        )
        .await
        .expect("search succeeds");

        assert!(outcome.truncated);
        assert_eq!(outcome.scanned_directories, 1);
        assert_eq!(outcome.results.len(), 1);
        assert_eq!(outcome.results[0].name, "match-root.txt");

        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn pre_cancelled_search_returns_without_scanning() {
        let root = temp_root("cancel");
        std::fs::write(root.join("match.txt"), b"x").expect("write file");
        let cancel = SearchCancel::default();
        cancel.cancel();
        let outcome = search_local(&root, "match", SearchLimits::default(), &cancel)
            .await
            .expect("cancelled search succeeds with partial outcome");

        assert!(outcome.cancelled);
        assert!(outcome.results.is_empty());
        assert_eq!(outcome.scanned_directories, 0);
        assert_eq!(outcome.scanned_entries, 0);

        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn rejects_blank_query_and_missing_root() {
        let root = temp_root("validation");
        assert!(search_local(
            &root,
            "   ",
            SearchLimits::default(),
            &SearchCancel::default()
        )
        .await
        .is_err());
        let missing = root.join("does-not-exist");
        assert!(search_local(
            &missing,
            "match",
            SearchLimits::default(),
            &SearchCancel::default()
        )
        .await
        .is_err());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn search_manager_registers_cancels_and_cleans_up() {
        let manager = SearchManager::default();
        let guard = manager.register("search-1").expect("register search");
        let cancel = guard.cancel_signal().expect("registered signal");
        assert!(!cancel.is_cancelled());
        assert!(manager.cancel("search-1"));
        assert!(cancel.is_cancelled());
        assert!(!manager.cancel("missing"));
        assert!(manager.register("search-1").is_err());
        drop(guard);
        assert!(manager.register("search-1").is_ok());
        assert!(manager.register("   ").is_err());
        assert_eq!(MAX_SEARCH_RESULTS, 500);
        assert_eq!(MAX_SEARCH_DIRECTORIES, 2_000);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn skips_symlinks_and_does_not_traverse_them() {
        use std::os::unix::fs::symlink;

        let root = temp_root("symlinks");
        let target_dir = root.join("target-match");
        std::fs::create_dir_all(&target_dir).expect("create target dir");
        std::fs::write(target_dir.join("match-inside.txt"), b"inside").expect("write target file");
        std::fs::create_dir_all(root.join("search-root")).expect("create search root");
        symlink(&target_dir, root.join("search-root").join("linked-dir")).expect("create dir link");
        symlink(
            target_dir.join("match-inside.txt"),
            root.join("search-root").join("linked-match.txt"),
        )
        .expect("create file link");

        let outcome = search_local(
            &root.join("search-root"),
            "match",
            SearchLimits::default(),
            &SearchCancel::default(),
        )
        .await
        .expect("search succeeds");

        assert!(outcome.results.is_empty());
        assert_eq!(outcome.scanned_directories, 1);
        assert_eq!(outcome.scanned_entries, 0);

        let _ = std::fs::remove_dir_all(root);
    }
}
