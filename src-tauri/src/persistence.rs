use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tokio::sync::Mutex;

const APP_DATA_FILE: &str = "mobaxtauri-data.json";
const CURRENT_SCHEMA_VERSION: u32 = 6;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppDataDocument {
    pub schema_version: u32,
    pub sessions: Vec<Value>,
    pub folders: Vec<Value>,
    pub snippets: Vec<Value>,
    pub workspaces: Vec<Value>,
    pub connection_history: Vec<Value>,
    /// Layout of the last session for the optional restore-on-launch setting.
    #[serde(default)]
    pub last_workspace: Option<Value>,
}

#[derive(Default)]
pub struct PersistenceService {
    write_lock: Mutex<()>,
}

impl PersistenceService {
    pub async fn load(&self, app_handle: &AppHandle) -> Result<Option<AppDataDocument>, String> {
        let path = data_path(app_handle)?;
        let backup_path = backup_path(&path);

        if path.exists() {
            return read_document(&path).map(Some);
        }
        if backup_path.exists() {
            return read_document(&backup_path).map(Some);
        }
        Ok(None)
    }

    pub async fn save(
        &self,
        app_handle: &AppHandle,
        mut document: AppDataDocument,
    ) -> Result<(), String> {
        let _guard = self.write_lock.lock().await;
        document.schema_version = CURRENT_SCHEMA_VERSION;
        strip_transient_session_fields(&mut document.sessions);

        let path = data_path(app_handle)?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|error| format!("Failed to create app data directory: {error}"))?;
        }

        write_document_atomically(&path, &document)
    }
}

fn data_path(app_handle: &AppHandle) -> Result<PathBuf, String> {
    app_handle
        .path()
        .app_data_dir()
        .map(|directory| directory.join(APP_DATA_FILE))
        .map_err(|error| format!("Failed to resolve app data directory: {error}"))
}

fn backup_path(path: &Path) -> PathBuf {
    path.with_extension("json.backup")
}

fn temporary_path(path: &Path) -> PathBuf {
    path.with_extension("json.tmp")
}

fn validate(document: AppDataDocument) -> Result<AppDataDocument, String> {
    if document.schema_version != CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported app data schema version: {}",
            document.schema_version
        ));
    }
    Ok(document)
}

/// v2 stores workspace membership as `configIds` plus `activeIndex`,
/// because multiple tabs may now share one saved profile. v3 adds the pane
/// grid, expressed as indices into `configIds`. v4 adds the draggable
/// pane-split ratios, defaulted to half-half. v5 adds the optional
/// last-workspace snapshot for restore-on-launch. v6 adds a `savedAt`
/// timestamp to saved workspaces and the last-workspace snapshot.
fn migrate(mut document: AppDataDocument) -> AppDataDocument {
    if document.schema_version == 1 {
        for workspace in &mut document.workspaces {
            migrate_workspace(workspace);
        }
        document.schema_version = 2;
    }
    if document.schema_version == 2 {
        for workspace in &mut document.workspaces {
            migrate_workspace_panes(workspace);
        }
        document.schema_version = 3;
    }
    if document.schema_version == 3 {
        for workspace in &mut document.workspaces {
            migrate_workspace_split_ratios(workspace);
        }
        document.schema_version = 4;
    }
    if document.schema_version == 4 {
        document.schema_version = 5;
    }
    if document.schema_version == 5 {
        for workspace in &mut document.workspaces {
            migrate_workspace_saved_at(workspace);
        }
        if let Some(last_workspace) = document.last_workspace.as_mut() {
            migrate_workspace_saved_at(last_workspace);
        }
        document.schema_version = 6;
    }
    document
}

fn migrate_workspace(workspace: &mut Value) {
    let Some(object) = workspace.as_object_mut() else {
        return;
    };
    if !object.contains_key("configIds") {
        let config_ids = object
            .remove("sessionIds")
            .unwrap_or_else(|| Value::Array(Vec::new()));
        object.insert("configIds".to_string(), config_ids);
    }
    if !object.contains_key("activeIndex") {
        let active_config = object
            .get("activeSessionId")
            .and_then(Value::as_str)
            .map(str::to_string);
        let index = active_config
            .as_deref()
            .and_then(|active| {
                object
                    .get("configIds")
                    .and_then(Value::as_array)
                    .and_then(|ids| ids.iter().position(|id| id.as_str() == Some(active)))
            })
            .unwrap_or(0);
        object.insert("activeIndex".to_string(), serde_json::json!(index));
    }
    object.remove("activeSessionId");
}

fn migrate_workspace_panes(workspace: &mut Value) {
    let Some(object) = workspace.as_object_mut() else {
        return;
    };
    if !object.contains_key("paneIndices") {
        let active_index = object
            .get("activeIndex")
            .and_then(Value::as_u64)
            .unwrap_or(0);
        object.insert("paneIndices".to_string(), serde_json::json!([active_index]));
    }
    if !object.contains_key("activePaneIndex") {
        object.insert("activePaneIndex".to_string(), serde_json::json!(0));
    }
    if !object.contains_key("paneLayout") {
        object.insert("paneLayout".to_string(), serde_json::json!("columns"));
    }
}

fn migrate_workspace_split_ratios(workspace: &mut Value) {
    let Some(object) = workspace.as_object_mut() else {
        return;
    };
    if !object.contains_key("paneSplitRatios") {
        object.insert(
            "paneSplitRatios".to_string(),
            serde_json::json!({ "columnRatio": 0.5, "rowRatio": 0.5 }),
        );
    }
}

/// Epoch-millisecond workspace IDs carry their creation time; legacy or
/// synthetic IDs fall back to 0 so the UI can show "never" / unknown.
fn migrate_workspace_saved_at(workspace: &mut Value) {
    let Some(object) = workspace.as_object_mut() else {
        return;
    };
    if object.contains_key("savedAt") {
        return;
    }
    let timestamp = object
        .get("id")
        .and_then(Value::as_str)
        .and_then(|id| id.strip_prefix("workspace-"))
        .and_then(|suffix| suffix.parse::<u64>().ok())
        .filter(|millis| *millis >= 1_000_000_000_000)
        .and_then(|millis| i64::try_from(millis).ok())
        .map(Value::from)
        .unwrap_or_else(|| Value::from(0));
    object.insert("savedAt".to_string(), timestamp);
}

fn read_document(path: &Path) -> Result<AppDataDocument, String> {
    let content = std::fs::read_to_string(path)
        .map_err(|error| format!("Failed to read app data: {error}"))?;
    let document = serde_json::from_str(&content)
        .map_err(|error| format!("Failed to parse app data: {error}"))?;
    validate(migrate(document))
}

fn write_document_atomically(path: &Path, document: &AppDataDocument) -> Result<(), String> {
    let temporary = temporary_path(path);
    let backup = backup_path(path);
    let content = serde_json::to_vec_pretty(document)
        .map_err(|error| format!("Failed to serialize app data: {error}"))?;

    std::fs::write(&temporary, content)
        .map_err(|error| format!("Failed to write temporary app data: {error}"))?;

    // std::fs::rename replaces an existing destination on every platform
    // (Windows uses MoveFileEx with MOVEFILE_REPLACE_EXISTING), so the
    // old copy-backup/remove dance is unnecessary. The old file remains
    // intact if the write or rename fails midway.
    if let Err(error) = std::fs::rename(&temporary, path) {
        let _ = std::fs::remove_file(&temporary);
        return Err(format!("Failed to commit app data: {error}"));
    }

    // Leftovers from writes made by older versions using a .backup file.
    if backup.exists() {
        let _ = std::fs::remove_file(&backup);
    }
    Ok(())
}

fn strip_transient_session_fields(sessions: &mut [Value]) {
    for session in sessions {
        if let Some(object) = session.as_object_mut() {
            for field in [
                "password",
                "status",
                "error",
                "lastActivity",
                "health",
                "healthHistory",
                "hasBell",
            ] {
                object.remove(field);
            }
        }
    }
}

/// What a selective backup export should carry: one session (plus its
/// parent folder for membership restore) or one folder with all members.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BackupSelection {
    Session(String),
    Folder(String),
}

/// Reflect the shape `useExportImport.ts` writes for full backups, so the
/// existing merge import accepts the filtered file unchanged.
pub fn build_backup_export(
    document: &AppDataDocument,
    selection: &BackupSelection,
    exported_at: &str,
) -> Option<(Value, usize)> {
    let selected_sessions: Vec<Value> = match selection {
        BackupSelection::Folder(folder_id) => document
            .sessions
            .iter()
            .filter(|session| session.get("folderId").and_then(Value::as_str) == Some(folder_id))
            .cloned()
            .collect(),
        BackupSelection::Session(session_id) => document
            .sessions
            .iter()
            .filter(|session| session.get("id").and_then(Value::as_str) == Some(session_id))
            .cloned()
            .collect(),
    };
    if selected_sessions.is_empty() {
        return None;
    }

    let selected_folders: Vec<Value> = match selection {
        BackupSelection::Folder(folder_id) => document
            .folders
            .iter()
            .filter(|folder| folder.get("id").and_then(Value::as_str) == Some(folder_id))
            .cloned()
            .collect(),
        BackupSelection::Session(_) => {
            let parent_folder_id = selected_sessions
                .first()
                .and_then(|session| session.get("folderId"))
                .and_then(Value::as_str);
            match parent_folder_id {
                Some(folder_id) => document
                    .folders
                    .iter()
                    .filter(|folder| folder.get("id").and_then(Value::as_str) == Some(folder_id))
                    .cloned()
                    .collect(),
                None => Vec::new(),
            }
        }
    };

    let mut sessions = selected_sessions;
    strip_transient_session_fields(&mut sessions);

    let export = serde_json::json!({
        "version": 1,
        "app": "mobaxtauri",
        "exportedAt": exported_at,
        "sessions": sessions,
        "folders": selected_folders,
    });
    Some((export, sessions.len()))
}

#[cfg(test)]
mod tests {
    use super::{
        build_backup_export, migrate, strip_transient_session_fields, validate, AppDataDocument,
        BackupSelection, CURRENT_SCHEMA_VERSION,
    };
    use serde_json::json;

    fn document(schema_version: u32) -> AppDataDocument {
        AppDataDocument {
            schema_version,
            sessions: vec![],
            folders: vec![],
            snippets: vec![],
            workspaces: vec![],
            connection_history: vec![],
            last_workspace: None,
        }
    }

    fn sample_document() -> AppDataDocument {
        let mut doc = document(1);
        doc.folders = vec![json!({ "id": "f1", "name": "Prod" })];
        doc.sessions = vec![
            json!({
                "id": "s1",
                "folderId": "f1",
                "password": "secret",
                "status": "connected",
                "healthHistory": [],
                "host": "h1"
            }),
            json!({ "id": "s2", "folderId": "f1", "host": "h2" }),
            json!({ "id": "s3", "host": "h3" }),
        ];
        doc
    }

    #[test]
    fn rejects_unknown_schema_versions() {
        assert!(validate(document(7)).is_err());
        assert!(validate(document(1)).is_err());
        assert!(validate(document(CURRENT_SCHEMA_VERSION)).is_ok());
    }

    #[test]
    fn migrates_v4_documents_to_latest() {
        let mut doc = document(4);
        doc.workspaces = vec![json!({
            "id": "workspace-1",
            "name": "Production",
            "configIds": ["ssh-prod"],
            "activeIndex": 0,
            "paneIndices": [0],
            "activePaneIndex": 0,
            "paneLayout": "columns",
            "paneSplitRatios": { "columnRatio": 0.5, "rowRatio": 0.5 }
        })];

        let migrated = migrate(doc);
        validate(migrated.clone()).expect("migrated document must validate");
        assert_eq!(migrated.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(migrated.last_workspace, None);
        assert_eq!(migrated.workspaces[0]["savedAt"], 0);
    }

    #[test]
    fn migrates_v5_workspaces_to_saved_at() {
        let mut doc = document(5);
        doc.workspaces = vec![
            json!({
                "id": "workspace-1735689600000",
                "name": "Recent",
                "configIds": ["ssh-prod"],
                "activeIndex": 0,
                "paneIndices": [0],
                "activePaneIndex": 0,
                "paneLayout": "columns",
                "paneSplitRatios": { "columnRatio": 0.5, "rowRatio": 0.5 }
            }),
            json!({
                "id": "workspace-42",
                "name": "Synthetic",
                "configIds": ["ssh-db"],
                "activeIndex": 0,
                "paneIndices": [0],
                "activePaneIndex": 0,
                "paneLayout": "columns",
                "paneSplitRatios": { "columnRatio": 0.5, "rowRatio": 0.5 }
            }),
            json!({
                "id": "legacy-workspace",
                "name": "Legacy",
                "configIds": ["ssh-web"],
                "activeIndex": 0,
                "paneIndices": [0],
                "activePaneIndex": 0,
                "paneLayout": "columns",
                "paneSplitRatios": { "columnRatio": 0.5, "rowRatio": 0.5 }
            }),
        ];
        doc.last_workspace = Some(json!({
            "id": "workspace-1735776000000",
            "name": "Last",
            "configIds": ["ssh-prod"],
            "activeIndex": 0,
            "paneIndices": [0],
            "activePaneIndex": 0,
            "paneLayout": "columns",
            "paneSplitRatios": { "columnRatio": 0.5, "rowRatio": 0.5 }
        }));

        let migrated = migrate(doc);
        validate(migrated.clone()).expect("migrated document must validate");
        assert_eq!(migrated.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(migrated.workspaces[0]["savedAt"], 1_735_689_600_000_i64);
        assert_eq!(migrated.workspaces[1]["savedAt"], 0);
        assert_eq!(migrated.workspaces[2]["savedAt"], 0);
        assert_eq!(
            migrated.last_workspace.expect("last workspace")["savedAt"],
            1_735_776_000_000_i64
        );
    }

    #[test]
    fn migration_keeps_existing_saved_at() {
        let mut doc = document(5);
        doc.workspaces = vec![json!({
            "id": "workspace-1735689600000",
            "name": "Recent",
            "savedAt": 1_700_000_000_000_i64,
            "configIds": ["ssh-prod"],
            "activeIndex": 0,
            "paneIndices": [0],
            "activePaneIndex": 0,
            "paneLayout": "columns",
            "paneSplitRatios": { "columnRatio": 0.5, "rowRatio": 0.5 }
        })];

        let migrated = migrate(doc);
        assert_eq!(migrated.workspaces[0]["savedAt"], 1_700_000_000_000_i64);
    }

    #[test]
    fn migrates_v1_workspaces_to_config_ids() {
        let mut doc = document(1);
        doc.workspaces = vec![json!({
            "id": "workspace-1",
            "name": "Production",
            "sessionIds": ["ssh-prod", "ssh-db"],
            "activeSessionId": "ssh-db"
        })];

        let migrated = migrate(doc);
        validate(migrated.clone()).expect("migrated document must validate");
        assert_eq!(migrated.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(
            migrated.workspaces[0],
            json!({
                "id": "workspace-1",
                "name": "Production",
                "configIds": ["ssh-prod", "ssh-db"],
                "activeIndex": 1,
                "paneIndices": [1],
                "activePaneIndex": 0,
                "paneLayout": "columns",
                "paneSplitRatios": { "columnRatio": 0.5, "rowRatio": 0.5 },
                "savedAt": 0
            })
        );
    }

    #[test]
    fn migrates_v2_workspaces_to_pane_indices() {
        let mut doc = document(2);
        doc.workspaces = vec![json!({
            "id": "workspace-1",
            "name": "Production",
            "configIds": ["ssh-prod", "ssh-db"],
            "activeIndex": 1
        })];

        let migrated = migrate(doc);
        validate(migrated.clone()).expect("migrated document must validate");
        assert_eq!(migrated.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(
            migrated.workspaces[0],
            json!({
                "id": "workspace-1",
                "name": "Production",
                "configIds": ["ssh-prod", "ssh-db"],
                "activeIndex": 1,
                "paneIndices": [1],
                "activePaneIndex": 0,
                "paneLayout": "columns",
                "paneSplitRatios": { "columnRatio": 0.5, "rowRatio": 0.5 },
                "savedAt": 0
            })
        );
    }

    #[test]
    fn migrates_v3_workspaces_to_split_ratios() {
        let mut doc = document(3);
        doc.workspaces = vec![json!({
            "id": "workspace-1",
            "name": "Production",
            "configIds": ["ssh-prod"],
            "activeIndex": 0,
            "paneIndices": [0],
            "activePaneIndex": 0,
            "paneLayout": "columns"
        })];

        let migrated = migrate(doc);
        validate(migrated.clone()).expect("migrated document must validate");
        assert_eq!(migrated.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(
            migrated.workspaces[0]["paneSplitRatios"],
            json!({ "columnRatio": 0.5, "rowRatio": 0.5 })
        );
    }

    #[test]
    fn migration_keeps_existing_split_ratios() {
        let mut doc = document(3);
        doc.workspaces = vec![json!({
            "id": "workspace-1",
            "name": "Production",
            "configIds": ["ssh-prod"],
            "activeIndex": 0,
            "paneIndices": [0],
            "activePaneIndex": 0,
            "paneLayout": "columns",
            "paneSplitRatios": { "columnRatio": 0.7, "rowRatio": 0.3 }
        })];

        let migrated = migrate(doc);
        assert_eq!(
            migrated.workspaces[0]["paneSplitRatios"],
            json!({ "columnRatio": 0.7, "rowRatio": 0.3 })
        );
    }

    #[test]
    fn strips_secrets_and_runtime_session_state() {
        let mut sessions = vec![json!({
            "id": "ssh-production",
            "name": "Production",
            "password": "secret",
            "status": "connected",
            "health": { "cpu": 10 },
            "host": "example.com"
        })];

        strip_transient_session_fields(&mut sessions);

        assert_eq!(
            sessions[0],
            json!({
                "id": "ssh-production",
                "name": "Production",
                "host": "example.com"
            })
        );
    }

    #[test]
    fn session_selection_exports_session_and_parent_folder() {
        let (export, count) = build_backup_export(
            &sample_document(),
            &BackupSelection::Session("s1".to_string()),
            "2026-01-01T00:00:00.000Z",
        )
        .expect("selection must match a session");

        assert_eq!(count, 1);
        let sessions = export["sessions"].as_array().expect("sessions array");
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0]["id"], "s1");
        assert!(sessions[0].get("password").is_none());
        assert!(sessions[0].get("healthHistory").is_none());
        let folders = export["folders"].as_array().expect("folders array");
        assert_eq!(folders.len(), 1);
        assert_eq!(folders[0]["id"].as_str(), Some("f1"));
        assert_eq!(export["app"], "mobaxtauri");
        assert_eq!(export["version"], 1);
    }

    #[test]
    fn folder_selection_exports_folder_and_members() {
        let (export, count) = build_backup_export(
            &sample_document(),
            &BackupSelection::Folder("f1".to_string()),
            "2026-01-01T00:00:00.000Z",
        )
        .expect("selection must match a folder");

        assert_eq!(count, 2);
        let sessions = export["sessions"].as_array().expect("sessions array");
        assert_eq!(sessions.len(), 2);
        let folders = export["folders"].as_array().expect("folders array");
        assert_eq!(folders.len(), 1);
        assert_eq!(folders[0]["id"].as_str(), Some("f1"));
    }

    #[test]
    fn unknown_selections_export_nothing() {
        assert!(build_backup_export(
            &sample_document(),
            &BackupSelection::Session("missing".to_string()),
            "2026-01-01T00:00:00.000Z"
        )
        .is_none());
        assert!(build_backup_export(
            &sample_document(),
            &BackupSelection::Folder("missing".to_string()),
            "2026-01-01T00:00:00.000Z"
        )
        .is_none());
    }
}
