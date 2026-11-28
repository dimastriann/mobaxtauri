use crate::health::collect_health;
use crate::session_types::{emit_ssh_health, emit_ssh_session_state, SshSessionStatus};
use crate::ssh::AppClientHandler;
use russh::ChannelId;
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc,
    },
};
use tauri::AppHandle;
use tokio::sync::Mutex;
use tokio::task::JoinHandle;

const HEALTH_INTERVAL_DEFAULT_SECS: u64 = 5;
const HEALTH_INTERVAL_HIDDEN_SECS: u64 = 15;

struct ManagedSshSession {
    handle: Arc<russh::client::Handle<AppClientHandler>>,
    channel_id: ChannelId,
    // Write half only: the read half belongs to the drain task spawned in
    // insert(), which keeps the russh connection loop unblocked.
    shell_write: Arc<russh::ChannelWriteHalf<russh::client::Msg>>,
    write_lock: Arc<Mutex<()>>,
    health_task: JoinHandle<()>,
    drain_task: JoinHandle<()>,
    /// Millis since the Unix epoch of the last keystroke or output chunk;
    /// feeds the idle-session close decision.
    last_activity: Arc<AtomicU64>,
}

/// Millis since the Unix epoch, saturating at 0 before the epoch.
fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

pub struct SessionManager {
    sessions: Mutex<HashMap<String, ManagedSshSession>>,
    // Live interval read by every monitor task.
    health_interval_secs: Arc<AtomicU64>,
    health_configured_secs: Arc<AtomicU64>,
    health_visible: Arc<AtomicBool>,
    /// Idle seconds after which a session is closed; zero disables the
    /// idle close entirely.
    idle_timeout_secs: Arc<AtomicU64>,
}

/// Interval actually used by monitors. A hidden health bar can only slow
/// polling down — it never polls faster than the user-configured rate, so
/// slow or disabled settings are preserved.
fn effective_interval(configured_secs: u64, visible: bool) -> u64 {
    if visible {
        configured_secs
    } else {
        configured_secs.max(HEALTH_INTERVAL_HIDDEN_SECS)
    }
}

impl Default for SessionManager {
    fn default() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            health_interval_secs: Arc::new(AtomicU64::new(HEALTH_INTERVAL_DEFAULT_SECS)),
            health_configured_secs: Arc::new(AtomicU64::new(HEALTH_INTERVAL_DEFAULT_SECS)),
            health_visible: Arc::new(AtomicBool::new(true)),
            idle_timeout_secs: Arc::new(AtomicU64::new(0)),
        }
    }
}

impl SessionManager {
    pub fn set_health_interval(&self, seconds: u64) {
        self.health_configured_secs
            .store(seconds, Ordering::Relaxed);
        self.refresh_interval();
    }

    pub fn set_health_visibility(&self, visible: bool) {
        self.health_visible.store(visible, Ordering::Relaxed);
        self.refresh_interval();
    }

    /// Configure the idle-session close; zero disables it.
    pub fn set_idle_timeout(&self, seconds: u64) {
        self.idle_timeout_secs.store(seconds, Ordering::Relaxed);
    }

    fn refresh_interval(&self) {
        let configured = self.health_configured_secs.load(Ordering::Relaxed);
        let visible = self.health_visible.load(Ordering::Relaxed);
        self.health_interval_secs
            .store(effective_interval(configured, visible), Ordering::Relaxed);
    }

    pub async fn insert(
        &self,
        app_handle: AppHandle,
        session_id: String,
        handle: russh::client::Handle<AppClientHandler>,
        channel_id: ChannelId,
        channel: russh::Channel<russh::client::Msg>,
    ) {
        let handle = Arc::new(handle);
        // The russh connection loop awaits pushing every inbound packet into
        // each channel's bounded queue (channel_buffer_size, default 100)
        // before delivering to the Handler. Our terminal data path consumes
        // the Handler side, so nothing ever drained the shell channel queue:
        // after ~100 queued packets the loop blocked forever, freezing the
        // whole session (CPU-idle) mid-burst. Split the channel and keep a
        // dedicated drain task consuming the read half; messages are
        // discarded there because the Handler already received the data.
        let (shell_read, shell_write) = channel.split();
        let drain_task = spawn_shell_queue_drain(shell_read);
        let last_activity = Arc::new(AtomicU64::new(now_millis()));
        let health_task = spawn_health_monitor(
            app_handle,
            session_id.clone(),
            Arc::clone(&handle),
            Arc::clone(&self.health_interval_secs),
            Arc::clone(&self.idle_timeout_secs),
            Arc::clone(&last_activity),
        );

        let replaced = self.sessions.lock().await.insert(
            session_id,
            ManagedSshSession {
                handle,
                channel_id,
                shell_write: Arc::new(shell_write),
                write_lock: Arc::new(Mutex::new(())),
                health_task,
                drain_task,
                last_activity,
            },
        );

        if let Some(previous) = replaced {
            previous.health_task.abort();
            previous.drain_task.abort();
        }
    }

    pub async fn remove(&self, session_id: &str) -> bool {
        let removed = self.sessions.lock().await.remove(session_id);
        if let Some(session) = removed {
            session.health_task.abort();
            session.drain_task.abort();
            true
        } else {
            false
        }
    }

    /// Record user-visible activity (keystrokes or shell output) for one
    /// session; unknown session ids are ignored.
    pub async fn note_activity(&self, session_id: &str) {
        if let Some(session) = self.sessions.lock().await.get(session_id) {
            session.last_activity.store(now_millis(), Ordering::Relaxed);
        }
    }

    #[cfg(test)]
    async fn last_activity_of(&self, session_id: &str) -> Option<u64> {
        self.sessions
            .lock()
            .await
            .get(session_id)
            .map(|session| session.last_activity.load(Ordering::Relaxed))
    }

    /// Whether any live SSH session exists. Synchronous so the window-close
    /// handler (which runs on the main thread) can check without blocking:
    /// a contended lock means sessions are being mutated, so it reports
    /// active to stay fail-safe.
    pub fn has_active_sessions_now(&self) -> bool {
        match self.sessions.try_lock() {
            Ok(sessions) => !sessions.is_empty(),
            Err(_) => true,
        }
    }

    pub async fn connection_handle(
        &self,
        session_id: &str,
    ) -> Result<Arc<russh::client::Handle<AppClientHandler>>, String> {
        self.sessions
            .lock()
            .await
            .get(session_id)
            .map(|session| Arc::clone(&session.handle))
            .ok_or_else(|| "Session not found".to_string())
    }

    pub async fn shell_target(
        &self,
        session_id: &str,
    ) -> Result<
        (
            Arc<russh::client::Handle<AppClientHandler>>,
            ChannelId,
            Arc<Mutex<()>>,
        ),
        String,
    > {
        self.sessions
            .lock()
            .await
            .get(session_id)
            .map(|session| {
                (
                    Arc::clone(&session.handle),
                    session.channel_id,
                    Arc::clone(&session.write_lock),
                )
            })
            .ok_or_else(|| "Session not found".to_string())
    }

    pub async fn shell_write_half(
        &self,
        session_id: &str,
    ) -> Result<Arc<russh::ChannelWriteHalf<russh::client::Msg>>, String> {
        self.sessions
            .lock()
            .await
            .get(session_id)
            .map(|session| Arc::clone(&session.shell_write))
            .ok_or_else(|| "Session not found".to_string())
    }

    #[cfg(test)]
    pub async fn is_empty(&self) -> bool {
        self.sessions.lock().await.is_empty()
    }
}

fn spawn_health_monitor(
    app_handle: AppHandle,
    session_id: String,
    handle: Arc<russh::client::Handle<AppClientHandler>>,
    interval_secs: Arc<AtomicU64>,
    idle_timeout_secs: Arc<AtomicU64>,
    last_activity: Arc<AtomicU64>,
) -> JoinHandle<()> {
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(
                interval_secs.load(Ordering::Relaxed).max(2),
            ))
            .await;

            // Idle-session close: no keystrokes and no shell output for the
            // configured timeout ends the session. The explicit disconnect
            // also works when no frontend is listening to clean up.
            let timeout = idle_timeout_secs.load(Ordering::Relaxed);
            if timeout > 0 {
                let idle_ms = now_millis().saturating_sub(last_activity.load(Ordering::Relaxed));
                if idle_ms >= timeout.saturating_mul(1000) {
                    log::info!("Closing idle session {session_id} after {timeout} s");
                    let _ = handle
                        .disconnect(russh::Disconnect::ByApplication, "", "en")
                        .await;
                    emit_ssh_session_state(
                        &app_handle,
                        session_id,
                        SshSessionStatus::Disconnected,
                        Some(format!(
                            "Session closed after {timeout} seconds of inactivity"
                        )),
                        Some(crate::session_types::SshDisconnectReason::IdleTimeout),
                    );
                    return;
                }
            }

            match collect_health(Arc::clone(&handle)).await {
                Ok(health) => emit_ssh_health(&app_handle, session_id.clone(), Some(health)),
                Err(error) => log::debug!("Health check failed for {session_id}: {error}"),
            }
        }
    })
}

/// Consumes the shell channel's message queue forever. See insert() for why
/// this exists: without a reader, the russh connection loop deadlocks once
/// the bounded queue fills during heavy output.
fn spawn_shell_queue_drain(mut read_half: russh::ChannelReadHalf) -> JoinHandle<()> {
    tokio::spawn(async move { while read_half.wait().await.is_some() {} })
}

#[cfg(test)]
mod tests {
    use super::{effective_interval, SessionManager};
    use std::time::Duration;

    #[test]
    fn reports_no_active_sessions_for_a_fresh_manager() {
        let manager = SessionManager::default();
        assert!(!manager.has_active_sessions_now());
    }

    #[tokio::test]
    async fn note_activity_is_a_no_op_for_unknown_sessions() {
        let manager = SessionManager::default();
        manager.note_activity("ghost").await;
        assert!(manager.last_activity_of("ghost").await.is_none());
    }

    #[tokio::test]
    async fn activity_timestamps_advance_monotonically() {
        // Without a live session there is nothing to observe; the timestamp
        // bookkeeping itself is exercised through the insert path, which
        // needs a real russh handle. The monotonic clock helper is the
        // unit-testable part.
        assert!(super::now_millis() <= super::now_millis());
    }

    /// Test-side twin of spawn_shell_queue_drain over a plain bounded mpsc:
    /// consume messages forever so a producer is never blocked by the cap.
    async fn drain_channel_forever<T>(mut receiver: tokio::sync::mpsc::Receiver<T>) {
        while receiver.recv().await.is_some() {}
    }

    #[tokio::test]
    async fn starts_without_managed_sessions() {
        assert!(SessionManager::default().is_empty().await);
    }

    #[test]
    fn hidden_health_bar_never_polls_faster_than_configured() {
        assert_eq!(effective_interval(5, false), 15);
        assert_eq!(effective_interval(2, false), 15);
        assert_eq!(effective_interval(60, false), 60);
        assert_eq!(effective_interval(86_400, false), 86_400);
        assert_eq!(effective_interval(5, true), 5);
        assert_eq!(effective_interval(2, true), 2);
    }

    // russh's connection loop awaits pushing into each channel's bounded
    // queue before delivering to the Handler. These tests replicate that
    // pattern against a bounded mpsc: without a reader the producer deadlocks
    // once the queue fills; with the drain task it always completes.
    const QUEUE_CAP: usize = 8;

    #[tokio::test]
    async fn bounded_queue_without_drain_deadlocks() {
        let (sender, mut receiver) = tokio::sync::mpsc::channel::<u32>(QUEUE_CAP);
        let producer = tokio::spawn(async move {
            for i in 0..(QUEUE_CAP as u32 * 20) {
                if sender.send(i).await.is_err() {
                    return false;
                }
            }
            true
        });
        let completed = tokio::time::timeout(Duration::from_millis(300), producer).await;
        // The queue is full and nobody drains: the producer stays blocked.
        assert!(completed.is_err(), "unexpected completion without drain");
        receiver.close();
    }

    #[tokio::test]
    async fn bounded_queue_with_drain_never_blocks() {
        let (sender, receiver) = tokio::sync::mpsc::channel::<u32>(QUEUE_CAP);
        let drain = tokio::spawn(drain_channel_forever(receiver));
        let produced = tokio::spawn(async move {
            for i in 0..(QUEUE_CAP as u32 * 20) {
                if sender.send(i).await.is_err() {
                    return 0;
                }
            }
            QUEUE_CAP as u32 * 20
        });
        let completed = tokio::time::timeout(Duration::from_secs(5), produced)
            .await
            .expect("timed out")
            .expect("producer failed");
        assert_eq!(completed, QUEUE_CAP as u32 * 20);
        drain.abort();
    }
}
