//! Local terminal backend: spawns the user's shell in a pseudo terminal and
//! streams bytes between the pty and the terminal UI.

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

const READ_CHUNK_BYTES: usize = 16 * 1024;

/// Which program a shell spec launches and with which arguments.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ShellSpec {
    pub program: String,
    pub args: Vec<String>,
}

/// A selectable local shell profile. The automatic option has id `auto` and
/// an empty program; its args select the detected default.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalShellOption {
    pub id: String,
    /// `auto` | `pwsh` | `powershell` | `cmd` | `git-bash` | `wsl` | `unix`
    pub kind: String,
    pub program: String,
    pub args: Vec<String>,
}

fn shell_default_args(program: &str) -> Vec<String> {
    let stem = Path::new(program)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or(program)
        .to_ascii_lowercase();
    if stem == "pwsh" || stem == "powershell" {
        vec!["-NoLogo".to_string()]
    } else {
        Vec::new()
    }
}

fn auto_option() -> LocalShellOption {
    LocalShellOption {
        id: "auto".to_string(),
        kind: "auto".to_string(),
        program: String::new(),
        args: Vec::new(),
    }
}

#[cfg(windows)]
fn find_program(name: &str, extra_paths: &[&str]) -> Option<String> {
    if let Some(path) = find_in_path(name) {
        return Some(path.to_string_lossy().into_owned());
    }
    extra_paths
        .iter()
        .map(PathBuf::from)
        .find(|path| path.is_file())
        .map(|path| path.to_string_lossy().into_owned())
}

#[cfg(windows)]
fn git_bash_path() -> Option<String> {
    let mut candidates: Vec<PathBuf> = vec![
        PathBuf::from(r"C:\Program Files\Git\bin\bash.exe"),
        PathBuf::from(r"C:\Program Files (x86)\Git\bin\bash.exe"),
    ];
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        candidates.push(
            PathBuf::from(local)
                .join("Programs")
                .join("Git")
                .join("bin")
                .join("bash.exe"),
        );
    }
    candidates
        .into_iter()
        .find(|path| path.is_file())
        .map(|path| path.to_string_lossy().into_owned())
}

/// `wsl.exe -l -q` writes UTF-16LE lines on Windows; also accept UTF-8 so the
/// parser stays testable and survives output format changes.
pub fn parse_wsl_distributions(bytes: &[u8]) -> Vec<String> {
    let looks_utf16 = bytes.iter().skip(1).step_by(2).any(|byte| *byte == 0);
    let text = if looks_utf16 {
        let units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    };
    let mut seen = std::collections::HashSet::new();
    text.lines()
        .map(|line| line.trim().trim_matches('\0').trim())
        .filter(|line| !line.is_empty())
        .filter(|line| seen.insert(line.to_ascii_lowercase()))
        .map(str::to_string)
        .collect()
}

#[cfg(windows)]
fn wsl_distributions(wsl_path: &str) -> Vec<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    std::process::Command::new(wsl_path)
        .args(["-l", "-q"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| parse_wsl_distributions(&output.stdout))
        .unwrap_or_default()
}

/// Detected shell profiles the local terminal can launch. The first entry is
/// always the automatic option.
pub fn shell_profiles() -> Vec<LocalShellOption> {
    let mut options = vec![auto_option()];
    #[cfg(windows)]
    {
        if let Some(program) =
            find_program("pwsh.exe", &[r"C:\Program Files\PowerShell\7\pwsh.exe"])
        {
            options.push(LocalShellOption {
                id: "pwsh".to_string(),
                kind: "pwsh".to_string(),
                program,
                args: vec!["-NoLogo".to_string()],
            });
        }
        if let Some(program) = find_program(
            "powershell.exe",
            &[r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"],
        ) {
            options.push(LocalShellOption {
                id: "powershell".to_string(),
                kind: "powershell".to_string(),
                program,
                args: vec!["-NoLogo".to_string()],
            });
        }
        let cmd = find_program("cmd.exe", &[r"C:\Windows\System32\cmd.exe"])
            .unwrap_or_else(|| "cmd.exe".to_string());
        options.push(LocalShellOption {
            id: "cmd".to_string(),
            kind: "cmd".to_string(),
            program: cmd,
            args: Vec::new(),
        });
        if let Some(program) = git_bash_path() {
            options.push(LocalShellOption {
                id: "git-bash".to_string(),
                kind: "git-bash".to_string(),
                program,
                args: vec!["--login".to_string(), "-i".to_string()],
            });
        }
        if let Some(wsl) = find_program("wsl.exe", &[r"C:\Windows\System32\wsl.exe"]) {
            for distro in wsl_distributions(&wsl) {
                options.push(LocalShellOption {
                    id: format!("wsl:{distro}"),
                    kind: "wsl".to_string(),
                    program: wsl.clone(),
                    args: vec!["-d".to_string(), distro],
                });
            }
        }
    }
    #[cfg(not(windows))]
    {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Some(shell) = std::env::var_os("SHELL")
            .map(PathBuf::from)
            .filter(|path| is_executable(path))
        {
            candidates.push(shell);
        }
        for candidate in ["/bin/bash", "/bin/zsh", "/bin/sh"] {
            let path = PathBuf::from(candidate);
            if is_executable(&path) {
                candidates.push(path);
            }
        }
        let mut seen = std::collections::HashSet::new();
        for path in candidates {
            let program = path.to_string_lossy().into_owned();
            if !seen.insert(program.clone()) {
                continue;
            }
            let id = path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| program.clone());
            options.push(LocalShellOption {
                id,
                kind: "unix".to_string(),
                program,
                args: Vec::new(),
            });
        }
    }
    options
}

#[cfg(windows)]
fn find_in_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join(name))
        .find(|candidate| candidate.is_file())
}

#[cfg(not(windows))]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

/// Pick the user's shell: an explicit override first, then platform defaults
/// (`pwsh.exe`, `powershell.exe`, `cmd.exe` on Windows; `$SHELL`, bash, zsh,
/// sh elsewhere).
pub fn resolve_shell(override_shell: Option<&str>) -> ShellSpec {
    if let Some(path) = override_shell
        .map(str::trim)
        .filter(|path| !path.is_empty())
    {
        return ShellSpec {
            program: path.to_string(),
            args: shell_default_args(path),
        };
    }
    #[cfg(windows)]
    {
        for candidate in ["pwsh.exe", "powershell.exe"] {
            if find_in_path(candidate).is_some() {
                return ShellSpec {
                    program: candidate.to_string(),
                    args: vec!["-NoLogo".to_string()],
                };
            }
        }
        ShellSpec {
            program: "cmd.exe".to_string(),
            args: Vec::new(),
        }
    }
    #[cfg(not(windows))]
    {
        if let Some(shell) = std::env::var_os("SHELL")
            .map(PathBuf::from)
            .filter(|path| is_executable(path))
        {
            return ShellSpec {
                program: shell.to_string_lossy().into_owned(),
                args: Vec::new(),
            };
        }
        for candidate in ["/bin/bash", "/bin/zsh", "/bin/sh"] {
            if is_executable(Path::new(candidate)) {
                return ShellSpec {
                    program: candidate.to_string(),
                    args: Vec::new(),
                };
            }
        }
        ShellSpec {
            program: "/bin/sh".to_string(),
            args: Vec::new(),
        }
    }
}

/// Resolve a launch request: a custom program (with optional explicit args)
/// wins, then a detected profile id, then automatic detection.
pub fn resolve_shell_request(
    profile: Option<&str>,
    override_shell: Option<&str>,
    override_args: Option<&[String]>,
) -> ShellSpec {
    if let Some(program) = override_shell
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        return ShellSpec {
            program: program.to_string(),
            args: override_args
                .map(<[String]>::to_vec)
                .unwrap_or_else(|| shell_default_args(program)),
        };
    }
    if let Some(id) = profile
        .map(str::trim)
        .filter(|value| !value.is_empty() && *value != "auto")
    {
        if let Some(found) = shell_profiles().into_iter().find(|option| option.id == id) {
            return ShellSpec {
                program: found.program,
                args: found.args,
            };
        }
    }
    resolve_shell(None)
}

fn pty_size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.max(1),
        cols: cols.max(1),
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn default_working_dir() -> Option<String> {
    let key = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var(key).ok().filter(|value| !value.is_empty())
}

/// Split a chunk into the longest valid UTF-8 prefix and any trailing partial
/// character, replacing invalid byte sequences instead of panicking.
pub fn split_incomplete_utf8(buffer: &[u8]) -> (String, Vec<u8>) {
    match std::str::from_utf8(buffer) {
        Ok(text) => (text.to_string(), Vec::new()),
        Err(error) => {
            let valid = error.valid_up_to();
            if error.error_len().is_some() {
                // Invalid sequence: emit everything lossily and start fresh.
                (String::from_utf8_lossy(buffer).into_owned(), Vec::new())
            } else {
                let ready = std::str::from_utf8(&buffer[..valid])
                    .unwrap_or_default()
                    .to_string();
                (ready, buffer[valid..].to_vec())
            }
        }
    }
}

struct LocalShell {
    generation: u64,
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

/// Live local shells keyed by terminal session id.
#[derive(Default)]
pub struct LocalShellManager {
    shells: Mutex<HashMap<String, LocalShell>>,
    next_generation: AtomicU64,
}

/// Inputs for launching a local shell in a pty.
#[derive(Clone, Debug, Default)]
pub struct LocalShellRequest<'a> {
    pub cols: u16,
    pub rows: u16,
    pub profile: Option<&'a str>,
    pub shell: Option<&'a str>,
    pub args: Option<&'a [String]>,
    pub cwd: Option<&'a str>,
}

impl LocalShellManager {
    /// Start a shell in a pty for `session_id`, replacing any previous one.
    pub fn open(
        &self,
        app_handle: &AppHandle,
        session_id: &str,
        request: LocalShellRequest<'_>,
    ) -> Result<(), String> {
        self.close(session_id);

        let spec = resolve_shell_request(request.profile, request.shell, request.args);
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(pty_size(request.cols, request.rows))
            .map_err(|error| format!("Failed to open a pty: {error}"))?;

        let mut command = CommandBuilder::new(&spec.program);
        for arg in &spec.args {
            command.arg(arg);
        }
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        if let Some(dir) = request.cwd.map(str::to_string).or_else(default_working_dir) {
            if Path::new(&dir).is_dir() {
                command.cwd(dir);
            }
        }

        let mut child = pair
            .slave
            .spawn_command(command)
            .map_err(|error| format!("Failed to start {}: {error}", spec.program))?;
        drop(pair.slave);

        let master = pair.master;
        let mut reader = master
            .try_clone_reader()
            .map_err(|error| format!("Failed to read from the pty: {error}"))?;
        let writer = master
            .take_writer()
            .map_err(|error| format!("Failed to write to the pty: {error}"))?;
        let killer = child.clone_killer();

        let generation = self.next_generation.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Vec<u8>>();

        // Coalesce output and carry incomplete UTF-8 across chunk boundaries.
        let data_event = format!("terminal-data-{session_id}");
        let emit_handle = app_handle.clone();
        tauri::async_runtime::spawn(async move {
            let mut pending: Vec<u8> = Vec::new();
            while let Some(chunk) = rx.recv().await {
                pending.extend_from_slice(&chunk);
                let (ready, rest) = split_incomplete_utf8(&pending);
                pending = rest;
                if !ready.is_empty() {
                    if let Err(error) = emit_handle.emit(&data_event, ready) {
                        log::warn!("Failed to emit terminal output for {data_event}: {error}");
                    }
                }
            }
            if !pending.is_empty() {
                let tail = String::from_utf8_lossy(&pending).into_owned();
                let _ = emit_handle.emit(&data_event, tail);
            }
        });

        let read_session = session_id.to_string();
        std::thread::Builder::new()
            .name(format!("local-shell-read-{read_session}"))
            .spawn(move || {
                let mut buffer = [0u8; READ_CHUNK_BYTES];
                loop {
                    match reader.read(&mut buffer) {
                        Ok(0) => break,
                        Ok(count) => {
                            if tx.send(buffer[..count].to_vec()).is_err() {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }
            })
            .map_err(|error| format!("Failed to start the pty reader: {error}"))?;

        let exit_event = format!("local-shell-exit-{session_id}");
        let wait_handle = app_handle.clone();
        let wait_session = session_id.to_string();
        std::thread::Builder::new()
            .name(format!("local-shell-wait-{wait_session}"))
            .spawn(move || {
                let code = match child.wait() {
                    Ok(status) => status.exit_code(),
                    Err(_) => u32::MAX,
                };
                if let Some(manager) = wait_handle.try_state::<LocalShellManager>() {
                    manager.remove_generation(&wait_session, generation);
                }
                let _ = wait_handle.emit(&exit_event, code);
            })
            .map_err(|error| format!("Failed to start the shell waiter: {error}"))?;

        self.shells
            .lock()
            .map_err(|_| "Local shell manager is unavailable".to_string())?
            .insert(
                session_id.to_string(),
                LocalShell {
                    generation,
                    writer,
                    master,
                    killer,
                },
            );
        Ok(())
    }

    pub fn write(&self, session_id: &str, data: &str) -> Result<(), String> {
        let mut shells = self
            .shells
            .lock()
            .map_err(|_| "Local shell manager is unavailable".to_string())?;
        let shell = shells
            .get_mut(session_id)
            .ok_or_else(|| "Local shell is not running".to_string())?;
        shell
            .writer
            .write_all(data.as_bytes())
            .map_err(|error| format!("Failed to write to the local shell: {error}"))?;
        shell
            .writer
            .flush()
            .map_err(|error| format!("Failed to flush the local shell: {error}"))
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let shells = self
            .shells
            .lock()
            .map_err(|_| "Local shell manager is unavailable".to_string())?;
        let shell = shells
            .get(session_id)
            .ok_or_else(|| "Local shell is not running".to_string())?;
        shell
            .master
            .resize(pty_size(cols, rows))
            .map_err(|error| format!("Failed to resize the local shell: {error}"))
    }

    pub fn close(&self, session_id: &str) {
        let removed = self
            .shells
            .lock()
            .ok()
            .and_then(|mut shells| shells.remove(session_id));
        if let Some(shell) = removed {
            teardown_shell(shell);
        }
    }

    pub fn close_all(&self) {
        if let Ok(mut shells) = self.shells.lock() {
            for (_, shell) in shells.drain() {
                teardown_shell(shell);
            }
        }
    }

    fn remove_generation(&self, session_id: &str, generation: u64) {
        let removed = self.shells.lock().ok().and_then(|mut shells| {
            let matches = shells
                .get(session_id)
                .is_some_and(|shell| shell.generation == generation);
            if matches {
                shells.remove(session_id)
            } else {
                None
            }
        });
        if let Some(shell) = removed {
            teardown_shell(shell);
        }
    }
}

/// Tear down a shell without blocking the caller. `ClosePseudoConsole` (run
/// when the master pty drops) blocks on Windows versions before 11 24H2 until
/// the output pipe drains, so it runs on a detached thread while the reader
/// keeps draining. Closing the writer first closes the shell's stdin pipe.
fn teardown_shell(shell: LocalShell) {
    let LocalShell {
        writer,
        master,
        mut killer,
        ..
    } = shell;
    let _ = killer.kill();
    drop(writer);
    let _ = std::thread::Builder::new()
        .name("local-shell-pty-close".to_string())
        .spawn(move || drop(master));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    #[test]
    fn splits_partial_utf8_tails() {
        let (ready, rest) = split_incomplete_utf8(&[b'a', 0xC3]);
        assert_eq!(ready, "a");
        assert_eq!(rest, vec![0xC3]);
        let (ready, rest) = split_incomplete_utf8(&[0xC3, 0xA9, b'b']);
        assert_eq!(ready, "\u{e9}b");
        assert_eq!(rest, Vec::<u8>::new());
    }

    #[test]
    fn replaces_invalid_sequences() {
        let (ready, rest) = split_incomplete_utf8(&[b'a', 0xFF, b'b']);
        assert!(ready.contains('a') && ready.contains('b'));
        assert!(ready.contains('\u{FFFD}'));
        assert!(rest.is_empty());
    }

    #[test]
    fn override_shell_wins() {
        let spec = resolve_shell(Some("  C:/custom/shell.exe  "));
        assert_eq!(spec.program, "C:/custom/shell.exe");
        assert!(spec.args.is_empty());
    }

    #[test]
    fn override_shell_flags_powershell_variants() {
        assert_eq!(
            resolve_shell(Some("pwsh.exe")).args,
            vec!["-NoLogo".to_string()]
        );
        assert_eq!(
            resolve_shell(Some("powershell")).args,
            vec!["-NoLogo".to_string()]
        );
        assert!(resolve_shell(Some("cmd.exe")).args.is_empty());
    }

    #[test]
    fn shell_profiles_start_with_auto() {
        let options = shell_profiles();
        assert_eq!(options[0].id, "auto");
        assert_eq!(options[0].kind, "auto");
        assert!(options[0].program.is_empty());
        #[cfg(windows)]
        assert!(options.iter().any(|option| option.id == "cmd"));
        assert!(options
            .iter()
            .all(|option| option.id == "auto" || !option.program.is_empty()));
        let mut ids: Vec<&str> = options.iter().map(|option| option.id.as_str()).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), options.len(), "profile ids must be unique");
    }

    #[test]
    fn resolves_profile_and_custom_requests() {
        let custom = resolve_shell_request(
            Some("cmd"),
            Some("C:/tools/mysh.exe"),
            Some(&["-x".to_string()]),
        );
        assert_eq!(custom.program, "C:/tools/mysh.exe");
        assert_eq!(custom.args, vec!["-x".to_string()]);

        let fallback = resolve_shell_request(Some("missing-profile"), None, None);
        assert_eq!(fallback, resolve_shell(None));

        #[cfg(windows)]
        {
            let cmd = resolve_shell_request(Some("cmd"), None, None);
            assert!(!cmd.program.is_empty());
            assert!(cmd.args.is_empty());
        }
    }

    #[test]
    fn parses_wsl_distributions_from_utf16_and_utf8() {
        let text = "Ubuntu-24.04\r\nDebian\r\n\r\nubuntu-24.04\r\n";
        let utf16: Vec<u8> = text.encode_utf16().flat_map(u16::to_le_bytes).collect();
        assert_eq!(
            parse_wsl_distributions(&utf16),
            vec!["Ubuntu-24.04".to_string(), "Debian".to_string()]
        );
        assert_eq!(
            parse_wsl_distributions(b"Ubuntu-24.04\nDebian\n"),
            vec!["Ubuntu-24.04".to_string(), "Debian".to_string()]
        );
        assert!(parse_wsl_distributions(b"\r\n").is_empty());
    }

    #[test]
    fn default_shell_is_a_known_program() {
        let spec = resolve_shell(None);
        assert!(!spec.program.trim().is_empty());
        #[cfg(windows)]
        assert!(spec.program.ends_with(".exe"), "program: {}", spec.program);
        #[cfg(not(windows))]
        assert!(spec.program.starts_with('/'));
    }

    #[test]
    fn pty_round_trips_command_output() {
        let pty_system = native_pty_system();
        let pair = pty_system.openpty(pty_size(80, 24)).expect("open pty");
        #[cfg(windows)]
        let command = {
            let mut command = CommandBuilder::new("cmd.exe");
            command.args(["/C", "echo", "mobaxtauri-pty-check"]);
            command
        };
        #[cfg(not(windows))]
        let command = {
            let mut command = CommandBuilder::new("/bin/sh");
            command.args(["-c", "echo mobaxtauri-pty-check"]);
            command
        };
        let mut child = pair.slave.spawn_command(command).expect("spawn command");
        drop(pair.slave);
        let mut writer = pair.master.take_writer().expect("take writer");
        let mut reader = pair.master.try_clone_reader().expect("clone reader");
        let (tx, rx) = mpsc::channel::<Vec<u8>>();
        std::thread::spawn(move || {
            let mut buffer = [0u8; 4096];
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(count) => {
                        if tx.send(buffer[..count].to_vec()).is_err() {
                            break;
                        }
                    }
                }
            }
        });

        let mut all = Vec::new();
        let mut saw_marker = false;
        let mut answered_reports = 0usize;
        let deadline = Instant::now() + Duration::from_secs(15);
        while Instant::now() < deadline {
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(chunk) => {
                    all.extend_from_slice(&chunk);
                    // ConPTY asks for the cursor position (CSI 6n) and waits
                    // for the terminal to answer before engaging the screen.
                    let reports = all
                        .windows(4)
                        .filter(|window| *window == b"\x1b[6n")
                        .count();
                    while answered_reports < reports {
                        let _ = writer.write_all(b"\x1b[1;1R");
                        let _ = writer.flush();
                        answered_reports += 1;
                    }
                    if String::from_utf8_lossy(&all).contains("mobaxtauri-pty-check") {
                        saw_marker = true;
                        break;
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }

        let _ = child.kill();
        drop(child);
        // ClosePseudoConsole can block on older Windows versions, so drop the
        // master off the test thread while the reader above keeps draining.
        let master = pair.master;
        std::thread::spawn(move || drop(master));
        assert!(
            saw_marker,
            "expected command output, got {:?}",
            String::from_utf8_lossy(&all)
        );
    }
}
