//! Support report: environment summary, startup beacon, and redacted log
//! tails, written as one plain-text file users can attach to a report.

use std::path::{Path, PathBuf};

const MAX_LOG_BYTES: usize = 64 * 1024;
const MAX_LOG_FILES: usize = 3;

/// Drop lines that could carry secrets; the app does not log credentials, but
/// user-supplied commands or URLs can mention them.
pub fn redact_line(line: &str) -> bool {
    let lowered = line.to_ascii_lowercase();
    !(lowered.contains("password")
        || lowered.contains("passphrase")
        || lowered.contains("private key")
        || lowered.contains("secret"))
}

fn read_tail(path: &Path, max_bytes: usize) -> String {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut file) = std::fs::File::open(path) else {
        return String::new();
    };
    let length = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    let start = length.saturating_sub(max_bytes as u64);
    let mut buffer = Vec::new();
    if file.seek(SeekFrom::Start(start)).is_err() || file.read_to_end(&mut buffer).is_err() {
        return String::new();
    }
    let mut text = String::from_utf8_lossy(&buffer).to_string();
    if start > 0 {
        // Drop the partial first line of a mid-file tail.
        if let Some(index) = text.find('\n') {
            text = text[index + 1..].to_string();
        }
    }
    text
}

pub struct ReportInputs<'a> {
    pub app_version: &'a str,
    pub webview_version: &'a str,
    pub safe_mode: bool,
    pub data_dir: Option<&'a Path>,
    pub log_dir: Option<&'a Path>,
    pub startup_state: Option<&'a str>,
}

/// Assemble the report; `log_dir` entries are read newest-first.
pub fn build_report(inputs: &ReportInputs<'_>, now_ms: u64) -> String {
    let mut report = String::new();
    report.push_str("MobaXTauri diagnostics report\n");
    report.push_str("=============================\n\n");
    report.push_str(&format!("Generated (unix ms): {now_ms}\n"));
    report.push_str(&format!("App version: {}\n", inputs.app_version));
    report.push_str(&format!(
        "OS: {} ({})\n",
        std::env::consts::OS,
        std::env::consts::ARCH
    ));
    report.push_str(&format!("WebView2: {}\n", inputs.webview_version));
    report.push_str(&format!("Safe mode: {}\n", inputs.safe_mode));
    report.push_str(&format!(
        "Data directory: {}\n",
        inputs
            .data_dir
            .map(|path| path.display().to_string())
            .unwrap_or_else(|| "<unresolved>".into())
    ));
    report.push_str(&format!(
        "Log directory: {}\n\n",
        inputs
            .log_dir
            .map(|path| path.display().to_string())
            .unwrap_or_else(|| "<unresolved>".into())
    ));

    report.push_str("Startup state\n");
    report.push_str("-------------\n");
    match inputs.startup_state {
        Some(state) => report.push_str(state),
        None => report.push_str("<no startup-state.json; the last launch reached the UI>"),
    }
    report.push_str("\n\n");

    report.push_str("Logs (newest first, tails only)\n");
    report.push_str("------------------------------\n");
    let mut files: Vec<PathBuf> = inputs
        .log_dir
        .map(|dir| {
            std::fs::read_dir(dir)
                .map(|entries| {
                    entries
                        .filter_map(|entry| entry.ok())
                        .map(|entry| entry.path())
                        .filter(|path| path.extension().is_some_and(|ext| ext == "log"))
                        .collect()
                })
                .unwrap_or_default()
        })
        .unwrap_or_default();
    files.sort_by_key(|path| {
        std::fs::metadata(path)
            .and_then(|meta| meta.modified())
            .ok()
            .map(std::cmp::Reverse)
    });
    files.truncate(MAX_LOG_FILES);

    if files.is_empty() {
        report.push_str("<no log files>\n");
    }
    for path in files {
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default();
        report.push_str(&format!("\n--- {name} ---\n"));
        let tail = read_tail(&path, MAX_LOG_BYTES);
        for line in tail.lines() {
            if redact_line(line) {
                report.push_str(line);
                report.push('\n');
            }
        }
    }
    report
}

/// Write the report into `directory` and return the created path.
pub fn write_report(directory: &Path, content: &str) -> Result<PathBuf, String> {
    std::fs::create_dir_all(directory)
        .map_err(|error| format!("Failed to create report directory: {error}"))?;
    let path = directory.join(format!(
        "diagnostics-report-{}.txt",
        crate::startup::now_millis()
    ));
    std::fs::write(&path, content).map_err(|error| format!("Failed to write report: {error}"))?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let directory = std::env::temp_dir().join(format!(
            "mobaxtauri-report-test-{name}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).expect("temp dir");
        directory
    }

    #[test]
    fn report_includes_environment_state_and_redacted_logs() {
        let dir = temp_dir("logs");
        std::fs::write(
            dir.join("MobaXTauri.log"),
            "line one\nPOSTGRES_PASSWORD=hunter2\nline three\n",
        )
        .expect("write log");

        let report = build_report(
            &ReportInputs {
                app_version: "0.17.0",
                webview_version: "120.0.1",
                safe_mode: true,
                data_dir: Some(&dir),
                log_dir: Some(&dir),
                startup_state: Some("{\"phase\":\"init\"}"),
            },
            1234,
        );

        assert!(report.contains("App version: 0.17.0"));
        assert!(report.contains("WebView2: 120.0.1"));
        assert!(report.contains("Safe mode: true"));
        assert!(report.contains("{\"phase\":\"init\"}"));
        assert!(report.contains("line one"));
        assert!(report.contains("line three"));
        assert!(!report.contains("hunter2"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn report_handles_missing_logs_and_state() {
        let dir = temp_dir("empty");
        let report = build_report(
            &ReportInputs {
                app_version: "0.17.0",
                webview_version: "unknown",
                safe_mode: false,
                data_dir: None,
                log_dir: Some(&dir),
                startup_state: None,
            },
            1,
        );
        assert!(report.contains("<no log files>"));
        assert!(report.contains("reached the UI"));
        assert!(report.contains("<unresolved>"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn report_keeps_only_the_last_lines_of_large_logs() {
        let dir = temp_dir("large");
        let mut content = String::new();
        for index in 0..20000 {
            content.push_str(&format!("line {index} with padding\n"));
        }
        std::fs::write(dir.join("MobaXTauri.log"), content).expect("write log");
        let report = build_report(
            &ReportInputs {
                app_version: "0.17.0",
                webview_version: "unknown",
                safe_mode: false,
                data_dir: None,
                log_dir: Some(&dir),
                startup_state: None,
            },
            1,
        );
        assert!(report.contains("line 19999"));
        assert!(!report.contains("line 0 "));
        let _ = std::fs::remove_dir_all(dir);
    }
}
