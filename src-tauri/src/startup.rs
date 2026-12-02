//! Startup beacon: records how far each launch got so the next launch can
//! tell the user when the previous one died before reaching the UI.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const BEACON_FILE: &str = "startup-state.json";

/// Snapshot of a launch that never reached the ready phase.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct StartupReport {
    pub phase: String,
    pub since_ms: u64,
    pub app_version: String,
    pub pid: u32,
}

pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

fn temporary_path(path: &Path) -> PathBuf {
    path.with_extension("json.tmp")
}

fn write_report(path: &Path, report: &StartupReport) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("Failed to create startup state directory: {error}"))?;
    }
    let encoded = serde_json::to_vec(report)
        .map_err(|error| format!("Failed to encode startup state: {error}"))?;
    let temporary = temporary_path(path);
    std::fs::write(&temporary, encoded)
        .map_err(|error| format!("Failed to write startup state: {error}"))?;
    if path.exists() {
        std::fs::remove_file(path)
            .map_err(|error| format!("Failed to replace startup state: {error}"))?;
    }
    std::fs::rename(&temporary, path)
        .map_err(|error| format!("Failed to commit startup state: {error}"))?;
    Ok(())
}

fn read_report(path: &Path) -> Option<StartupReport> {
    let encoded = std::fs::read(path).ok()?;
    serde_json::from_slice(&encoded).ok()
}

fn clear_report(path: &Path) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("Failed to clear startup state: {error}")),
    }
}

/// Tracks the launch in progress and remembers the previous one if it died
/// before reaching the ready phase.
pub struct StartupService {
    path: Mutex<Option<PathBuf>>,
    previous: Mutex<Option<StartupReport>>,
}

impl Default for StartupService {
    fn default() -> Self {
        Self {
            path: Mutex::new(None),
            previous: Mutex::new(None),
        }
    }
}

impl StartupService {
    /// Attach the beacon file, remember an unfinished previous launch, and
    /// record that this one has started.
    pub fn attach(&self, app_handle: &AppHandle) {
        let path = app_handle
            .path()
            .app_data_dir()
            .map(|directory| directory.join(BEACON_FILE));
        let Ok(path) = path else {
            log::warn!("Failed to resolve startup beacon path");
            return;
        };
        if let Some(report) = read_report(&path) {
            if report.phase != "ready" {
                log::warn!(
                    "Previous launch ended during phase '{}' (since {})",
                    report.phase,
                    report.since_ms
                );
                if let Ok(mut previous) = self.previous.lock() {
                    *previous = Some(report);
                }
            }
        }
        if let Ok(mut slot) = self.path.lock() {
            *slot = Some(path);
        }
        self.note_phase("init");
    }

    /// Record the current phase in the beacon file.
    pub fn note_phase(&self, phase: &str) {
        let path = self.path.lock().ok().and_then(|slot| slot.clone());
        let Some(path) = path else { return };
        let report = StartupReport {
            phase: phase.to_string(),
            since_ms: now_millis(),
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            pid: std::process::id(),
        };
        if let Err(error) = write_report(&path, &report) {
            log::warn!("Failed to record startup phase '{phase}': {error}");
        }
    }

    /// The previous launch never reached the ready phase.
    pub fn previous_report(&self) -> Option<StartupReport> {
        self.previous.lock().ok().and_then(|report| report.clone())
    }

    /// Mark the launch as complete and remove the beacon file.
    pub fn mark_ready(&self) {
        let path = self.path.lock().ok().and_then(|slot| slot.clone());
        if let Some(path) = path {
            if let Err(error) = clear_report(&path) {
                log::warn!("Failed to clear startup beacon: {error}");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_beacon(name: &str) -> PathBuf {
        let directory = std::env::temp_dir().join(format!(
            "mobaxtauri-startup-test-{name}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&directory);
        directory.join(BEACON_FILE)
    }

    #[test]
    fn beacon_round_trips_and_clears() {
        let path = temp_beacon("round-trip");
        let report = StartupReport {
            phase: "page-load".into(),
            since_ms: 1234,
            app_version: "0.16.0".into(),
            pid: 42,
        };
        write_report(&path, &report).expect("write beacon");
        assert_eq!(read_report(&path), Some(report));
        clear_report(&path).expect("clear beacon");
        assert_eq!(read_report(&path), None);
        // Clearing twice is fine.
        clear_report(&path).expect("clear missing beacon");
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn beacon_overwrites_previous_phase() {
        let path = temp_beacon("overwrite");
        let first = StartupReport {
            phase: "init".into(),
            since_ms: 1,
            app_version: "0.16.0".into(),
            pid: 1,
        };
        let second = StartupReport {
            phase: "page-load".into(),
            since_ms: 2,
            app_version: "0.16.0".into(),
            pid: 1,
        };
        write_report(&path, &first).expect("write first");
        write_report(&path, &second).expect("write second");
        assert_eq!(read_report(&path), Some(second));
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn unreadable_beacon_is_ignored() {
        let path = temp_beacon("corrupt");
        std::fs::create_dir_all(path.parent().unwrap()).expect("temp dir");
        std::fs::write(&path, b"not json").expect("write corrupt");
        assert_eq!(read_report(&path), None);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
