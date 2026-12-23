use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, Runtime};
use tokio::sync::Mutex;

pub const COMMAND_HISTORY_FILE: &str = "command-history.json";
const SCHEMA_VERSION: u32 = 1;
const MAX_UNPINNED_ENTRIES: usize = 2000;
const MAX_COMMAND_CHARS: usize = 4000;
const DEFAULT_SEARCH_LIMIT: usize = 200;
const MAX_SEARCH_LIMIT: usize = 500;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CommandHistoryEntry {
    pub id: String,
    pub command: String,
    pub session_id: String,
    pub session_name: String,
    pub session_kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i32>,
    #[serde(default)]
    pub pinned: bool,
    pub timestamp: u64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandHistoryRecordInput {
    pub command: String,
    #[serde(default)]
    pub session_id: String,
    #[serde(default)]
    pub session_name: String,
    #[serde(default)]
    pub session_kind: String,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub exit_code: Option<i32>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandHistoryQuery {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub pinned_only: bool,
    #[serde(default)]
    pub limit: Option<u32>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CommandHistoryStatus {
    pub enabled: bool,
    pub skip_sensitive: bool,
    pub count: usize,
    pub pinned_count: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CommandHistoryFile {
    #[serde(default = "default_schema_version")]
    schema_version: u32,
    #[serde(default)]
    enabled: bool,
    #[serde(default = "default_true")]
    skip_sensitive: bool,
    #[serde(default)]
    entries: Vec<CommandHistoryEntry>,
}

impl Default for CommandHistoryFile {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            enabled: false,
            skip_sensitive: true,
            entries: Vec::new(),
        }
    }
}

fn default_schema_version() -> u32 {
    SCHEMA_VERSION
}

fn default_true() -> bool {
    true
}

fn status_for(file: &CommandHistoryFile) -> CommandHistoryStatus {
    CommandHistoryStatus {
        enabled: file.enabled,
        skip_sensitive: file.skip_sensitive,
        count: file.entries.len(),
        pinned_count: file.entries.iter().filter(|entry| entry.pinned).count(),
    }
}

fn normalize_command(raw: &str) -> Option<String> {
    if raw.trim().is_empty() {
        return None;
    }
    let command = raw.trim_end_matches(['\r', '\n']).trim_end().to_string();
    if command.is_empty() || command.chars().count() > MAX_COMMAND_CHARS {
        return None;
    }
    Some(command)
}

fn normalized_optional(value: Option<String>) -> Option<String> {
    value
        .map(|item| item.trim().to_string())
        .filter(|item| !item.is_empty())
}

/// Conservative privacy filter: skip commands that clearly carry secrets.
/// Commands are never rewritten or partially stored.
pub fn looks_sensitive(command: &str) -> bool {
    let lower = command.to_lowercase();
    const SENSITIVE_FLAGS: &[&str] = &[
        "--password",
        "--passwd",
        "--token",
        "--secret",
        "--api-key",
        "--apikey",
        "--access-key",
        "--private-key",
    ];
    for flag in SENSITIVE_FLAGS {
        let mut rest = lower.as_str();
        while let Some(position) = rest.find(flag) {
            let before = rest[..position].chars().last();
            let boundary_before = before.is_none_or(|character| {
                character.is_whitespace() || matches!(character, '"' | '\'' | '(')
            });
            let after = &rest[position + flag.len()..];
            let boundary_after = after.chars().next().is_none_or(|character| {
                character == '=' || character.is_whitespace() || matches!(character, '"' | '\'')
            });
            if boundary_before && boundary_after {
                return true;
            }
            rest = after;
        }
    }

    let tokens: Vec<&str> = lower
        .split(|character: char| character.is_whitespace() || character == ';' || character == '&')
        .filter(|token| !token.is_empty())
        .collect();
    for token in &tokens {
        if let Some((key, _value)) = token.split_once('=') {
            let key = key.trim_start_matches("--");
            let key = key.trim_matches(|character| matches!(character, '"' | '\'' | '(' | ')'));
            if key == "password"
                || key == "passwd"
                || key == "token"
                || key == "secret"
                || key == "api_key"
                || key == "apikey"
                || key == "access_key"
                || key == "secret_key"
                || key == "private_key"
                || key == "client_secret"
                || key == "database_url"
                || key.ends_with("_password")
                || key.ends_with("_token")
                || key.ends_with("_secret")
                || key.ends_with("_api_key")
                || key.ends_with("_access_key")
            {
                return true;
            }
        }
    }

    if tokens
        .first()
        .is_some_and(|token| token.ends_with("sshpass"))
    {
        let has_password_flag = tokens
            .iter()
            .skip(1)
            .any(|token| *token == "-p" || token.starts_with("-p"));
        if has_password_flag {
            return true;
        }
    }

    let is_curl = tokens
        .iter()
        .any(|token| token.ends_with("curl") || token.ends_with("curl.exe"));
    if is_curl {
        for (index, token) in tokens.iter().enumerate() {
            if *token == "-u" || *token == "--user" {
                if tokens
                    .get(index + 1)
                    .is_some_and(|value| value.contains(':'))
                {
                    return true;
                }
            } else if token
                .strip_prefix("--user=")
                .or_else(|| token.strip_prefix("-u"))
                .is_some_and(|value| value.contains(':'))
            {
                return true;
            }
        }
    }
    false
}

fn prune_entries(entries: &mut Vec<CommandHistoryEntry>) {
    let mut unpinned: Vec<(u64, usize)> = entries
        .iter()
        .enumerate()
        .filter(|(_, entry)| !entry.pinned)
        .map(|(index, entry)| (entry.timestamp, index))
        .collect();
    if unpinned.len() <= MAX_UNPINNED_ENTRIES {
        return;
    }
    unpinned.sort_unstable();
    let remove: HashSet<usize> = unpinned[..unpinned.len() - MAX_UNPINNED_ENTRIES]
        .iter()
        .map(|(_, index)| *index)
        .collect();
    let mut index = 0;
    entries.retain(|_| {
        let keep = !remove.contains(&index);
        index += 1;
        keep
    });
}

fn search_entries(
    entries: &[CommandHistoryEntry],
    query: &CommandHistoryQuery,
) -> Vec<CommandHistoryEntry> {
    let terms: Vec<String> = query
        .text
        .split_whitespace()
        .map(str::to_lowercase)
        .collect();
    let limit = query
        .limit
        .map(|value| value as usize)
        .unwrap_or(DEFAULT_SEARCH_LIMIT)
        .clamp(1, MAX_SEARCH_LIMIT);
    let scope = query
        .session_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let mut matched: Vec<&CommandHistoryEntry> = entries
        .iter()
        .filter(|entry| {
            if query.pinned_only && !entry.pinned {
                return false;
            }
            if scope.is_some_and(|value| entry.session_id != value) {
                return false;
            }
            if terms.is_empty() {
                return true;
            }
            let haystack = format!(
                "{} {} {}",
                entry.command,
                entry.session_name,
                entry.cwd.as_deref().unwrap_or("")
            )
            .to_lowercase();
            terms.iter().all(|term| haystack.contains(term))
        })
        .collect();
    matched.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then_with(|| b.timestamp.cmp(&a.timestamp))
            .then_with(|| b.id.cmp(&a.id))
    });
    matched.truncate(limit);
    matched.into_iter().cloned().collect()
}

#[derive(Default)]
pub struct CommandHistoryService {
    path: Arc<StdMutex<Option<PathBuf>>>,
    state: Arc<Mutex<Option<LoadedHistory>>>,
    counter: Arc<AtomicU64>,
}

impl Clone for CommandHistoryService {
    fn clone(&self) -> Self {
        Self {
            path: Arc::clone(&self.path),
            state: Arc::clone(&self.state),
            counter: Arc::clone(&self.counter),
        }
    }
}

struct LoadedHistory {
    path: PathBuf,
    file: CommandHistoryFile,
}

impl CommandHistoryService {
    /// Store pre-pointed at `path` for unit tests and isolated tooling.
    pub fn with_path(path: PathBuf) -> Self {
        Self {
            path: Arc::new(StdMutex::new(Some(path))),
            state: Arc::new(Mutex::new(None)),
            counter: Arc::new(AtomicU64::new(0)),
        }
    }

    pub fn attach<R: Runtime>(&self, app_handle: &AppHandle<R>) {
        match app_handle
            .path()
            .app_data_dir()
            .map(|directory| directory.join(COMMAND_HISTORY_FILE))
        {
            Ok(path) => {
                if let Ok(mut guard) = self.path.lock() {
                    *guard = Some(path);
                }
            }
            Err(error) => {
                log::warn!("Failed to resolve command history path: {error}");
            }
        }
    }

    pub async fn status(&self) -> Result<CommandHistoryStatus, String> {
        self.ensure_loaded().await?;
        let state = self.state.lock().await;
        let loaded = state.as_ref().ok_or("Command history is unavailable")?;
        Ok(status_for(&loaded.file))
    }

    pub async fn set_enabled(&self, enabled: bool) -> Result<CommandHistoryStatus, String> {
        self.update_settings(|file| {
            let changed = file.enabled != enabled;
            file.enabled = enabled;
            changed
        })
        .await
    }

    pub async fn set_skip_sensitive(
        &self,
        skip_sensitive: bool,
    ) -> Result<CommandHistoryStatus, String> {
        self.update_settings(|file| {
            let changed = file.skip_sensitive != skip_sensitive;
            file.skip_sensitive = skip_sensitive;
            changed
        })
        .await
    }

    async fn update_settings(
        &self,
        update: impl FnOnce(&mut CommandHistoryFile) -> bool,
    ) -> Result<CommandHistoryStatus, String> {
        self.ensure_loaded().await?;
        let mut state = self.state.lock().await;
        let loaded = state.as_mut().ok_or("Command history is unavailable")?;
        let changed = update(&mut loaded.file);
        if changed {
            persist(loaded).await?;
        }
        Ok(status_for(&loaded.file))
    }

    pub async fn record(
        &self,
        input: CommandHistoryRecordInput,
    ) -> Result<Option<CommandHistoryEntry>, String> {
        let Some(command) = normalize_command(&input.command) else {
            return Ok(None);
        };
        self.ensure_loaded().await?;
        let mut state = self.state.lock().await;
        let loaded = state.as_mut().ok_or("Command history is unavailable")?;
        if !loaded.file.enabled {
            return Ok(None);
        }
        if loaded.file.skip_sensitive && looks_sensitive(&command) {
            return Ok(None);
        }
        let timestamp = now_millis();
        let id = loop {
            let candidate = format!(
                "cmd-{timestamp}-{}",
                self.counter.fetch_add(1, Ordering::Relaxed)
            );
            if !loaded
                .file
                .entries
                .iter()
                .any(|entry| entry.id == candidate)
            {
                break candidate;
            }
        };
        let session_id = input.session_id.trim();
        let session_id = if session_id.is_empty() {
            "unknown".to_string()
        } else {
            session_id.to_string()
        };
        let session_name = input.session_name.trim();
        let session_kind = input.session_kind.trim();
        let entry = CommandHistoryEntry {
            id,
            command,
            session_id: session_id.clone(),
            session_name: if session_name.is_empty() {
                session_id
            } else {
                session_name.to_string()
            },
            session_kind: if session_kind.is_empty() {
                "unknown".to_string()
            } else {
                session_kind.to_string()
            },
            cwd: normalized_optional(input.cwd),
            exit_code: input.exit_code,
            pinned: false,
            timestamp,
        };
        loaded.file.entries.push(entry.clone());
        prune_entries(&mut loaded.file.entries);
        persist(loaded).await?;
        Ok(Some(entry))
    }

    pub async fn search(
        &self,
        query: CommandHistoryQuery,
    ) -> Result<Vec<CommandHistoryEntry>, String> {
        self.ensure_loaded().await?;
        let state = self.state.lock().await;
        let loaded = state.as_ref().ok_or("Command history is unavailable")?;
        Ok(search_entries(&loaded.file.entries, &query))
    }

    pub async fn set_pinned(&self, id: &str, pinned: bool) -> Result<bool, String> {
        self.ensure_loaded().await?;
        let mut state = self.state.lock().await;
        let loaded = state.as_mut().ok_or("Command history is unavailable")?;
        let Some(entry) = loaded.file.entries.iter_mut().find(|entry| entry.id == id) else {
            return Ok(false);
        };
        if entry.pinned != pinned {
            entry.pinned = pinned;
            persist(loaded).await?;
        }
        Ok(true)
    }

    pub async fn delete(&self, id: &str) -> Result<bool, String> {
        self.ensure_loaded().await?;
        let mut state = self.state.lock().await;
        let loaded = state.as_mut().ok_or("Command history is unavailable")?;
        let before = loaded.file.entries.len();
        loaded.file.entries.retain(|entry| entry.id != id);
        let removed = loaded.file.entries.len() != before;
        if removed {
            persist(loaded).await?;
        }
        Ok(removed)
    }

    pub async fn clear_all(&self) -> Result<usize, String> {
        self.ensure_loaded().await?;
        let mut state = self.state.lock().await;
        let loaded = state.as_mut().ok_or("Command history is unavailable")?;
        let removed = loaded.file.entries.len();
        if removed > 0 {
            loaded.file.entries.clear();
            persist(loaded).await?;
        }
        Ok(removed)
    }

    async fn ensure_loaded(&self) -> Result<(), String> {
        let mut state = self.state.lock().await;
        if state.is_some() {
            return Ok(());
        }
        let path = self
            .path
            .lock()
            .map_err(|_| "Command history path is unavailable".to_string())?
            .clone()
            .ok_or("Command history path is not initialized")?;
        let file = match tokio::fs::read_to_string(&path).await {
            Ok(json) => match serde_json::from_str::<CommandHistoryFile>(&json) {
                Ok(file) if file.schema_version == SCHEMA_VERSION => file,
                Ok(file) => {
                    log::warn!(
                        "Unsupported command history schema {}; starting fresh",
                        file.schema_version
                    );
                    CommandHistoryFile::default()
                }
                Err(error) => {
                    log::warn!("Failed to parse command history: {error}; starting fresh");
                    CommandHistoryFile::default()
                }
            },
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                CommandHistoryFile::default()
            }
            Err(error) => return Err(format!("Failed to read command history: {error}")),
        };
        *state = Some(LoadedHistory { path, file });
        Ok(())
    }
}

async fn persist(loaded: &LoadedHistory) -> Result<(), String> {
    if let Some(parent) = loaded.path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|error| format!("Failed to create command history directory: {error}"))?;
    }
    let content = serde_json::to_vec_pretty(&loaded.file)
        .map_err(|error| format!("Failed to serialize command history: {error}"))?;
    let temporary = loaded.path.with_extension("json.tmp");
    tokio::fs::write(&temporary, content)
        .await
        .map_err(|error| format!("Failed to write command history: {error}"))?;
    if let Err(error) = tokio::fs::rename(&temporary, &loaded.path).await {
        let _ = tokio::fs::remove_file(&temporary).await;
        return Err(format!("Failed to save command history: {error}"));
    }
    Ok(())
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::{
        looks_sensitive, prune_entries, search_entries, CommandHistoryEntry, CommandHistoryFile,
        CommandHistoryQuery, CommandHistoryRecordInput, CommandHistoryService,
        MAX_UNPINNED_ENTRIES,
    };
    use std::path::PathBuf;

    fn temp_path(name: &str) -> PathBuf {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or_default();
        std::env::temp_dir().join(format!(
            "mobaxtauri-command-history-{name}-{}-{stamp}.json",
            std::process::id()
        ))
    }

    fn input(command: &str) -> CommandHistoryRecordInput {
        CommandHistoryRecordInput {
            command: command.into(),
            session_id: "ssh-prod".into(),
            session_name: "Production".into(),
            session_kind: "ssh".into(),
            cwd: Some("/srv/app".into()),
            exit_code: Some(0),
        }
    }

    fn entry(id: &str, command: &str, timestamp: u64, pinned: bool) -> CommandHistoryEntry {
        CommandHistoryEntry {
            id: id.into(),
            command: command.into(),
            session_id: "ssh-prod".into(),
            session_name: "Production".into(),
            session_kind: "ssh".into(),
            cwd: Some("/srv/app".into()),
            exit_code: None,
            pinned,
            timestamp,
        }
    }

    #[test]
    fn skips_secret_looking_commands_but_allows_normal_commands() {
        for command in [
            "mysql --password=secret",
            "tool --token abc",
            "export API_KEY=abc",
            "PASSWORD=secret ./run",
            "FOO_TOKEN=123 launch",
            "sshpass -p hunter ssh host",
            "curl -u user:pass https://example.com",
            "curl --user=user:pass https://example.com",
        ] {
            assert!(looks_sensitive(command), "expected sensitive: {command}");
        }
        for command in [
            "ls -la",
            "cat --password-file secret.txt",
            "grep token README.md",
            "git commit -m 'fix token parser'",
            "curl https://example.com",
            "docker run -e PASSWORD image",
        ] {
            assert!(!looks_sensitive(command), "expected safe: {command}");
        }
    }

    #[test]
    fn prunes_oldest_unpinned_entries_and_keeps_pins() {
        let mut entries: Vec<CommandHistoryEntry> = (0..MAX_UNPINNED_ENTRIES + 3)
            .map(|index| entry(&format!("cmd-{index}"), "ls", index as u64, index == 0))
            .collect();
        entries.push(entry("pinned-old", "pwd", 1, true));
        prune_entries(&mut entries);
        assert_eq!(
            entries.iter().filter(|entry| !entry.pinned).count(),
            MAX_UNPINNED_ENTRIES
        );
        assert!(entries.iter().any(|entry| entry.id == "pinned-old"));
        assert!(entries.iter().any(|entry| entry.id == "cmd-0"));
        assert!(!entries.iter().any(|entry| entry.id == "cmd-1"));
        assert!(entries.iter().any(|entry| entry.id == "cmd-2002"));
    }

    #[test]
    fn search_filters_scopes_terms_and_sorts_pinned_first() {
        let mut older = entry("older", "git status", 100, false);
        older.session_id = "local".into();
        older.session_name = "Local Terminal".into();
        let entries = vec![
            older,
            entry("newer", "git log --oneline", 200, false),
            entry("pinned", "docker ps", 10, true),
        ];

        let all = search_entries(
            &entries,
            &CommandHistoryQuery {
                text: "git".into(),
                ..Default::default()
            },
        );
        assert_eq!(
            all.iter()
                .map(|entry| entry.id.as_str())
                .collect::<Vec<_>>(),
            vec!["newer", "older"]
        );

        let local = search_entries(
            &entries,
            &CommandHistoryQuery {
                session_id: Some("local".into()),
                ..Default::default()
            },
        );
        assert_eq!(local.len(), 1);
        assert_eq!(local[0].id, "older");

        let pinned = search_entries(
            &entries,
            &CommandHistoryQuery {
                pinned_only: true,
                ..Default::default()
            },
        );
        assert_eq!(pinned.len(), 1);
        assert_eq!(pinned[0].id, "pinned");

        let limited = search_entries(
            &entries,
            &CommandHistoryQuery {
                limit: Some(1),
                ..Default::default()
            },
        );
        assert_eq!(limited.len(), 1);
        assert_eq!(limited[0].id, "pinned");
    }

    #[tokio::test]
    async fn defaults_to_disabled_and_requires_opt_in() {
        let path = temp_path("opt-in");
        let service = CommandHistoryService::with_path(path.clone());
        let status = service.status().await.expect("status");
        assert!(!status.enabled);
        assert!(status.skip_sensitive);
        assert_eq!(status.count, 0);

        assert!(service.record(input("ls")).await.expect("record").is_none());
        let status = service.set_enabled(true).await.expect("enable");
        assert!(status.enabled);
        let recorded = service
            .record(input("ls -la\n"))
            .await
            .expect("record")
            .expect("stored");
        assert_eq!(recorded.command, "ls -la");
        assert_eq!(recorded.session_id, "ssh-prod");
        assert_eq!(recorded.cwd.as_deref(), Some("/srv/app"));
        assert_eq!(recorded.exit_code, Some(0));
        assert!(recorded.timestamp > 0);

        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn skips_sensitive_commands_until_filter_is_disabled() {
        let path = temp_path("sensitive");
        let service = CommandHistoryService::with_path(path.clone());
        service.set_enabled(true).await.expect("enable");
        assert!(service
            .record(input("mysql --password=secret"))
            .await
            .expect("record")
            .is_none());
        let status = service
            .set_skip_sensitive(false)
            .await
            .expect("disable filter");
        assert!(!status.skip_sensitive);
        assert!(service
            .record(input("mysql --password=secret"))
            .await
            .expect("record")
            .is_some());
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn pins_deletes_clears_and_persists_round_trip() {
        let path = temp_path("round-trip");
        let service = CommandHistoryService::with_path(path.clone());
        service.set_enabled(true).await.expect("enable");
        let first = service
            .record(input("docker ps"))
            .await
            .expect("record")
            .expect("stored");
        let second = service
            .record(input("df -h"))
            .await
            .expect("record")
            .expect("stored");
        assert!(service.set_pinned(&first.id, true).await.expect("pin"));

        let reloaded = CommandHistoryService::with_path(path.clone());
        let status = reloaded.status().await.expect("status");
        assert_eq!(status.count, 2);
        assert_eq!(status.pinned_count, 1);
        let results = reloaded
            .search(CommandHistoryQuery::default())
            .await
            .expect("search");
        assert_eq!(results[0].id, first.id);
        assert_eq!(results[1].id, second.id);
        assert!(reloaded.delete(&second.id).await.expect("delete"));
        assert!(!reloaded.delete("missing").await.expect("missing"));
        assert_eq!(reloaded.clear_all().await.expect("clear"), 1);
        assert_eq!(reloaded.status().await.expect("status").count, 0);
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn corrupt_file_starts_empty_and_is_replaced_on_write() {
        let path = temp_path("corrupt");
        std::fs::write(&path, "{ not valid json").expect("write corrupt file");
        let service = CommandHistoryService::with_path(path.clone());
        assert_eq!(service.status().await.expect("status").count, 0);
        service.set_enabled(true).await.expect("enable");
        assert!(service
            .record(input("pwd"))
            .await
            .expect("record")
            .is_some());
        let parsed: CommandHistoryFile =
            serde_json::from_str(&std::fs::read_to_string(&path).expect("read file"))
                .expect("valid file after write");
        assert_eq!(parsed.entries.len(), 1);
        let _ = std::fs::remove_file(path);
    }
}
