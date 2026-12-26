pub mod auth_prompts;
pub mod command_history;
mod credentials;
pub mod diagnostics;
mod diagnostics_report;
pub mod file_checksum;
pub mod file_search;
mod health;
pub mod known_hosts;
pub mod local_fs;
pub mod local_shell;
mod persistence;
pub mod port_forward;
mod recording;
pub mod session_log;
mod session_manager;
mod session_types;
mod sftp_conflict;
pub mod sftp_folder_resume;
pub mod sftp_permissions;
pub mod sftp_remove;
pub mod sftp_resume;
pub mod sftp_sync;
pub mod sftp_transfer;
pub mod sftp_utils;
pub mod ssh;
pub mod ssh_keys;
pub mod startup;
pub mod terminal_theme;
pub mod transfers;
mod vault_key;

use crate::auth_prompts::AuthPromptService;
use crate::command_history::{
    CommandHistoryEntry, CommandHistoryQuery, CommandHistoryRecordInput, CommandHistoryService,
    CommandHistoryStatus,
};
use crate::credentials::CredentialService;
use crate::file_checksum::{ChecksumResult, ChecksumVerification};
use crate::file_search::{SearchManager, SearchOutcome};
use crate::health::{collect_health, HealthSnapshot};
use crate::known_hosts::KnownHostsService;
use crate::local_shell::LocalShellManager;
use crate::persistence::{AppDataDocument, PersistenceService};
use crate::port_forward::ForwardManager;
use crate::session_manager::SessionManager;
use crate::session_types::{
    emit_ssh_health, emit_ssh_session_state, SshConnectRequest, SshDisconnectReason,
    SshSessionStatus,
};
use crate::ssh::SshSession;
use crate::ssh_keys::SshKeyService;
use crate::startup::{StartupReport, StartupService};
use crate::transfers::TransferManager;
use bytes::Bytes;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::Mutex;

pub struct AppState {
    pub ssh_sessions: SessionManager,
    pub sftp_sessions: Mutex<HashMap<String, std::sync::Arc<russh_sftp::client::SftpSession>>>,
    pub sftp_homes: Mutex<HashMap<String, String>>,
    pub diagnostics: crate::diagnostics::DiagnosticsService,
}

#[tauri::command]
fn set_health_interval(state: State<'_, AppState>, seconds: u64) -> Result<(), String> {
    if seconds != 0 && !matches!(seconds, 2 | 5 | 15 | 60) {
        return Err("Health interval must be 0, 2, 5, 15, or 60 seconds".into());
    }
    state
        .ssh_sessions
        .set_health_interval(if seconds == 0 { 86_400 } else { seconds });
    Ok(())
}

#[tauri::command]
fn set_health_visibility(state: State<'_, AppState>, visible: bool) -> Result<(), String> {
    state.ssh_sessions.set_health_visibility(visible);
    Ok(())
}

#[tauri::command]
async fn ssh_trust_host_key(
    app_handle: AppHandle,
    known_hosts: State<'_, KnownHostsService>,
    host: String,
    port: u16,
    key_type: String,
    fingerprint: String,
) -> Result<(), String> {
    known_hosts
        .trust(&app_handle, &host, port, key_type, fingerprint)
        .await
}

#[tauri::command]
async fn known_hosts_list(
    app_handle: AppHandle,
    known_hosts: State<'_, KnownHostsService>,
) -> Result<Vec<crate::known_hosts::KnownHost>, String> {
    known_hosts.list(&app_handle).await
}

#[tauri::command]
async fn known_hosts_export(
    app_handle: AppHandle,
    known_hosts: State<'_, KnownHostsService>,
    path: String,
) -> Result<usize, String> {
    known_hosts.export(&app_handle, &path).await
}

#[tauri::command]
async fn known_hosts_import(
    app_handle: AppHandle,
    known_hosts: State<'_, KnownHostsService>,
    path: String,
) -> Result<usize, String> {
    known_hosts.import(&app_handle, &path).await
}

#[tauri::command]
async fn known_hosts_remove(
    app_handle: AppHandle,
    known_hosts: State<'_, KnownHostsService>,
    host: String,
    port: u16,
) -> Result<bool, String> {
    known_hosts.remove(&app_handle, &host, port).await
}

#[tauri::command]
async fn command_history_status(
    history: State<'_, CommandHistoryService>,
) -> Result<CommandHistoryStatus, String> {
    history.status().await
}

#[tauri::command]
async fn command_history_set_enabled(
    history: State<'_, CommandHistoryService>,
    enabled: bool,
) -> Result<CommandHistoryStatus, String> {
    history.set_enabled(enabled).await
}

#[tauri::command]
async fn command_history_set_skip_sensitive(
    history: State<'_, CommandHistoryService>,
    skip_sensitive: bool,
) -> Result<CommandHistoryStatus, String> {
    history.set_skip_sensitive(skip_sensitive).await
}

#[tauri::command]
async fn command_history_record(
    history: State<'_, CommandHistoryService>,
    input: CommandHistoryRecordInput,
) -> Result<Option<CommandHistoryEntry>, String> {
    history.record(input).await
}

#[tauri::command]
async fn command_history_search(
    history: State<'_, CommandHistoryService>,
    query: CommandHistoryQuery,
) -> Result<Vec<CommandHistoryEntry>, String> {
    history.search(query).await
}

#[tauri::command]
async fn command_history_set_pinned(
    history: State<'_, CommandHistoryService>,
    id: String,
    pinned: bool,
) -> Result<bool, String> {
    history.set_pinned(&id, pinned).await
}

#[tauri::command]
async fn command_history_delete(
    history: State<'_, CommandHistoryService>,
    id: String,
) -> Result<bool, String> {
    history.delete(&id).await
}

#[tauri::command]
async fn command_history_clear_all(
    history: State<'_, CommandHistoryService>,
) -> Result<usize, String> {
    history.clear_all().await
}

#[tauri::command]
async fn ssh_key_list(
    app_handle: AppHandle,
    keys: State<'_, SshKeyService>,
) -> Result<Vec<crate::ssh_keys::SshKeyMetadata>, String> {
    keys.list(&app_handle).await
}

#[tauri::command]
async fn ssh_key_generate(
    app_handle: AppHandle,
    keys: State<'_, SshKeyService>,
    name: String,
    algorithm: String,
    comment: String,
    passphrase: Option<String>,
) -> Result<crate::ssh_keys::SshKeyMetadata, String> {
    keys.generate(&app_handle, name, algorithm, comment, passphrase)
        .await
}

#[tauri::command]
async fn ssh_key_register(
    app_handle: AppHandle,
    keys: State<'_, SshKeyService>,
    name: String,
    path: String,
) -> Result<crate::ssh_keys::SshKeyMetadata, String> {
    keys.register(&app_handle, name, path).await
}

#[tauri::command]
async fn ssh_key_remove(
    app_handle: AppHandle,
    keys: State<'_, SshKeyService>,
    id: String,
) -> Result<(), String> {
    keys.remove(&app_handle, &id).await
}

#[tauri::command]
async fn ssh_key_export(
    app_handle: AppHandle,
    keys: State<'_, SshKeyService>,
    id: String,
    destination: String,
) -> Result<(), String> {
    keys.export(&app_handle, &id, &destination).await
}

#[tauri::command]
async fn ssh_key_deploy(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    keys: State<'_, SshKeyService>,
    session_id: String,
    key_id: String,
) -> Result<(), String> {
    let public_key = keys.public_key(&app_handle, &key_id).await?;
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    let cached_home = state.sftp_homes.lock().await.get(&session_id).cloned();
    let home = match cached_home {
        Some(home) => home,
        None => {
            let resolved = sftp
                .canonicalize(".")
                .await
                .map_err(|error| format!("Failed to resolve the remote home folder: {error:?}"))?;
            state
                .sftp_homes
                .lock()
                .await
                .insert(session_id, resolved.clone());
            resolved
        }
    };
    crate::ssh_keys::deploy_public_key(&sftp, &home, &public_key).await
}

#[tauri::command]
async fn ssh_auth_respond(
    auth_prompts: State<'_, AuthPromptService>,
    session_id: String,
    responses: Vec<String>,
) -> Result<(), String> {
    auth_prompts.respond(&session_id, responses).await
}

#[tauri::command]
async fn ssh_auth_cancel(
    auth_prompts: State<'_, AuthPromptService>,
    session_id: String,
) -> Result<(), String> {
    auth_prompts.cancel(&session_id).await
}

#[tauri::command]
async fn credential_unlock(
    app_handle: AppHandle,
    credentials: State<'_, CredentialService>,
    master_password: Option<String>,
) -> Result<(), String> {
    credentials
        .unlock(&app_handle, master_password.as_deref())
        .await
}

#[tauri::command]
async fn credential_lock(credentials: State<'_, CredentialService>) -> Result<(), String> {
    credentials.lock().await;
    Ok(())
}

#[tauri::command]
async fn credential_save(
    app_handle: AppHandle,
    credentials: State<'_, CredentialService>,
    session_id: String,
    secret: String,
) -> Result<(), String> {
    credentials.save(&app_handle, &session_id, secret).await
}

#[tauri::command]
async fn credential_delete(
    app_handle: AppHandle,
    credentials: State<'_, CredentialService>,
    session_id: String,
) -> Result<(), String> {
    credentials.delete(&app_handle, &session_id).await
}

#[tauri::command]
async fn load_app_data(
    app_handle: AppHandle,
    persistence: State<'_, PersistenceService>,
) -> Result<Option<AppDataDocument>, String> {
    persistence.load(&app_handle).await
}

#[tauri::command]
async fn save_app_data(
    app_handle: AppHandle,
    persistence: State<'_, PersistenceService>,
    document: AppDataDocument,
) -> Result<(), String> {
    persistence.save(&app_handle, document).await
}

#[tauri::command]
async fn ssh_connect(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    credentials: State<'_, CredentialService>,
    known_hosts: State<'_, KnownHostsService>,
    forwards: State<'_, ForwardManager>,
    auth_prompts: State<'_, AuthPromptService>,
    request: SshConnectRequest,
) -> Result<String, String> {
    let connection_timeout = request.connection_timeout()?;
    let SshConnectRequest {
        session_id,
        host,
        port,
        user,
        password,
        private_key_path,
        key_passphrase,
        use_saved_credential,
        credential_session_id,
        use_agent,
        allow_keyboard_interactive,
        jump_session_id,
        startup_command,
        log_output,
        connection_timeout_secs: _,
    } = request;
    let credential_session_id = credential_session_id.unwrap_or_else(|| session_id.clone());
    log::info!("Attempting to connect to {}:{} as {}", host, port, user);
    emit_ssh_session_state(
        &app_handle,
        session_id.clone(),
        SshSessionStatus::Connecting,
        None,
        None,
    );

    let password = if password.is_none() && use_saved_credential {
        // A vault that needs its master password is treated like a missing
        // credential: the terminal prompts for the password so the user can
        // still connect manually.
        let stored = match credentials.get(&app_handle, &credential_session_id).await {
            Ok(stored) => stored,
            Err(error) if error.contains(crate::vault_key::MASTER_PASSWORD_REQUIRED) => {
                log::info!("Vault needs its master password; prompting for a manual password");
                None
            }
            Err(error) => return Err(error),
        };
        match stored {
            Some(secret) => Some(secret),
            None => {
                let message = "Saved credential is unavailable".to_string();
                emit_ssh_session_state(
                    &app_handle,
                    session_id,
                    SshSessionStatus::Failed,
                    Some(message.clone()),
                    None,
                );
                return Err(message);
            }
        }
    } else {
        password
    };

    // ProxyJump: open a direct-tcpip channel through the bastion session
    // and run the target's SSH handshake over it.
    let jump_stream = match jump_session_id.as_deref() {
        Some(jump_session_id) => {
            let jump_handle = state
                .ssh_sessions
                .connection_handle(jump_session_id)
                .await
                .map_err(|_| {
                    "Jump host session is not connected. Connect it before connecting through it."
                        .to_string()
                })?;
            let channel = jump_handle
                .channel_open_direct_tcpip(host.clone(), u32::from(port), "127.0.0.1", 0)
                .await
                .map_err(|error| format!("Jump host could not reach {host}:{port}: {error}"))?;
            Some(channel.into_stream())
        }
        None => None,
    };

    // Remote forwards registered for a previous connection would otherwise
    // leak into the new session sharing the same id.
    forwards.clear_remote_targets(&session_id).await;
    let remote_forwards = forwards.remote_targets(&session_id).await;

    let diagnostic_host = host.clone();
    let diagnostic_user = user.clone();
    let diagnostic_jump = jump_session_id.clone();
    // Opt-in session logging: a failed log file must not block connecting.
    let log_writer = if log_output {
        crate::session_log::open_session_log(&app_handle, &session_id).await
    } else {
        None
    };
    let connect_future = SshSession::connect_with_report(
        app_handle.clone(),
        session_id.clone(),
        host,
        port,
        user,
        password,
        private_key_path,
        key_passphrase,
        use_agent,
        allow_keyboard_interactive,
        auth_prompts.inner().clone(),
        startup_command,
        jump_stream,
        Arc::new(known_hosts.inner().clone()),
        remote_forwards,
        log_writer,
    );

    let (handle, channel_id, channel, sftp, report) =
        match tokio::time::timeout(connection_timeout, connect_future).await {
            Ok(Ok(res)) => res,
            Ok(Err(e)) => {
                log::error!("Connection error: {}", e);
                let message = format!("Connection failed: {e}");
                emit_ssh_session_state(
                    &app_handle,
                    session_id,
                    SshSessionStatus::Failed,
                    Some(message.clone()),
                    None,
                );
                return Err(message);
            }
            Err(_) => {
                let timeout_secs = connection_timeout.as_secs();
                log::error!("Connection timed out after {timeout_secs}s");
                let message = format!("Connection timed out after {timeout_secs} seconds");
                emit_ssh_session_state(
                    &app_handle,
                    session_id,
                    SshSessionStatus::Failed,
                    Some(message.clone()),
                    None,
                );
                return Err(message);
            }
        };

    log::info!("Successfully connected to session {}", session_id);

    // Clean up any existing session with the same ID
    state.ssh_sessions.remove(&session_id).await;
    state.sftp_sessions.lock().await.remove(&session_id);
    state.sftp_homes.lock().await.remove(&session_id);
    emit_ssh_health(&app_handle, session_id.clone(), None);

    state
        .ssh_sessions
        .insert(
            app_handle.clone(),
            session_id.clone(),
            handle,
            channel_id,
            channel,
        )
        .await;
    let sftp_home = sftp.canonicalize(".").await.ok();
    state
        .sftp_sessions
        .lock()
        .await
        .insert(session_id.clone(), std::sync::Arc::new(sftp));

    let connected_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or_default();
    state
        .diagnostics
        .record(crate::diagnostics::ConnectionDiagnostics {
            session_id: session_id.clone(),
            host: diagnostic_host,
            port,
            user: diagnostic_user,
            connected_at,
            timings: report.timings,
            auth_attempted: report.auth_attempted,
            auth_used: report.auth_used,
            server_banner: report.server_banner,
            host_key_type: report.host_key_type,
            host_key_fingerprint: report.host_key_fingerprint,
            jump_session_id: diagnostic_jump,
            sftp_home,
        })
        .await;

    emit_ssh_session_state(
        &app_handle,
        session_id.clone(),
        SshSessionStatus::Connected,
        None,
        None,
    );

    Ok(format!("Connected to session {}", session_id))
}

#[tauri::command]
async fn ssh_diagnostics(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<crate::diagnostics::ConnectionDiagnostics, String> {
    state
        .diagnostics
        .get(&session_id)
        .await
        .ok_or_else(|| "No diagnostics are available for this session yet".to_string())
}

#[tauri::command]
async fn ssh_send_data(
    state: State<'_, AppState>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    // Keystrokes count as activity for the idle-session close.
    state.ssh_sessions.note_activity(&session_id).await;
    let (handle, channel_id, write_lock) = state.ssh_sessions.shell_target(&session_id).await?;
    let _write_guard = write_lock.lock().await;
    tokio::time::timeout(
        std::time::Duration::from_secs(5),
        handle.data(channel_id, Bytes::from(data.as_bytes().to_vec())),
    )
    .await
    .map_err(|_| "Send timed out".to_string())?
    .map_err(|_| "Send failed".to_string())
}

#[tauri::command]
async fn ssh_disconnect(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    transfers: State<'_, TransferManager>,
    forwards: State<'_, ForwardManager>,
    auth_prompts: State<'_, AuthPromptService>,
    session_id: String,
) -> Result<(), String> {
    let _ = auth_prompts.cancel(&session_id).await;
    state.ssh_sessions.remove(&session_id).await;
    transfers.cancel_session(&session_id).await;
    forwards.remove_session(&session_id).await;
    state.sftp_sessions.lock().await.remove(&session_id);
    state.sftp_homes.lock().await.remove(&session_id);

    emit_ssh_session_state(
        &app_handle,
        session_id,
        SshSessionStatus::Disconnected,
        Some("Disconnected by request".into()),
        Some(SshDisconnectReason::Requested),
    );

    Ok(())
}

#[tauri::command]
fn ssh_set_idle_timeout(state: State<'_, AppState>, seconds: u64) {
    state.ssh_sessions.set_idle_timeout(seconds);
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalShellOpenRequest {
    cols: u16,
    rows: u16,
    profile: Option<String>,
    shell: Option<String>,
    args: Option<Vec<String>>,
    cwd: Option<String>,
}

/// Start a local shell in a pty for the given terminal session.
#[tauri::command]
async fn local_shell_open(
    app_handle: AppHandle,
    state: State<'_, LocalShellManager>,
    session_id: String,
    request: LocalShellOpenRequest,
) -> Result<(), String> {
    state.open(
        &app_handle,
        &session_id,
        local_shell::LocalShellRequest {
            cols: request.cols,
            rows: request.rows,
            profile: request.profile.as_deref(),
            shell: request.shell.as_deref(),
            args: request.args.as_deref(),
            cwd: request.cwd.as_deref(),
        },
    )
}

/// Send keystrokes to the local shell.
#[tauri::command]
async fn local_shell_write(
    state: State<'_, LocalShellManager>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    state.write(&session_id, &data)
}

/// Tell the local shell its terminal changed size.
#[tauri::command]
async fn local_shell_resize(
    state: State<'_, LocalShellManager>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state.resize(&session_id, cols, rows)
}

/// Close a local shell session.
#[tauri::command]
async fn local_shell_close(
    state: State<'_, LocalShellManager>,
    session_id: String,
) -> Result<(), String> {
    state.close(&session_id);
    Ok(())
}

/// Detected local shell profiles, starting with the automatic option.
#[tauri::command]
async fn local_shell_options() -> Vec<local_shell::LocalShellOption> {
    tauri::async_runtime::spawn_blocking(local_shell::shell_profiles)
        .await
        .unwrap_or_default()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeInfo {
    webview_version: String,
    app_version: String,
}

/// Runtime versions shown in the bottom status bar.
#[tauri::command]
fn runtime_info() -> RuntimeInfo {
    RuntimeInfo {
        webview_version: tauri::webview_version().unwrap_or_else(|_| "unknown".to_string()),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

/// Report from the launch before this one if it died before the UI mounted.
#[tauri::command]
fn startup_report(state: State<'_, StartupService>) -> Option<StartupReport> {
    state.previous_report()
}

/// Advance the startup beacon; `ready` marks the launch as complete.
#[tauri::command]
fn startup_phase(state: State<'_, StartupService>, phase: String) {
    if phase == "ready" {
        log::info!("Frontend ready");
        state.mark_ready();
    } else {
        log::info!("Startup phase: {phase}");
        state.note_phase(&phase);
    }
}

/// Whether this launch runs with GPU rendering and auto-connect disabled.
#[tauri::command]
fn startup_safe_mode(state: State<'_, StartupService>) -> bool {
    state.safe_mode()
}

/// Clear the webview's cache and local storage, the recovery path for
/// corrupted WebView2 state.
#[tauri::command]
fn webview_clear_data(app_handle: AppHandle) -> Result<(), String> {
    let window = app_handle
        .get_webview_window("main")
        .ok_or_else(|| "Main window is not available".to_string())?;
    window
        .clear_all_browsing_data()
        .map_err(|error| format!("Failed to clear webview data: {error}"))
}

/// Open the folder that holds the application log files.
#[tauri::command]
fn open_logs_folder(app_handle: AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = app_handle
        .path()
        .app_log_dir()
        .map_err(|error| format!("Failed to resolve log directory: {error}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("Failed to create log directory: {error}"))?;
    app_handle
        .opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|error| format!("Failed to open log folder: {error:?}"))
}

/// Write a support report (environment, startup state, redacted log tails)
/// and return its path.
#[tauri::command]
fn diagnostics_export_report(
    app_handle: AppHandle,
    state: State<'_, StartupService>,
) -> Result<String, String> {
    let data_dir = app_handle.path().app_data_dir().ok();
    let log_dir = app_handle.path().app_log_dir().ok();
    let startup_state = data_dir
        .as_ref()
        .and_then(|dir| std::fs::read_to_string(dir.join(startup::BEACON_FILE)).ok());
    let webview = tauri::webview_version().unwrap_or_else(|_| "unknown".to_string());
    let report = diagnostics_report::build_report(
        &diagnostics_report::ReportInputs {
            app_version: env!("CARGO_PKG_VERSION"),
            webview_version: &webview,
            safe_mode: state.safe_mode(),
            data_dir: data_dir.as_deref(),
            log_dir: log_dir.as_deref(),
            startup_state: startup_state.as_deref(),
        },
        startup::now_millis(),
    );
    let dir = log_dir.ok_or_else(|| "Failed to resolve log directory".to_string())?;
    let path = diagnostics_report::write_report(&dir, &report)?;
    Ok(path.display().to_string())
}

/// Whether the backend still holds a live connection for the session;
/// attach-mode terminals use this to skip the connect flow.
#[tauri::command]
async fn ssh_is_connected(state: State<'_, AppState>, session_id: String) -> Result<bool, String> {
    Ok(state
        .ssh_sessions
        .connection_handle(&session_id)
        .await
        .is_ok())
}

/// Open a standalone window that attaches to an already connected session.
#[tauri::command]
async fn ssh_detach_window(
    app_handle: AppHandle,
    session_id: String,
    title: String,
    width: Option<f64>,
    height: Option<f64>,
    x: Option<f64>,
    y: Option<f64>,
) -> Result<(), String> {
    let label = detached_window_label(&session_id);
    if let Some(existing) = app_handle.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }
    let encoded: String = session_id
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.') {
                ch.to_string()
            } else {
                format!("%{:02X}", ch as u32 & 0xFF)
            }
        })
        .collect();
    let url = format!("index.html?detached={encoded}");
    let mut builder =
        tauri::WebviewWindowBuilder::new(&app_handle, &label, tauri::WebviewUrl::App(url.into()))
            .title(title)
            .inner_size(width.unwrap_or(960.0), height.unwrap_or(640.0))
            .min_inner_size(480.0, 320.0);
    if let (Some(x), Some(y)) = (x, y) {
        builder = builder.position(x, y);
    }
    builder.build().map_err(|err| err.to_string())?;
    Ok(())
}

/// Stable, window-label-safe identifier for a detached session.
fn detached_window_label(session_id: &str) -> String {
    let suffix: String = session_id
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_') {
                ch
            } else {
                '-'
            }
        })
        .collect();
    format!("detached-{suffix}")
}

#[tauri::command]
async fn ssh_resize(
    state: State<'_, AppState>,
    session_id: String,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    let channel = state.ssh_sessions.shell_write_half(&session_id).await?;
    tokio::time::timeout(
        std::time::Duration::from_secs(3),
        channel.window_change(cols, rows, 0, 0),
    )
    .await
    .map_err(|_| "Resize timed out".to_string())?
    .map_err(|e| format!("Resize failed: {e:?}"))
}

#[tauri::command]
async fn sftp_list_dir(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
) -> Result<Vec<serde_json::Value>, String> {
    let sftp_sessions = state.sftp_sessions.lock().await;
    if let Some(sftp) = sftp_sessions.get(&session_id) {
        let path = if path.is_empty() { "." } else { &path };
        let entries = tokio::time::timeout(std::time::Duration::from_secs(30), sftp.read_dir(path))
            .await
            .map_err(|_| "Failed to read directory: Operation timed out after 30s".to_string())?
            .map_err(|e| format!("Failed to read directory: {e:?}"))?;

        let mut result = Vec::new();
        for entry in entries {
            let metadata = entry.metadata();
            let modified = metadata.modified().ok().and_then(|t| {
                t.duration_since(std::time::UNIX_EPOCH)
                    .ok()
                    .map(|d| d.as_secs())
            });

            let is_dir = metadata.is_dir();
            let permissions_str =
                crate::sftp_utils::format_permissions(metadata.permissions, is_dir);

            result.push(serde_json::json!({
                "name": entry.file_name(),
                "is_dir": is_dir,
                "is_file": !is_dir,
                "size": metadata.len(),
                "modified": modified,
                "uid": metadata.uid,
                "gid": metadata.gid,
                "permissions": permissions_str,
                "mode": metadata.permissions,
            }));
        }
        Ok(result)
    } else {
        Err("SFTP session not found".into())
    }
}

#[tauri::command]
async fn sftp_set_permissions(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
    mode: u32,
) -> Result<(), String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    crate::sftp_permissions::set_permissions(&sftp, &path, mode).await
}

#[tauri::command]
async fn sftp_remove_many(
    state: State<'_, AppState>,
    session_id: String,
    paths: Vec<String>,
) -> Result<crate::sftp_remove::RemoveManyResult, String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    Ok(crate::sftp_remove::remove_many(&sftp, paths).await)
}

#[tauri::command]
async fn sftp_download_file(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    transfers: State<'_, TransferManager>,
    session_id: String,
    remote_path: String,
    local_path: String,
    transfer_id: String,
) -> Result<(), String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    crate::sftp_transfer::download_file(
        &app_handle,
        &sftp,
        &transfers,
        session_id,
        remote_path,
        local_path,
        transfer_id,
    )
    .await
}

#[tauri::command]
// Tauri commands receive named keyword arguments over IPC, so a params
// struct would change the wire contract; the argument list mirrors the
// event/transfer contract instead.
#[allow(clippy::too_many_arguments)]
async fn sftp_upload_file(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    transfers: State<'_, TransferManager>,
    session_id: String,
    local_path: String,
    remote_path: String,
    transfer_id: String,
    conflict_policy: Option<String>,
) -> Result<(), String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    crate::sftp_transfer::upload_file(
        &app_handle,
        &sftp,
        &transfers,
        session_id,
        local_path,
        remote_path,
        transfer_id,
        conflict_policy,
    )
    .await
}

#[tauri::command]
async fn sftp_cancel_transfer(
    transfers: State<'_, TransferManager>,
    transfer_id: String,
) -> Result<(), String> {
    if transfers.cancel(&transfer_id).await {
        Ok(())
    } else {
        Err("Transfer not found".into())
    }
}

#[tauri::command]
async fn sftp_pause_transfer(
    transfers: State<'_, TransferManager>,
    transfer_id: String,
) -> Result<bool, String> {
    Ok(transfers.pause(&transfer_id).await)
}

#[tauri::command]
async fn sftp_resume_transfer(
    transfers: State<'_, TransferManager>,
    transfer_id: String,
) -> Result<bool, String> {
    Ok(transfers.resume(&transfer_id).await)
}

#[tauri::command]
async fn sftp_set_bandwidth_limit(
    transfers: State<'_, TransferManager>,
    limit_kbps: u64,
) -> Result<u64, String> {
    if limit_kbps > 102_400 {
        return Err("Bandwidth limit must be at most 102400 KB/s".into());
    }
    transfers.set_bandwidth_limit(limit_kbps).await;
    Ok(limit_kbps)
}

#[tauri::command]
async fn sftp_set_transfer_concurrency(
    transfers: State<'_, TransferManager>,
    limit: u8,
) -> Result<u8, String> {
    if !(1..=4).contains(&limit) {
        return Err("Concurrent transfers must be between 1 and 4".into());
    }
    transfers.set_concurrency(limit as usize).await;
    Ok(limit)
}

#[tauri::command]
// Tauri commands receive named keyword arguments over IPC, so a params
// struct would change the wire contract; the argument list mirrors the
// event/transfer contract instead.
#[allow(clippy::too_many_arguments)]
async fn sftp_copy_file(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    transfers: State<'_, TransferManager>,
    session_id: String,
    source_path: String,
    dest_path: String,
    transfer_id: String,
    conflict_policy: Option<String>,
) -> Result<(), String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    crate::sftp_transfer::copy_file(
        &app_handle,
        &sftp,
        &transfers,
        session_id,
        source_path,
        dest_path,
        transfer_id,
        conflict_policy,
    )
    .await
}

#[tauri::command]
async fn sftp_open_file(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    session_id: String,
    remote_path: String,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    log::info!("Opening file locally {}", remote_path);
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;

    let metadata = sftp
        .metadata(&remote_path)
        .await
        .map_err(|e| format!("Failed to stat remote file: {e:?}"))?;
    if let Some(error) = crate::sftp_utils::file_too_large_error(
        metadata.size,
        crate::sftp_utils::OPEN_MAX_FILE_BYTES,
    ) {
        return Err(error);
    }

    let mut remote_file = sftp
        .open(&remote_path)
        .await
        .map_err(|e| format!("Failed to open remote file: {e:?}"))?;

    let file_name = std::path::Path::new(&remote_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("temp_sftp_file");

    let mut temp_path = std::env::temp_dir();
    temp_path.push(file_name);

    let mut temp_file = tokio::fs::File::create(&temp_path)
        .await
        .map_err(|e| format!("Failed to create temp file: {e:?}"))?;
    let mut buffer = vec![0_u8; 64 * 1024];

    let result = async {
        loop {
            let count = remote_file
                .read(&mut buffer)
                .await
                .map_err(|e| format!("Read failed: {e:?}"))?;
            if count == 0 {
                break;
            }
            temp_file
                .write_all(&buffer[..count])
                .await
                .map_err(|e| format!("Failed to write temp file: {e:?}"))?;
        }
        temp_file
            .flush()
            .await
            .map_err(|e| format!("Failed to flush temp file: {e:?}"))
    }
    .await;

    if result.is_err() {
        let _ = tokio::fs::remove_file(&temp_path).await;
        return result;
    }

    app_handle
        .opener()
        .open_path(temp_path.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("Failed to open: {e:?}"))?;

    Ok(())
}

#[tauri::command]
async fn sftp_rename(
    state: State<'_, AppState>,
    session_id: String,
    old_path: String,
    new_path: String,
) -> Result<(), String> {
    log::info!("Renaming SFTP {} to {}", old_path, new_path);
    let sftp_sessions = state.sftp_sessions.lock().await;
    let sftp = sftp_sessions
        .get(&session_id)
        .ok_or("SFTP session not found")?;

    sftp.rename(&old_path, &new_path)
        .await
        .map_err(|e| format!("Rename failed: {e:?}"))?;

    Ok(())
}

#[tauri::command]
async fn sftp_read_file_content(
    state: State<'_, AppState>,
    session_id: String,
    remote_path: String,
) -> Result<SftpReadFileContent, String> {
    log::info!("Reading file content {}", remote_path);
    let sftp_sessions = state.sftp_sessions.lock().await;
    let sftp = sftp_sessions
        .get(&session_id)
        .ok_or("SFTP session not found")?;

    let metadata = sftp
        .metadata(&remote_path)
        .await
        .map_err(|e| format!("Failed to stat remote file: {e:?}"))?;
    if let Some(error) = crate::sftp_utils::file_too_large_error(
        metadata.size,
        crate::sftp_utils::EDITOR_MAX_FILE_BYTES,
    ) {
        return Err(error);
    }

    let mut remote_file = sftp
        .open(&remote_path)
        .await
        .map_err(|e| format!("Failed to open remote file: {e:?}"))?;
    let mut data: Vec<u8> = Vec::new();
    remote_file
        .read_to_end(&mut data)
        .await
        .map_err(|e| format!("Read failed: {e:?}"))?;

    String::from_utf8(data)
        .map(|content| SftpReadFileContent {
            content,
            mtime: metadata.mtime,
        })
        .map_err(|e| format!("File is not valid UTF-8: {e:?}"))
}

#[tauri::command]
// Tauri commands receive named keyword arguments over IPC, so a params
// struct would change the wire contract; the argument list mirrors the
// event/transfer contract instead.
#[allow(clippy::too_many_arguments)]
async fn sftp_download_folder(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    transfers: State<'_, TransferManager>,
    session_id: String,
    remote_path: String,
    local_path: String,
    transfer_id: String,
    conflict_policy: Option<String>,
) -> Result<(), String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    crate::sftp_transfer::download_folder(
        &app_handle,
        &sftp,
        &transfers,
        session_id,
        remote_path,
        local_path,
        transfer_id,
        conflict_policy,
    )
    .await
}

#[tauri::command]
// Tauri commands receive named keyword arguments over IPC, so a params
// struct would change the wire contract; the argument list mirrors the
// event/transfer contract instead.
#[allow(clippy::too_many_arguments)]
async fn sftp_upload_folder(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    transfers: State<'_, TransferManager>,
    session_id: String,
    local_path: String,
    remote_path: String,
    transfer_id: String,
    conflict_policy: Option<String>,
) -> Result<(), String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    crate::sftp_transfer::upload_folder(
        &app_handle,
        &sftp,
        &transfers,
        session_id,
        local_path,
        remote_path,
        transfer_id,
        conflict_policy,
    )
    .await
}

#[tauri::command]
async fn sftp_sync_plan(
    state: State<'_, AppState>,
    session_id: String,
    local_path: String,
    remote_path: String,
    direction: String,
    conflict_policy: String,
    delete_target_only: bool,
) -> Result<crate::sftp_sync::SyncPlan, String> {
    let direction = crate::sftp_sync::parse_direction(&direction)
        .ok_or_else(|| "Direction must be push or pull".to_string())?;
    let conflict_policy = crate::sftp_sync::parse_conflict_policy(&conflict_policy)
        .ok_or_else(|| "Conflict policy must be overwrite, skip, or rename".to_string())?;
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    let remote_tree = crate::sftp_utils::collect_remote_tree(&sftp, &remote_path).await?;
    crate::sftp_sync::plan_sync(
        std::path::Path::new(&local_path),
        &remote_path,
        remote_tree,
        direction,
        conflict_policy,
        delete_target_only,
    )
    .await
}

#[tauri::command]
async fn sftp_sync_apply(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    transfers: State<'_, TransferManager>,
    session_id: String,
    plan: crate::sftp_sync::SyncPlan,
) -> Result<crate::sftp_sync::SyncApplyResult, String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    crate::sftp_sync::apply_sync(&app_handle, &sftp, &transfers, &session_id, plan).await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SftpReadFileContent {
    content: String,
    mtime: Option<u32>,
}

#[tauri::command]
async fn sftp_write_file_content(
    state: State<'_, AppState>,
    session_id: String,
    remote_path: String,
    content: String,
    expected_mtime: Option<u32>,
) -> Result<(), String> {
    log::info!("Writing file content {}", remote_path);
    let sftp_sessions = state.sftp_sessions.lock().await;
    let sftp = sftp_sessions
        .get(&session_id)
        .ok_or("SFTP session not found")?;

    if let Ok(metadata) = sftp.metadata(&remote_path).await {
        if let (Some(expected), Some(current)) = (expected_mtime, metadata.mtime) {
            if expected != current {
                return Err(crate::sftp_conflict::file_changed_error(&remote_path));
            }
        }
    }

    let mut remote_file = sftp
        .create(&remote_path)
        .await
        .map_err(|e| format!("Failed to create remote file: {e:?}"))?;
    remote_file
        .write_all(content.as_bytes())
        .await
        .map_err(|e| format!("Write failed: {e:?}"))?;

    Ok(())
}

#[tauri::command]
async fn sftp_remove(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    log::info!("Removing SFTP path: {} (is_dir: {})", path, is_dir);
    let sftp_sessions = state.sftp_sessions.lock().await;
    let sftp = sftp_sessions
        .get(&session_id)
        .ok_or("SFTP session not found")?;

    if is_dir {
        // Simple recursive delete implementation
        async fn recursive_remove(
            sftp: &russh_sftp::client::SftpSession,
            path: &str,
        ) -> Result<(), String> {
            let entries = sftp
                .read_dir(path)
                .await
                .map_err(|e| format!("Read dir failed during delete: {e:?}"))?;

            for entry in entries {
                let name = entry.file_name();
                if name == "." || name == ".." {
                    continue;
                }

                let full_path = crate::sftp_utils::join_sftp_path(path, &name);
                let meta = entry.metadata();

                if meta.is_dir() {
                    Box::pin(recursive_remove(sftp, &full_path)).await?;
                } else {
                    sftp.remove_file(&full_path)
                        .await
                        .map_err(|e| format!("Remove file failed: {e:?}"))?;
                }
            }
            sftp.remove_dir(path)
                .await
                .map_err(|e| format!("Remove directory failed: {e:?}"))?;
            Ok(())
        }

        recursive_remove(sftp, &path).await?;
    } else {
        sftp.remove_file(&path)
            .await
            .map_err(|e| format!("Remove file failed: {e:?}"))?;
    }

    Ok(())
}

#[tauri::command]
async fn sftp_create_file(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
    conflict_policy: Option<String>,
) -> Result<(), String> {
    log::info!("Creating SFTP file {}", path);
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    let target_path = crate::sftp_conflict::resolve_destination(
        &sftp,
        &path,
        crate::sftp_conflict::parse_conflict_policy(conflict_policy.as_deref()),
    )
    .await?;
    let Some(target_path) = target_path else {
        return Ok(());
    };

    let _remote_file = sftp
        .create(&target_path)
        .await
        .map_err(|e| format!("Failed to create file: {e:?}"))?;

    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SftpPathVariants {
    full_path: String,
    relative_to_home: String,
    name: String,
}

#[tauri::command]
async fn sftp_path_variants(
    state: State<'_, AppState>,
    session_id: String,
    remote_path: String,
) -> Result<SftpPathVariants, String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    let cached_home = state.sftp_homes.lock().await.get(&session_id).cloned();
    let home = match cached_home {
        Some(home) => Some(home),
        None => {
            let resolved = sftp.canonicalize(".").await.ok();
            if let Some(home) = &resolved {
                state
                    .sftp_homes
                    .lock()
                    .await
                    .insert(session_id.clone(), home.clone());
            }
            resolved
        }
    };
    let name = crate::sftp_utils::final_segment(&remote_path);
    let relative_to_home = crate::sftp_utils::relative_to_home(&remote_path, home.as_deref())
        .unwrap_or_else(|| remote_path.clone());
    Ok(SftpPathVariants {
        full_path: remote_path,
        relative_to_home,
        name,
    })
}

#[tauri::command]
async fn sftp_create_dir(
    state: State<'_, AppState>,
    session_id: String,
    path: String,
) -> Result<(), String> {
    log::info!("Creating SFTP directory: {}", path);
    let sftp_sessions = state.sftp_sessions.lock().await;
    let sftp = sftp_sessions
        .get(&session_id)
        .ok_or("SFTP session not found")?;

    sftp.create_dir(&path)
        .await
        .map_err(|e| format!("Create directory failed: {e:?}"))?;

    Ok(())
}

#[tauri::command]
async fn local_search_files(
    manager: State<'_, SearchManager>,
    search_id: String,
    root_path: String,
    query: String,
) -> Result<SearchOutcome, String> {
    let guard = manager.register(&search_id)?;
    let cancel = guard
        .cancel_signal()
        .ok_or_else(|| "File search is no longer active".to_string())?;
    crate::file_search::search_local(
        std::path::Path::new(&root_path),
        &query,
        crate::file_search::SearchLimits::default(),
        &cancel,
    )
    .await
}

#[tauri::command]
async fn sftp_search_files(
    state: State<'_, AppState>,
    manager: State<'_, SearchManager>,
    search_id: String,
    session_id: String,
    root_path: String,
    query: String,
) -> Result<SearchOutcome, String> {
    let guard = manager.register(&search_id)?;
    let cancel = guard
        .cancel_signal()
        .ok_or_else(|| "File search is no longer active".to_string())?;
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    crate::file_search::search_remote(
        &sftp,
        &root_path,
        &query,
        crate::file_search::SearchLimits::default(),
        &cancel,
    )
    .await
}

#[tauri::command]
fn file_search_cancel(manager: State<'_, SearchManager>, search_id: String) -> bool {
    manager.cancel(&search_id)
}

#[tauri::command]
async fn local_checksum(path: String) -> Result<ChecksumResult, String> {
    crate::file_checksum::checksum_local(&path).await
}

#[tauri::command]
async fn sftp_checksum(
    state: State<'_, AppState>,
    session_id: String,
    remote_path: String,
) -> Result<ChecksumResult, String> {
    let sftp = state
        .sftp_sessions
        .lock()
        .await
        .get(&session_id)
        .cloned()
        .ok_or("SFTP session not found")?;
    crate::file_checksum::checksum_remote(&sftp, &remote_path).await
}

#[tauri::command]
fn checksum_verify(expected: String, actual: String) -> ChecksumVerification {
    crate::file_checksum::verify_checksum(&expected, &actual)
}

#[tauri::command]
async fn local_list_dir(
    app_handle: AppHandle,
    path: Option<String>,
) -> Result<crate::local_fs::LocalListing, String> {
    let requested = path
        .map(PathBuf::from)
        .filter(|value| !value.as_os_str().is_empty());
    let target = match requested {
        Some(target) => target,
        None => app_handle
            .path()
            .home_dir()
            .map_err(|error| format!("Failed to resolve the home directory: {error}"))?,
    };
    crate::local_fs::list_dir(&target).await
}

#[tauri::command]
async fn local_create_dir(path: String) -> Result<(), String> {
    crate::local_fs::create_dir(&PathBuf::from(path)).await
}

#[tauri::command]
async fn local_rename(old_path: String, new_path: String) -> Result<(), String> {
    crate::local_fs::rename(&PathBuf::from(old_path), &PathBuf::from(new_path)).await
}

#[tauri::command]
async fn local_remove(path: String, recursive: bool) -> Result<(), String> {
    crate::local_fs::remove(&PathBuf::from(path), recursive).await
}

#[tauri::command]
async fn local_remove_many(
    entries: Vec<crate::local_fs::LocalRemoveRequest>,
) -> Result<crate::local_fs::LocalRemoveManyResult, String> {
    Ok(crate::local_fs::remove_many(entries).await)
}

#[tauri::command]
async fn sftp_local_entries(
    paths: Vec<String>,
) -> Result<Vec<crate::sftp_utils::LocalEntry>, String> {
    log::info!("Classifying {} dropped paths", paths.len());
    crate::sftp_utils::classify_local_paths(paths).await
}

#[tauri::command]
fn terminal_themes() -> Vec<crate::terminal_theme::TerminalTheme> {
    crate::terminal_theme::builtin_themes()
}

#[tauri::command]
async fn ssh_agent_list_keys() -> Result<Vec<SshAgentKey>, String> {
    let mut agent = crate::ssh::connect_agent_client().await?;
    let identities = agent
        .request_identities()
        .await
        .map_err(|e| format!("Failed to query the SSH agent: {e}"))?;
    Ok(identities
        .into_iter()
        .map(|identity| {
            let key = identity.public_key().into_owned();
            SshAgentKey {
                fingerprint: key.fingerprint(russh::keys::HashAlg::Sha256).to_string(),
                algorithm: key.algorithm().to_string(),
                comment: identity.comment().to_string(),
            }
        })
        .collect())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SshAgentKey {
    fingerprint: String,
    algorithm: String,
    comment: String,
}

#[tauri::command]
// The argument list mirrors the forward contract the frontend sends; a
// params struct would change the IPC payload shape.
#[allow(clippy::too_many_arguments)]
async fn ssh_forward_add_local(
    state: State<'_, AppState>,
    forwards: State<'_, ForwardManager>,
    session_id: String,
    bind_host: String,
    bind_port: u16,
    target_host: String,
    target_port: u16,
) -> Result<crate::port_forward::PortForward, String> {
    let handle = state.ssh_sessions.connection_handle(&session_id).await?;
    forwards
        .add_local(
            handle,
            session_id,
            bind_host,
            bind_port,
            target_host,
            target_port,
        )
        .await
}

#[tauri::command]
async fn ssh_forward_add_dynamic(
    state: State<'_, AppState>,
    forwards: State<'_, ForwardManager>,
    session_id: String,
    bind_host: String,
    bind_port: u16,
) -> Result<crate::port_forward::PortForward, String> {
    let handle = state.ssh_sessions.connection_handle(&session_id).await?;
    forwards
        .add_dynamic(handle, session_id, bind_host, bind_port)
        .await
}

#[tauri::command]
// The argument list mirrors the forward contract the frontend sends; a
// params struct would change the IPC payload shape.
#[allow(clippy::too_many_arguments)]
async fn ssh_forward_add_remote(
    state: State<'_, AppState>,
    forwards: State<'_, ForwardManager>,
    session_id: String,
    remote_host: String,
    remote_port: u16,
    target_host: String,
    target_port: u16,
) -> Result<crate::port_forward::PortForward, String> {
    let handle = state.ssh_sessions.connection_handle(&session_id).await?;
    let targets = forwards.remote_targets(&session_id).await;
    forwards
        .add_remote(
            targets,
            handle,
            session_id,
            remote_host,
            remote_port,
            target_host,
            target_port,
        )
        .await
}

#[tauri::command]
async fn ssh_forward_list(
    forwards: State<'_, ForwardManager>,
) -> Result<Vec<crate::port_forward::PortForward>, String> {
    Ok(forwards.list().await)
}

#[tauri::command]
async fn ssh_forward_remove(
    forwards: State<'_, ForwardManager>,
    forward_id: String,
) -> Result<(), String> {
    if forwards.remove(&forward_id).await {
        Ok(())
    } else {
        Err("Forward not found".to_string())
    }
}

#[tauri::command]
async fn ssh_health_check(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<HealthSnapshot, String> {
    let handle = state.ssh_sessions.connection_handle(&session_id).await?;
    collect_health(handle).await
}

#[tauri::command]
async fn ssh_detect_os(state: State<'_, AppState>, session_id: String) -> Result<String, String> {
    let handle = state.ssh_sessions.connection_handle(&session_id).await?;

    let exec_channel = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        handle.channel_open_session(),
    )
    .await
    .map_err(|_| "Timed out opening OS detection channel".to_string())?
    .map_err(|e| format!("Failed to open exec channel: {e}"))?;

    let cmd = "OS_ID=$(cat /etc/os-release 2>/dev/null | grep '^ID=' | cut -d= -f2 | tr -d '\"'); if [ -n \"$OS_ID\" ]; then echo \"$OS_ID\"; else uname -s 2>/dev/null || echo \"unknown\"; fi";

    tokio::time::timeout(
        std::time::Duration::from_secs(5),
        exec_channel.exec(true, cmd),
    )
    .await
    .map_err(|_| "Timed out starting OS detection".to_string())?
    .map_err(|e| format!("Failed to exec detect cmd: {e}"))?;

    let mut output = String::new();
    let mut stream = exec_channel.into_stream();
    let _ = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        stream.read_to_string(&mut output),
    )
    .await
    .map_err(|_| "OS detection timed out".to_string())?;

    let os = output.trim().to_lowercase();
    if os.is_empty() {
        Ok("unknown".to_string())
    } else {
        Ok(os)
    }
}

#[tauri::command]
async fn export_app_data_backup(
    app_handle: AppHandle,
    persistence: State<'_, PersistenceService>,
    path: String,
    session_id: Option<String>,
    folder_id: Option<String>,
    exported_at: String,
) -> Result<usize, String> {
    let selection = match (session_id, folder_id) {
        (Some(id), None) => crate::persistence::BackupSelection::Session(id),
        (None, Some(id)) => crate::persistence::BackupSelection::Folder(id),
        (Some(_), Some(_)) | (None, None) => {
            return Err("Provide exactly one of sessionId or folderId".to_string())
        }
    };
    let document = persistence
        .load(&app_handle)
        .await?
        .ok_or("No saved session data found")?;
    let (export, count) =
        crate::persistence::build_backup_export(&document, &selection, &exported_at)
            .ok_or_else(|| "No matching session data to export".to_string())?;
    let content = serde_json::to_string_pretty(&export)
        .map_err(|e| format!("Failed to serialize backup: {e}"))?;
    std::fs::write(&path, content).map_err(|e| format!("Failed to write backup file: {e}"))?;
    Ok(count)
}

#[tauri::command]
async fn write_text_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|e| format!("Failed to write file: {e}"))
}

#[tauri::command]
async fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("Failed to read file: {e}"))
}

#[tauri::command]
async fn export_terminal_recording(
    path: String,
    title: String,
    lines: Vec<String>,
) -> Result<(), String> {
    recording::export_svg(path, title, lines).await
}

/// Session log service pointed at the app data log directory.
fn session_log_service<R: tauri::Runtime>(
    app_handle: &AppHandle<R>,
) -> Result<crate::session_log::SessionLogService, String> {
    app_handle
        .path()
        .app_data_dir()
        .map(|dir| crate::session_log::SessionLogService::new(crate::session_log::logs_dir(&dir)))
        .map_err(|error| format!("Failed to resolve session log directory: {error}"))
}

#[tauri::command]
async fn session_logs_list(
    app_handle: AppHandle,
) -> Result<Vec<crate::session_log::SessionLogEntry>, String> {
    session_log_service(&app_handle)?.list().await
}

#[tauri::command]
async fn session_logs_clear(app_handle: AppHandle) -> Result<usize, String> {
    session_log_service(&app_handle)?.clear().await
}

#[tauri::command]
async fn session_logs_open_folder(app_handle: AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let service = session_log_service(&app_handle)?;
    let dir = service.dir().to_path_buf();
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|error| format!("Failed to create session log directory: {error}"))?;
    app_handle
        .opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|error| format!("Failed to open session log folder: {error:?}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
#[tauri::command]
fn quit_app(app_handle: AppHandle) {
    log::info!("Quitting at the user's request");
    app_handle.exit(0);
}

pub fn run() {
    // Capture Rust panics in the log: a silent startup close is otherwise
    // invisible when the process dies before the UI can report anything.
    std::panic::set_hook(Box::new(|info| {
        log::error!("Unhandled panic: {info}");
    }));
    let app = tauri::Builder::default()
        .manage(AppState {
            ssh_sessions: SessionManager::default(),
            sftp_sessions: Mutex::new(HashMap::new()),
            sftp_homes: Mutex::new(HashMap::new()),
            diagnostics: crate::diagnostics::DiagnosticsService::default(),
        })
        .manage(PersistenceService::default())
        .manage(CredentialService::default())
        .manage(KnownHostsService::default())
        .manage(CommandHistoryService::default())
        .manage(SearchManager::default())
        .manage(AuthPromptService::default())
        .manage(SshKeyService::default())
        .manage(TransferManager::default())
        .manage(ForwardManager::default())
        .manage(LocalShellManager::default())
        .manage(StartupService::default())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(3))
                .max_file_size(2 * 1024 * 1024)
                .timezone_strategy(tauri_plugin_log::TimezoneStrategy::UseLocal)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        // Record the launch in a beacon file; the frontend clears it once
        // the UI is mounted so a crash before paint is visible next time.
        .setup(|app| {
            app.state::<StartupService>().attach(app.handle());
            app.state::<CommandHistoryService>().attach(app.handle());
            let webview = tauri::webview_version().unwrap_or_else(|_| "unknown".to_string());
            let data_dir = app
                .path()
                .app_data_dir()
                .map(|path| path.display().to_string())
                .unwrap_or_default();
            let log_dir = app
                .path()
                .app_log_dir()
                .map(|path| path.display().to_string())
                .unwrap_or_default();
            log::info!(
                "MobaXTauri {} starting (pid {}) os={} arch={} webview2={}",
                env!("CARGO_PKG_VERSION"),
                std::process::id(),
                std::env::consts::OS,
                std::env::consts::ARCH,
                webview
            );
            log::info!("Data directory: {data_dir}");
            log::info!("Log directory: {log_dir}");
            Ok(())
        })
        .on_page_load(|window, _payload| {
            log::info!("Webview page load: {}", window.label());
            window
                .app_handle()
                .state::<StartupService>()
                .note_phase("page-load");
        })
        // Closing the window while SSH sessions are live would silently
        // drop them. The backend owns that policy: block the close and let
        // the frontend ask for confirmation, then quit through the
        // `quit_app` command. Every close request is logged so a silent exit
        // has a trace.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let active = app
                    .state::<AppState>()
                    .ssh_sessions
                    .has_active_sessions_now();
                log::info!(
                    "Close requested for window '{}' (live SSH sessions: {active})",
                    window.label()
                );
                if active {
                    api.prevent_close();
                    let _ = window.emit("app-close-requested", ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            ssh_connect,
            terminal_themes,
            ssh_agent_list_keys,
            ssh_forward_add_local,
            ssh_forward_add_dynamic,
            ssh_forward_add_remote,
            ssh_forward_list,
            ssh_forward_remove,
            quit_app,
            set_health_interval,
            set_health_visibility,
            ssh_set_idle_timeout,
            startup_report,
            startup_phase,
            startup_safe_mode,
            webview_clear_data,
            open_logs_folder,
            local_shell_open,
            local_shell_write,
            local_shell_resize,
            local_shell_close,
            local_shell_options,
            runtime_info,
            diagnostics_export_report,
            ssh_trust_host_key,
            known_hosts_list,
            known_hosts_export,
            known_hosts_import,
            known_hosts_remove,
            command_history_status,
            command_history_set_enabled,
            command_history_set_skip_sensitive,
            command_history_record,
            command_history_search,
            command_history_set_pinned,
            command_history_delete,
            command_history_clear_all,
            ssh_auth_respond,
            ssh_auth_cancel,
            ssh_key_list,
            ssh_key_generate,
            ssh_key_register,
            ssh_key_remove,
            ssh_key_export,
            ssh_key_deploy,
            ssh_send_data,
            ssh_disconnect,
            ssh_is_connected,
            ssh_detach_window,
            ssh_diagnostics,
            ssh_resize,
            sftp_list_dir,
            sftp_set_permissions,
            sftp_remove_many,
            sftp_download_file,
            sftp_upload_file,
            sftp_copy_file,
            sftp_open_file,
            sftp_rename,
            sftp_remove,
            ssh_health_check,
            ssh_detect_os,
            sftp_read_file_content,
            sftp_write_file_content,
            sftp_create_dir,
            sftp_create_file,
            sftp_path_variants,
            sftp_download_folder,
            sftp_upload_folder,
            sftp_sync_plan,
            sftp_sync_apply,
            sftp_local_entries,
            local_search_files,
            sftp_search_files,
            file_search_cancel,
            local_checksum,
            sftp_checksum,
            checksum_verify,
            local_list_dir,
            local_create_dir,
            local_rename,
            local_remove,
            local_remove_many,
            write_text_file,
            read_text_file,
            load_app_data,
            save_app_data,
            export_app_data_backup,
            credential_unlock,
            credential_lock,
            credential_save,
            credential_delete,
            export_terminal_recording,
            sftp_cancel_transfer,
            sftp_pause_transfer,
            sftp_resume_transfer,
            sftp_set_transfer_concurrency,
            sftp_set_bandwidth_limit,
            session_logs_list,
            session_logs_clear,
            session_logs_open_folder
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    app.run(|app_handle, event| match event {
        tauri::RunEvent::ExitRequested { .. } => log::info!("Exit requested"),
        tauri::RunEvent::Exit => {
            log::info!("Application exiting");
            if let Some(manager) = app_handle.try_state::<LocalShellManager>() {
                manager.close_all();
            }
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::detached_window_label;
    use super::sftp_utils::join_sftp_path;

    #[test]
    fn test_join_sftp_path_integration() {
        // Just verify it's correctly linked
        assert_eq!(join_sftp_path("/etc", "docker"), "/etc/docker");
    }

    #[test]
    fn detached_window_label_is_stable_and_window_safe() {
        assert_eq!(
            detached_window_label("cfg-1::instance-1700000000-abc"),
            "detached-cfg-1--instance-1700000000-abc"
        );
        assert_eq!(detached_window_label("local"), "detached-local");
        assert!(detached_window_label("a:b/c\\d")
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_'));
    }
}
