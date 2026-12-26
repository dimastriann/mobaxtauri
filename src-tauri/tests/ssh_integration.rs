//! In-process SSH integration tests: the app's real client handler and
//! transfer flows run against a real russh server whose SFTP subsystem is
//! backed by a temp directory. The committed fixture keys serve as both the
//! server host key and the authorized client key; nothing here touches the
//! network beyond loopback.

use std::borrow::Cow;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use mobaxtauri_lib::auth_prompts::AuthPromptService;
use mobaxtauri_lib::known_hosts::KnownHostsService;
use mobaxtauri_lib::ssh::{authenticate_with_agent, ClientHandler, SshSession};
use russh::keys::agent::client::AgentClient;
use russh::keys::ssh_key::{self, HashAlg, PrivateKey};
use russh::server::{
    Auth, ChannelOpenHandle, Handler as ServerHandler, Response, Server as _,
    Session as ServerSession,
};
use russh::ChannelId;
use russh_sftp::protocol::{
    Attrs, Data, File, FileAttributes, Handle, Name, OpenFlags, Status, StatusCode,
};
use russh_sftp::server::{Handler as SftpHandler, StatusReply};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc;

const USER: &str = "testuser";
const PASSWORD: &str = "hunter2-test-password";
const SHELL_BANNER: &str = "test-shell-ready\n";
const REMOTE_PROBE: &[u8] = b"remote-probe";
const TEST_TIMEOUT: Duration = Duration::from_secs(20);

fn fixture_path(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("src")
        .join("test_fixtures")
        .join(name)
}

fn load_fixture_key(name: &str) -> PrivateKey {
    let data = std::fs::read_to_string(fixture_path(name)).expect("fixture key must be readable");
    PrivateKey::from_openssh(&data).expect("fixture key must parse")
}

fn fingerprint_of(key: &ssh_key::PublicKey) -> String {
    key.fingerprint(HashAlg::Sha256).to_string()
}

fn fixture_fingerprint(name: &str) -> String {
    fingerprint_of(load_fixture_key(name).public_key())
}

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moba-ssh-it-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("create temp root");
    dir
}

/// Server-side configuration shared by every client handler.
struct ServerConfig {
    password: String,
    /// Fingerprint accepted for public key auth; a bogus value rejects
    /// every key.
    authorized_fingerprint: String,
    sftp_root: PathBuf,
    /// Bytes echoed back through a remote-forward channel opened by
    /// `tcpip_forward`; the test waits for this to prove the tunnel works.
    remote_probe: Arc<tokio::sync::Mutex<Option<Vec<u8>>>>,
    /// Attributes received by the most recent SFTP SETSTAT request.
    setstat_attrs: Arc<tokio::sync::Mutex<Option<FileAttributes>>>,
    /// Expected OTP for keyboard-interactive auth, when enabled.
    keyboard_interactive_code: Option<String>,
    /// Number of challenge rounds the server requires.
    keyboard_interactive_rounds: usize,
    /// Offset of the first SFTP read, used to prove resume behavior.
    first_read_offset: Arc<tokio::sync::Mutex<Option<u64>>>,
    /// Offset of the first SFTP write, used to prove resume behavior.
    first_write_offset: Arc<tokio::sync::Mutex<Option<u64>>>,
}

/// One connected client's handler: remembers the shell channel for the
/// echo behavior and hands `sftp` channels to russh-sftp.
struct ClientSessions {
    cfg: Arc<ServerConfig>,
    shell_channel: Option<ChannelId>,
    open_channels: HashMap<ChannelId, russh::Channel<russh::server::Msg>>,
    keyboard_interactive_round: usize,
}

impl ClientSessions {
    fn new(cfg: Arc<ServerConfig>) -> Self {
        Self {
            cfg,
            shell_channel: None,
            open_channels: HashMap::new(),
            keyboard_interactive_round: 0,
        }
    }
}

impl ServerHandler for ClientSessions {
    type Error = russh::Error;

    async fn auth_password(&mut self, _user: &str, password: &str) -> Result<Auth, Self::Error> {
        if password == self.cfg.password {
            Ok(Auth::Accept)
        } else {
            Ok(Auth::reject())
        }
    }

    async fn auth_keyboard_interactive(
        &mut self,
        _user: &str,
        _submethods: &str,
        response: Option<Response<'_>>,
    ) -> Result<Auth, Self::Error> {
        let Some(expected) = self.cfg.keyboard_interactive_code.as_deref() else {
            return Ok(Auth::reject());
        };
        match response {
            None => Ok(Auth::Partial {
                name: "MFA".into(),
                instructions: "Enter the test verification code".into(),
                prompts: Cow::Owned(vec![(Cow::Borrowed("Verification code: "), false)]),
            }),
            Some(mut responses) => {
                let code = responses
                    .next()
                    .map(|value| String::from_utf8_lossy(&value).to_string())
                    .unwrap_or_default();
                if code != expected {
                    return Ok(Auth::reject());
                }
                self.keyboard_interactive_round += 1;
                if self.keyboard_interactive_round >= self.cfg.keyboard_interactive_rounds {
                    Ok(Auth::Accept)
                } else {
                    Ok(Auth::Partial {
                        name: "MFA".into(),
                        instructions: "Enter the test verification code again".into(),
                        prompts: Cow::Owned(vec![(Cow::Borrowed("Verification code: "), false)]),
                    })
                }
            }
        }
    }

    async fn auth_publickey(
        &mut self,
        _user: &str,
        public_key: &ssh_key::PublicKey,
    ) -> Result<Auth, Self::Error> {
        if fingerprint_of(public_key) == self.cfg.authorized_fingerprint {
            Ok(Auth::Accept)
        } else {
            Ok(Auth::reject())
        }
    }

    async fn channel_open_session(
        &mut self,
        channel: russh::Channel<russh::server::Msg>,
        reply: ChannelOpenHandle,
        _session: &mut ServerSession,
    ) -> Result<(), Self::Error> {
        reply.accept().await;
        self.open_channels.insert(channel.id(), channel);
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn pty_request(
        &mut self,
        channel: ChannelId,
        _term: &str,
        _col_width: u32,
        _row_height: u32,
        _pix_width: u32,
        _pix_height: u32,
        _modes: &[(russh::Pty, u32)],
        session: &mut ServerSession,
    ) -> Result<(), Self::Error> {
        let _ = session.channel_success(channel);
        Ok(())
    }

    async fn shell_request(
        &mut self,
        channel: ChannelId,
        session: &mut ServerSession,
    ) -> Result<(), Self::Error> {
        let _ = session.channel_success(channel);
        self.shell_channel = Some(channel);
        let _ = session.data(channel, SHELL_BANNER.as_bytes().to_vec());
        Ok(())
    }

    async fn exec_request(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        session: &mut ServerSession,
    ) -> Result<(), Self::Error> {
        let _ = session.channel_success(channel);
        let mut echoed = b"exec: ".to_vec();
        echoed.extend_from_slice(data);
        echoed.push(b'\n');
        let _ = session.data(channel, echoed);
        Ok(())
    }

    async fn window_change_request(
        &mut self,
        _channel: ChannelId,
        _col_width: u32,
        _row_height: u32,
        _pix_width: u32,
        _pix_height: u32,
        _session: &mut ServerSession,
    ) -> Result<(), Self::Error> {
        Ok(())
    }

    async fn data(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        session: &mut ServerSession,
    ) -> Result<(), Self::Error> {
        if self.shell_channel == Some(channel) {
            let _ = session.data(channel, data.to_vec());
        }
        Ok(())
    }

    async fn subsystem_request(
        &mut self,
        channel: ChannelId,
        name: &str,
        session: &mut ServerSession,
    ) -> Result<(), Self::Error> {
        if name != "sftp" {
            let _ = session.channel_failure(channel);
            return Ok(());
        }
        let _ = session.channel_success(channel);
        let channel = self
            .open_channels
            .remove(&channel)
            .expect("sftp channel was opened");
        // `run` is an async wrapper that spawns the protocol loop; the
        // wrapper itself must be awaited for the spawn to happen.
        russh_sftp::server::run(
            channel.into_stream(),
            SftpTestHandler::new(
                self.cfg.sftp_root.clone(),
                self.cfg.setstat_attrs.clone(),
                self.cfg.first_read_offset.clone(),
                self.cfg.first_write_offset.clone(),
            ),
        )
        .await;
        Ok(())
    }

    async fn tcpip_forward(
        &mut self,
        address: &str,
        port: &mut u32,
        session: &mut ServerSession,
    ) -> Result<bool, Self::Error> {
        // Stand-in for an inbound connection: once the client requests a
        // remote listen, open one forwarded channel back and push the probe
        // payload through it. The echo arrives in `data()` below.
        let requested = *port;
        let assigned = if requested == 0 { 22022 } else { requested };
        if requested == 0 {
            // Let the client register the mapping for the server-chosen port.
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        // The async handle variant registers the channel for confirmation;
        // push the probe through it and capture the echo.
        let server_handle = session.handle();
        let probe = self.cfg.remote_probe.clone();
        let connected_address = address.to_string();
        tokio::spawn(async move {
            use tokio::io::{AsyncReadExt, AsyncWriteExt};
            match server_handle
                .channel_open_forwarded_tcpip(
                    connected_address,
                    assigned,
                    "127.0.0.1".to_string(),
                    12345,
                )
                .await
            {
                Ok(channel) => {
                    let mut stream = channel.into_stream();
                    if stream.write_all(REMOTE_PROBE).await.is_err() {
                        return;
                    }
                    let mut echoed = vec![0_u8; REMOTE_PROBE.len()];
                    if stream.read_exact(&mut echoed).await.is_ok() {
                        *probe.lock().await = Some(echoed);
                    }
                }
                Err(error) => println!("[server] forwarded-tcpip open failed: {error}"),
            }
        });
        *port = assigned;
        Ok(true)
    }

    async fn cancel_tcpip_forward(
        &mut self,
        _address: &str,
        _port: u32,
        _session: &mut ServerSession,
    ) -> Result<bool, Self::Error> {
        Ok(true)
    }

    #[allow(clippy::too_many_arguments)]
    async fn channel_open_direct_tcpip(
        &mut self,
        channel: russh::Channel<russh::server::Msg>,
        host_to_connect: &str,
        port_to_connect: u32,
        _originator_address: &str,
        _originator_port: u32,
        reply: ChannelOpenHandle,
        _session: &mut ServerSession,
    ) -> Result<(), Self::Error> {
        reply.accept().await;
        let target = format!("{host_to_connect}:{port_to_connect}");
        let mut stream = channel.into_stream();
        // The test server behaves like `sshd`: dial the requested target and
        // pump bytes both ways through the channel.
        tokio::spawn(async move {
            match tokio::net::TcpStream::connect(&target).await {
                Ok(mut socket) => {
                    let _ = tokio::io::copy_bidirectional(&mut socket, &mut stream).await;
                }
                Err(error) => println!("[server] direct-tcpip target {target} failed: {error}"),
            }
        });
        Ok(())
    }
}

struct TestServerActor {
    cfg: Arc<ServerConfig>,
}

impl russh::server::Server for TestServerActor {
    type Handler = ClientSessions;

    fn new_client(&mut self, _peer: Option<std::net::SocketAddr>) -> Self::Handler {
        ClientSessions::new(self.cfg.clone())
    }
}

/// SFTP subsystem backed by a real temp directory. Client-visible paths
/// are absolute and mapped under the root like a chroot.
struct SftpTestHandler {
    root: PathBuf,
    next_handle: u32,
    files: HashMap<String, std::fs::File>,
    directories: HashMap<String, Vec<File>>,
    setstat_attrs: Arc<tokio::sync::Mutex<Option<FileAttributes>>>,
    first_read_offset: Arc<tokio::sync::Mutex<Option<u64>>>,
    first_write_offset: Arc<tokio::sync::Mutex<Option<u64>>>,
}

impl SftpTestHandler {
    fn new(
        root: PathBuf,
        setstat_attrs: Arc<tokio::sync::Mutex<Option<FileAttributes>>>,
        first_read_offset: Arc<tokio::sync::Mutex<Option<u64>>>,
        first_write_offset: Arc<tokio::sync::Mutex<Option<u64>>>,
    ) -> Self {
        Self {
            root,
            next_handle: 0,
            files: HashMap::new(),
            directories: HashMap::new(),
            setstat_attrs,
            first_read_offset,
            first_write_offset,
        }
    }

    fn local(&self, path: &str) -> PathBuf {
        self.root.join(path.trim_start_matches('/'))
    }

    fn next_handle(&mut self) -> String {
        self.next_handle += 1;
        format!("h{}", self.next_handle)
    }

    fn ok(&self, id: u32) -> Status {
        Status {
            id,
            status_code: StatusCode::Ok,
            error_message: "Ok".to_string(),
            language_tag: "en-US".to_string(),
        }
    }

    fn attrs(&self, path: &Path) -> Result<FileAttributes, StatusCode> {
        let metadata = std::fs::metadata(path).map_err(|error| match error.kind() {
            std::io::ErrorKind::NotFound => StatusCode::NoSuchFile,
            _ => StatusCode::Failure,
        })?;
        Ok(FileAttributes::from(&metadata))
    }
}

impl SftpHandler for SftpTestHandler {
    type Error = StatusReply;

    fn unimplemented(&self) -> Self::Error {
        StatusReply::new(StatusCode::OpUnsupported)
    }

    async fn open(
        &mut self,
        id: u32,
        filename: String,
        pflags: OpenFlags,
        _attrs: FileAttributes,
    ) -> Result<Handle, Self::Error> {
        let local = self.local(&filename);
        if pflags.intersects(OpenFlags::WRITE | OpenFlags::CREATE) {
            if let Some(parent) = local.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
        }
        let file = std::fs::OpenOptions::from(pflags)
            .open(&local)
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        let handle = self.next_handle();
        self.files.insert(handle.clone(), file);
        Ok(Handle { id, handle })
    }

    async fn read(
        &mut self,
        id: u32,
        handle: String,
        offset: u64,
        len: u32,
    ) -> Result<Data, Self::Error> {
        use std::io::{Read, Seek, SeekFrom};
        {
            let mut first = self.first_read_offset.lock().await;
            if first.is_none() {
                *first = Some(offset);
            }
        }
        let file = self
            .files
            .get_mut(&handle)
            .ok_or_else(|| StatusReply::new(StatusCode::Failure))?;
        file.seek(SeekFrom::Start(offset))
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        let mut buffer = vec![0_u8; len as usize];
        let count = file
            .read(&mut buffer)
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        if count == 0 {
            return Err(StatusReply::new(StatusCode::Eof));
        }
        buffer.truncate(count);
        Ok(Data { id, data: buffer })
    }

    async fn write(
        &mut self,
        id: u32,
        handle: String,
        offset: u64,
        data: Vec<u8>,
    ) -> Result<Status, Self::Error> {
        use std::io::{Seek, SeekFrom, Write};
        {
            let mut first = self.first_write_offset.lock().await;
            if first.is_none() {
                *first = Some(offset);
            }
        }
        let file = self
            .files
            .get_mut(&handle)
            .ok_or_else(|| StatusReply::new(StatusCode::Failure))?;
        file.seek(SeekFrom::Start(offset))
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        file.write_all(&data)
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        Ok(self.ok(id))
    }

    async fn close(&mut self, id: u32, handle: String) -> Result<Status, Self::Error> {
        self.files.remove(&handle);
        self.directories.remove(&handle);
        Ok(self.ok(id))
    }

    async fn opendir(&mut self, id: u32, path: String) -> Result<Handle, Self::Error> {
        let local = self.local(&path);
        let mut files = Vec::new();
        let entries =
            std::fs::read_dir(&local).map_err(|_| StatusReply::new(StatusCode::NoSuchFile))?;
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let attrs = FileAttributes::from(&entry.metadata().expect("entry metadata"));
            files.push(File::new(name, attrs));
        }
        files.sort_by(|a, b| a.filename.cmp(&b.filename));
        let handle = self.next_handle();
        self.directories.insert(handle.clone(), files);
        Ok(Handle { id, handle })
    }

    async fn readdir(&mut self, id: u32, handle: String) -> Result<Name, Self::Error> {
        let files = self
            .directories
            .get_mut(&handle)
            .ok_or_else(|| StatusReply::new(StatusCode::Failure))?;
        if files.is_empty() {
            return Err(StatusReply::new(StatusCode::Eof));
        }
        Ok(Name {
            id,
            files: std::mem::take(files),
        })
    }

    async fn lstat(&mut self, id: u32, path: String) -> Result<Attrs, Self::Error> {
        let attrs = self.attrs(&self.local(&path)).map_err(StatusReply::new)?;
        Ok(Attrs { id, attrs })
    }

    async fn stat(&mut self, id: u32, path: String) -> Result<Attrs, Self::Error> {
        let attrs = self.attrs(&self.local(&path)).map_err(StatusReply::new)?;
        Ok(Attrs { id, attrs })
    }

    async fn setstat(
        &mut self,
        id: u32,
        path: String,
        attrs: FileAttributes,
    ) -> Result<Status, Self::Error> {
        let local = self.local(&path);
        if !local.exists() {
            return Err(StatusReply::new(StatusCode::NoSuchFile));
        }
        #[cfg(unix)]
        if let Some(permissions) = attrs.permissions {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(
                &local,
                std::fs::Permissions::from_mode(permissions & 0o7777),
            )
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        }
        *self.setstat_attrs.lock().await = Some(attrs);
        Ok(self.ok(id))
    }

    async fn realpath(&mut self, id: u32, path: String) -> Result<Name, Self::Error> {
        Ok(Name {
            id,
            files: vec![File::dummy(path)],
        })
    }

    async fn mkdir(
        &mut self,
        id: u32,
        path: String,
        _attrs: FileAttributes,
    ) -> Result<Status, Self::Error> {
        std::fs::create_dir(self.local(&path))
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        Ok(self.ok(id))
    }

    async fn rmdir(&mut self, id: u32, path: String) -> Result<Status, Self::Error> {
        std::fs::remove_dir(self.local(&path))
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        Ok(self.ok(id))
    }

    async fn remove(&mut self, id: u32, filename: String) -> Result<Status, Self::Error> {
        std::fs::remove_file(self.local(&filename))
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        Ok(self.ok(id))
    }

    async fn rename(
        &mut self,
        id: u32,
        oldpath: String,
        newpath: String,
    ) -> Result<Status, Self::Error> {
        let old_local = self.local(&oldpath);
        let new_local = self.local(&newpath);
        // POSIX rename semantics: an existing target is replaced.
        let _ = std::fs::remove_file(&new_local);
        std::fs::rename(&old_local, &new_local)
            .map_err(|_| StatusReply::new(StatusCode::Failure))?;
        Ok(self.ok(id))
    }
}

/// Everything a test needs: mock Tauri runtime, known-hosts store, and a
/// running server with its SFTP root.
struct TestContext {
    handle: tauri::AppHandle<tauri::test::MockRuntime>,
    known_hosts: Arc<KnownHostsService>,
    port: u16,
    sftp_root: PathBuf,
    remote_targets: mobaxtauri_lib::ssh::RemoteForwardTargets,
    remote_probe: Arc<tokio::sync::Mutex<Option<Vec<u8>>>>,
    setstat_attrs: Arc<tokio::sync::Mutex<Option<FileAttributes>>>,
    first_read_offset: Arc<tokio::sync::Mutex<Option<u64>>>,
    first_write_offset: Arc<tokio::sync::Mutex<Option<u64>>>,
}

/// How the test server treats the client's public key.
enum AuthorizedKey {
    /// The plain fixture key.
    Plain,
    /// The encrypted fixture key, which decrypts to its own keypair.
    Encrypted,
    /// No key matches: public key auth always rejects.
    None,
}

/// How the known-hosts store is pre-seeded with the server's host key.
enum HostTrust {
    /// Fresh store: the host key is unknown.
    Unknown,
    /// Pre-trusted with the real fingerprint.
    Trusted,
    /// Pre-trusted with a bogus fingerprint (mismatch scenario).
    Mismatch,
}

impl TestContext {
    /// Starts the server and prepares the store per the given scenarios.
    async fn start(name: &str, trust: HostTrust, authorized: AuthorizedKey) -> Self {
        Self::start_with(name, trust, authorized, None).await
    }

    async fn start_with(
        name: &str,
        trust: HostTrust,
        authorized: AuthorizedKey,
        keyboard_interactive_code: Option<&str>,
    ) -> Self {
        Self::start_with_keyboard_interactive(name, trust, authorized, keyboard_interactive_code, 1)
            .await
    }

    async fn start_with_keyboard_interactive(
        name: &str,
        trust: HostTrust,
        authorized: AuthorizedKey,
        keyboard_interactive_code: Option<&str>,
        keyboard_interactive_rounds: usize,
    ) -> Self {
        let app = tauri::test::mock_app();
        let handle = app.handle().clone();
        let sftp_root = temp_dir(name);
        let authorized_fingerprint = match authorized {
            AuthorizedKey::Plain => fixture_fingerprint("plain_test_key"),
            AuthorizedKey::Encrypted => fixture_fingerprint("encrypted_test_key"),
            AuthorizedKey::None => "SHA256:bogus-no-key-authorized".to_string(),
        };
        let remote_probe = Arc::new(tokio::sync::Mutex::new(None));
        let setstat_attrs = Arc::new(tokio::sync::Mutex::new(None));
        let first_read_offset = Arc::new(tokio::sync::Mutex::new(None));
        let first_write_offset = Arc::new(tokio::sync::Mutex::new(None));
        let cfg = Arc::new(ServerConfig {
            password: PASSWORD.to_string(),
            authorized_fingerprint,
            sftp_root: sftp_root.clone(),
            remote_probe: remote_probe.clone(),
            setstat_attrs: setstat_attrs.clone(),
            first_read_offset: first_read_offset.clone(),
            first_write_offset: first_write_offset.clone(),
            keyboard_interactive_code: keyboard_interactive_code.map(str::to_string),
            keyboard_interactive_rounds: keyboard_interactive_rounds.max(1),
        });
        let host_fingerprint = fixture_fingerprint("plain_test_key");

        let config = Arc::new(russh::server::Config {
            auth_rejection_time: Duration::from_millis(10),
            keys: vec![load_fixture_key("plain_test_key")],
            ..Default::default()
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind loopback listener");
        let port = listener.local_addr().expect("local addr").port();
        let server = TestServerActor { cfg };
        tokio::spawn(async move {
            let mut server = server;
            let running = server.run_on_socket(config, &listener);
            running.await.expect("server accept loop");
        });

        let known_hosts = Arc::new(KnownHostsService::with_path(
            temp_dir(&format!("{name}-known-hosts")).join("store.json"),
        ));
        match trust {
            HostTrust::Unknown => {}
            HostTrust::Trusted | HostTrust::Mismatch => {
                let fingerprint = match trust {
                    HostTrust::Trusted => host_fingerprint.clone(),
                    HostTrust::Mismatch => "SHA256:bogus-mismatch".to_string(),
                    HostTrust::Unknown => unreachable!("matched above"),
                };
                known_hosts
                    .trust(
                        &handle,
                        "127.0.0.1",
                        port,
                        "ssh-ed25519".to_string(),
                        fingerprint,
                    )
                    .await
                    .expect("pre-trusting the host key must succeed");
            }
        }

        Self {
            handle,
            known_hosts,
            port,
            sftp_root,
            remote_targets: Arc::new(tokio::sync::Mutex::new(std::collections::HashMap::new())),
            remote_probe,
            setstat_attrs,
            first_read_offset,
            first_write_offset,
        }
    }

    fn trusted_known_hosts(&self) -> Arc<KnownHostsService> {
        self.known_hosts.clone()
    }

    /// Connects through the app's real connect flow (host key check,
    /// auth, shell channel, SFTP subsystem) and returns the SFTP session.
    async fn connect_with(
        &self,
        password: Option<&str>,
        private_key_path: Option<&str>,
        key_passphrase: Option<&str>,
        known_hosts: Arc<KnownHostsService>,
    ) -> Result<russh_sftp::client::SftpSession, Box<dyn std::error::Error>> {
        let (_handle, _channel_id, _channel, sftp) = SshSession::connect(
            self.handle.clone(),
            format!(
                "it-{}",
                std::time::SystemTime::now().elapsed().unwrap().as_nanos()
            ),
            "127.0.0.1".to_string(),
            self.port,
            USER.to_string(),
            password.map(str::to_string),
            private_key_path.map(|p| fixture_path(p).to_string_lossy().to_string()),
            key_passphrase.map(str::to_string),
            false,
            true,
            AuthPromptService::default(),
            None,
            None,
            known_hosts,
            self.remote_targets.clone(),
            None,
        )
        .await?;
        Ok(sftp)
    }

    /// Password-authenticated session with the trusted host key, ready
    /// for SFTP round-trip tests.
    async fn connected_sftp(&self) -> russh_sftp::client::SftpSession {
        tokio::time::timeout(
            TEST_TIMEOUT,
            self.connect_with(Some(PASSWORD), None, None, self.trusted_known_hosts()),
        )
        .await
        .expect("connect within timeout")
        .expect("trusted password session connects")
    }

    /// Keyboard-interactive (OTP) session. The prompt bridge is answered by
    /// a helper task while the real connect flow waits.
    async fn connect_keyboard_interactive(
        &self,
        session_id: &str,
        codes: &[&str],
    ) -> Result<russh_sftp::client::SftpSession, Box<dyn std::error::Error>> {
        let prompts = AuthPromptService::default();
        let responder: tokio::task::JoinHandle<Result<(), String>> = {
            let prompts = prompts.clone();
            let session_id = session_id.to_string();
            let codes: Vec<String> = codes.iter().map(|code| code.to_string()).collect();
            tokio::spawn(async move {
                let mut index = 0;
                loop {
                    if prompts.is_pending(&session_id).await {
                        let Some(code) = codes.get(index) else {
                            return Err(
                                "authentication prompt has no scripted response".to_string()
                            );
                        };
                        prompts.respond(&session_id, vec![code.clone()]).await?;
                        index += 1;
                    }
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            })
        };

        let result = tokio::time::timeout(
            TEST_TIMEOUT,
            SshSession::connect(
                self.handle.clone(),
                session_id.to_string(),
                "127.0.0.1".to_string(),
                self.port,
                USER.to_string(),
                None,
                None,
                None,
                false,
                true,
                prompts,
                None,
                None,
                self.trusted_known_hosts(),
                self.remote_targets.clone(),
                None,
            ),
        )
        .await
        .expect("connect within timeout");

        responder.abort();
        result.map(|(_handle, _channel_id, _channel, sftp)| sftp)
    }

    /// Password-authenticated session returning the SSH handle (needed by
    /// forwarding) alongside the SFTP session.
    #[allow(clippy::type_complexity)]
    async fn connected_session(
        &self,
    ) -> (
        Arc<russh::client::Handle<ClientHandler<tauri::test::MockRuntime>>>,
        russh_sftp::client::SftpSession,
    ) {
        let (handle, _channel_id, _channel, sftp) = tokio::time::timeout(
            TEST_TIMEOUT,
            SshSession::connect(
                self.handle.clone(),
                format!("it-fwd-{}", self.port),
                "127.0.0.1".to_string(),
                self.port,
                USER.to_string(),
                Some(PASSWORD.to_string()),
                None,
                None,
                false,
                true,
                AuthPromptService::default(),
                None,
                None,
                self.trusted_known_hosts(),
                self.remote_targets.clone(),
                None,
            ),
        )
        .await
        .expect("connect within timeout")
        .expect("trusted password session connects");
        (Arc::new(handle), sftp)
    }
}

/// Collects echoed shell bytes until the expected payload is complete.
async fn collect_until(rx: &mut mpsc::UnboundedReceiver<Vec<u8>>, expected: &[u8]) -> Vec<u8> {
    let mut collected: Vec<u8> = Vec::new();
    let deadline = tokio::time::Instant::now() + TEST_TIMEOUT;
    while collected.len() < expected.len() {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            panic!("timed out collecting shell echo");
        }
        let chunk = tokio::time::timeout(remaining, rx.recv())
            .await
            .expect("shell echo timed out")
            .expect("shell channel closed");
        collected.extend_from_slice(&chunk);
    }
    collected
}

#[tokio::test]
async fn password_auth_connects_and_shell_echoes_over_the_wire() {
    let ctx = TestContext::start("shell-echo", HostTrust::Trusted, AuthorizedKey::None).await;
    let (terminal_output, mut echo_rx) = mpsc::unbounded_channel();
    let shell_channel_id = Arc::new(OnceLock::new());
    let handler = ClientHandler {
        app_handle: ctx.handle.clone(),
        session_id: "it-shell".to_string(),
        host: "127.0.0.1".to_string(),
        port: ctx.port,
        shell_channel_id: shell_channel_id.clone(),
        known_hosts: ctx.trusted_known_hosts(),
        terminal_output,
        remote_forwards: Arc::new(tokio::sync::Mutex::new(std::collections::HashMap::new())),
        host_key: Arc::new(std::sync::Mutex::new(None)),
        auth_banner: Arc::new(std::sync::Mutex::new(None)),
    };
    let mut session = russh::client::connect(
        Arc::new(russh::client::Config::default()),
        ("127.0.0.1", ctx.port),
        handler,
    )
    .await
    .expect("client connects");
    let result = session
        .authenticate_password(USER, PASSWORD)
        .await
        .expect("auth round trip");
    assert!(
        matches!(result, russh::client::AuthResult::Success),
        "password must authenticate"
    );

    let channel = session.channel_open_session().await.expect("open channel");
    shell_channel_id
        .set(channel.id())
        .expect("fresh channel id");
    channel
        .request_pty(true, "xterm-256color", 80, 24, 0, 0, &[])
        .await
        .expect("pty request");
    channel.request_shell(true).await.expect("shell request");

    // A multi-byte character split across two SSH packets must survive
    // the client handler unchanged.
    channel.data(&b"ping"[..]).await.expect("send ping");
    channel.data(&[0xC3][..]).await.expect("send first half");
    channel.data(&[0xA9][..]).await.expect("send second half");

    let expected = format!("{SHELL_BANNER}ping\u{e9}").into_bytes();
    let collected = collect_until(&mut echo_rx, &expected).await;
    assert_eq!(collected, expected, "echo must be byte-exact");
}

#[tokio::test]
async fn download_resumes_from_the_partial_file() {
    let ctx = TestContext::start("resume-download", HostTrust::Trusted, AuthorizedKey::None).await;
    let payload: Vec<u8> = (0..200_000).map(|index| (index % 251) as u8).collect();
    std::fs::write(ctx.sftp_root.join("resume.bin"), &payload).expect("seed remote file");
    let sftp = ctx.connected_sftp().await;
    let metadata = sftp.metadata("/resume.bin").await.expect("remote metadata");
    let local_path = temp_dir("resume-download-out").join("out.bin");
    let local_string = local_path.to_string_lossy().into_owned();
    let partial_path = format!("{local_string}.mobaxtauri-part");
    std::fs::write(&partial_path, &payload[..70_000]).expect("seed partial file");
    mobaxtauri_lib::sftp_resume::write_local_sidecar(
        &partial_path,
        &mobaxtauri_lib::sftp_resume::remote_source("/resume.bin", metadata.len(), metadata.mtime),
    )
    .await
    .expect("write sidecar");

    let transfers = mobaxtauri_lib::transfers::TransferManager::default();
    mobaxtauri_lib::sftp_transfer::download_file(
        &ctx.handle,
        &sftp,
        &transfers,
        "it-resume-download".into(),
        "/resume.bin".into(),
        local_string,
        "download-resume".into(),
    )
    .await
    .expect("download resumes");

    assert_eq!(
        std::fs::read(&local_path).expect("downloaded file"),
        payload
    );
    assert_eq!(
        *ctx.first_read_offset.lock().await,
        Some(70_000),
        "download resumed from the partial offset"
    );
    assert!(
        !std::path::Path::new(&format!("{}.json", partial_path)).exists(),
        "resume sidecar is removed after success"
    );
    let _ = std::fs::remove_dir_all(local_path.parent().unwrap());
}

#[tokio::test]
async fn connection_report_captures_auth_and_timing() {
    let ctx = TestContext::start("diagnostics", HostTrust::Trusted, AuthorizedKey::None).await;
    let (_handle, _channel_id, _channel, _sftp, report) = SshSession::connect_with_report(
        ctx.handle.clone(),
        format!(
            "it-report-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("clock")
                .as_nanos()
        ),
        "127.0.0.1".to_string(),
        ctx.port,
        USER.to_string(),
        Some(PASSWORD.to_string()),
        None,
        None,
        false,
        true,
        AuthPromptService::default(),
        None,
        None,
        ctx.trusted_known_hosts(),
        ctx.remote_targets.clone(),
        None,
    )
    .await
    .expect("diagnostic session connects");

    assert_eq!(report.auth_used.as_deref(), Some("password"));
    assert!(report
        .auth_attempted
        .iter()
        .any(|method| method == "password"));
    assert!(report.host_key_fingerprint.is_some());
    assert!(report.host_key_type.is_some());
    assert!(report.timings.total_ms >= report.timings.auth_ms);
}

#[tokio::test]
async fn upload_resumes_from_the_remote_partial() {
    let ctx = TestContext::start("resume-upload", HostTrust::Trusted, AuthorizedKey::None).await;
    let payload: Vec<u8> = (0..200_000).map(|index| (index % 239) as u8).collect();
    let source_dir = temp_dir("resume-upload-src");
    let local_path = source_dir.join("resume-up.bin");
    std::fs::write(&local_path, &payload).expect("seed local file");
    let partial_name = "resume-up.bin.mobaxtauri-part";
    std::fs::write(ctx.sftp_root.join(partial_name), &payload[..60_000])
        .expect("seed remote partial");
    let sftp = ctx.connected_sftp().await;
    let local_metadata = std::fs::metadata(&local_path).expect("local metadata");
    mobaxtauri_lib::sftp_resume::write_remote_sidecar(
        &sftp,
        &format!("/{partial_name}"),
        &mobaxtauri_lib::sftp_resume::local_source(&local_path.to_string_lossy(), &local_metadata),
    )
    .await
    .expect("write remote sidecar");
    *ctx.first_write_offset.lock().await = None;

    let transfers = mobaxtauri_lib::transfers::TransferManager::default();
    mobaxtauri_lib::sftp_transfer::upload_file(
        &ctx.handle,
        &sftp,
        &transfers,
        "it-resume-upload".into(),
        local_path.to_string_lossy().into_owned(),
        "/resume-up.bin".into(),
        "upload-resume".into(),
        None,
    )
    .await
    .expect("upload resumes");

    assert_eq!(
        std::fs::read(ctx.sftp_root.join("resume-up.bin")).expect("uploaded file"),
        payload
    );
    assert_eq!(
        *ctx.first_write_offset.lock().await,
        Some(60_000),
        "upload resumed from the remote partial offset"
    );
    assert!(
        !ctx.sftp_root.join(format!("{partial_name}.json")).exists(),
        "remote resume sidecar is removed after success"
    );
    let _ = std::fs::remove_dir_all(&source_dir);
}

#[tokio::test]
async fn keyboard_interactive_accepts_a_valid_otp() {
    let ctx = TestContext::start_with(
        "keyboard-interactive",
        HostTrust::Trusted,
        AuthorizedKey::None,
        Some("123456"),
    )
    .await;

    let sftp = ctx
        .connect_keyboard_interactive("it-kbi", &["123456"])
        .await
        .expect("keyboard-interactive auth succeeds");

    sftp.read_dir("/").await.expect("sftp session is live");
}

#[tokio::test]
async fn keyboard_interactive_supports_multiple_challenge_rounds() {
    let ctx = TestContext::start_with_keyboard_interactive(
        "keyboard-interactive-rounds",
        HostTrust::Trusted,
        AuthorizedKey::None,
        Some("123456"),
        2,
    )
    .await;

    let sftp = ctx
        .connect_keyboard_interactive("it-kbi-rounds", &["123456", "123456"])
        .await
        .expect("two keyboard-interactive rounds succeed");

    sftp.read_dir("/").await.expect("sftp session is live");
}

#[tokio::test]
async fn keyboard_interactive_rejects_a_wrong_otp() {
    let ctx = TestContext::start_with(
        "keyboard-interactive-bad",
        HostTrust::Trusted,
        AuthorizedKey::None,
        Some("123456"),
    )
    .await;

    let error = match ctx
        .connect_keyboard_interactive("it-kbi-bad", &["000000"])
        .await
    {
        Ok(_) => panic!("wrong OTP must fail"),
        Err(error) => error,
    };
    let message = error.to_string();
    assert!(
        message.contains("Keyboard-interactive authentication was rejected"),
        "unexpected message: {message}"
    );
}

#[tokio::test]
async fn wrong_password_is_rejected_with_an_actionable_message() {
    let ctx = TestContext::start("bad-password", HostTrust::Trusted, AuthorizedKey::None).await;
    let error = match ctx
        .connect_with(
            Some("definitely-wrong"),
            None,
            None,
            ctx.trusted_known_hosts(),
        )
        .await
    {
        Err(error) => error,
        Ok(_) => panic!("wrong password must fail"),
    };
    let message = error.to_string();
    assert!(
        message.contains("Password authentication was rejected"),
        "unexpected message: {message}"
    );
}

#[tokio::test]
async fn plain_key_auth_connects_and_lists_the_sftp_root() {
    let ctx = TestContext::start("pubkey", HostTrust::Trusted, AuthorizedKey::Plain).await;
    std::fs::write(ctx.sftp_root.join("hello.txt"), b"hello").expect("seed file");

    let sftp = tokio::time::timeout(
        TEST_TIMEOUT,
        ctx.connect_with(
            None,
            Some("plain_test_key"),
            None,
            ctx.trusted_known_hosts(),
        ),
    )
    .await
    .expect("connect within timeout")
    .expect("plain key must authenticate");

    let entries = sftp.read_dir("/").await.expect("list root");
    let names: Vec<String> = entries.into_iter().map(|entry| entry.file_name()).collect();
    assert_eq!(names, vec!["hello.txt".to_string()]);
}

#[tokio::test]
async fn set_permissions_preserves_the_file_type_bits() {
    let ctx = TestContext::start("sftp-chmod", HostTrust::Trusted, AuthorizedKey::None).await;
    std::fs::write(ctx.sftp_root.join("perms.txt"), b"mode").expect("seed file");
    let sftp = ctx.connected_sftp().await;

    mobaxtauri_lib::sftp_permissions::set_permissions(&sftp, "/perms.txt", 0o640)
        .await
        .expect("chmod succeeds");

    let recorded = ctx
        .setstat_attrs
        .lock()
        .await
        .clone()
        .expect("server received a SETSTAT request");
    let mode = recorded.permissions.expect("SETSTAT carries permissions");
    assert_eq!(mode & 0o777, 0o640);
    #[cfg(unix)]
    assert_eq!(
        mode & 0o170000,
        0o100000,
        "the regular-file type bits survive the chmod"
    );

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let on_disk = std::fs::metadata(ctx.sftp_root.join("perms.txt"))
            .expect("read chmodded file")
            .permissions()
            .mode();
        assert_eq!(on_disk & 0o777, 0o640);
    }
}

#[tokio::test]
async fn remove_many_classifies_entries_and_continues_after_failures() {
    let ctx = TestContext::start("sftp-remove-many", HostTrust::Trusted, AuthorizedKey::None).await;
    std::fs::write(ctx.sftp_root.join("one.txt"), b"one").expect("seed one");
    std::fs::write(ctx.sftp_root.join("two.txt"), b"two").expect("seed two");
    std::fs::create_dir(ctx.sftp_root.join("empty")).expect("seed empty dir");
    let sftp = ctx.connected_sftp().await;

    let result = mobaxtauri_lib::sftp_remove::remove_many(
        &sftp,
        vec![
            "/one.txt".to_string(),
            "/missing.txt".to_string(),
            "/empty".to_string(),
            "/two.txt".to_string(),
        ],
    )
    .await;

    assert_eq!(result.removed, vec!["/one.txt", "/empty", "/two.txt"]);
    assert_eq!(result.failures.len(), 1);
    assert_eq!(result.failures[0].path, "/missing.txt");
    assert!(!ctx.sftp_root.join("one.txt").exists());
    assert!(!ctx.sftp_root.join("empty").exists());
    assert!(!ctx.sftp_root.join("two.txt").exists());
}

#[tokio::test]
async fn remote_search_finds_nested_names_with_metadata() {
    let ctx = TestContext::start("sftp-search", HostTrust::Trusted, AuthorizedKey::None).await;
    std::fs::write(ctx.sftp_root.join("alpha.txt"), b"alpha").expect("seed root file");
    std::fs::create_dir_all(ctx.sftp_root.join("ReportDir")).expect("seed matching folder");
    std::fs::write(ctx.sftp_root.join("ReportDir").join("child.txt"), b"child")
        .expect("seed folder child");
    std::fs::create_dir_all(ctx.sftp_root.join("nested").join("deeper"))
        .expect("seed nested folders");
    std::fs::write(
        ctx.sftp_root
            .join("nested")
            .join("deeper")
            .join("report-2.log"),
        b"report body",
    )
    .expect("seed nested match");
    std::fs::write(
        ctx.sftp_root
            .join("nested")
            .join("deeper")
            .join("other.bin"),
        b"other",
    )
    .expect("seed nested nonmatch");
    let sftp = ctx.connected_sftp().await;

    let outcome = mobaxtauri_lib::file_search::search_remote(
        &sftp,
        "/",
        "REPORT",
        mobaxtauri_lib::file_search::SearchLimits::default(),
        &mobaxtauri_lib::file_search::SearchCancel::default(),
    )
    .await
    .expect("remote search succeeds");

    assert!(!outcome.cancelled);
    assert!(!outcome.truncated);
    assert_eq!(outcome.scanned_directories, 4);
    let names: Vec<&str> = outcome
        .results
        .iter()
        .map(|result| result.name.as_str())
        .collect();
    assert_eq!(names, vec!["ReportDir", "report-2.log"]);
    let folder = &outcome.results[0];
    assert!(folder.is_dir);
    assert_eq!(folder.path, "/ReportDir");
    assert_eq!(folder.parent_path, "/");
    assert_eq!(folder.relative_path, "ReportDir");
    let file = &outcome.results[1];
    assert!(!file.is_dir);
    assert_eq!(file.path, "/nested/deeper/report-2.log");
    assert_eq!(file.parent_path, "/nested/deeper");
    assert_eq!(file.relative_path, "nested/deeper/report-2.log");
    assert_eq!(file.size, 11);
}

#[tokio::test]
async fn remove_many_recursively_removes_nested_folders() {
    let ctx = TestContext::start(
        "sftp-remove-recursive",
        HostTrust::Trusted,
        AuthorizedKey::None,
    )
    .await;
    std::fs::create_dir_all(ctx.sftp_root.join("tree").join("nested").join("empty"))
        .expect("seed nested tree");
    std::fs::write(
        ctx.sftp_root.join("tree").join("nested").join("file.txt"),
        b"nested",
    )
    .expect("seed nested file");
    std::fs::write(ctx.sftp_root.join("keep.txt"), b"keep").expect("seed kept file");
    let sftp = ctx.connected_sftp().await;

    let result = mobaxtauri_lib::sftp_remove::remove_many(
        &sftp,
        vec![
            "/tree".to_string(),
            "/missing.txt".to_string(),
            "/keep.txt".to_string(),
        ],
    )
    .await;

    assert_eq!(result.removed, vec!["/tree", "/keep.txt"]);
    assert_eq!(result.failures.len(), 1);
    assert_eq!(result.failures[0].path, "/missing.txt");
    assert!(!ctx.sftp_root.join("tree").exists());
    assert!(!ctx.sftp_root.join("keep.txt").exists());
}

#[tokio::test]
async fn checksum_remote_streams_files_and_rejects_folders() {
    use sha2::{Digest, Sha256};

    let ctx = TestContext::start("sftp-checksum", HostTrust::Trusted, AuthorizedKey::None).await;
    std::fs::write(ctx.sftp_root.join("abc.txt"), b"abc").expect("seed abc file");
    let big_data: Vec<u8> = (0..(70_000 + 321))
        .map(|index| (index % 251) as u8)
        .collect();
    std::fs::write(ctx.sftp_root.join("big.bin"), &big_data).expect("seed big file");
    std::fs::create_dir(ctx.sftp_root.join("folder")).expect("seed folder");
    let sftp = ctx.connected_sftp().await;

    let small = mobaxtauri_lib::file_checksum::checksum_remote(&sftp, "/abc.txt")
        .await
        .expect("small checksum succeeds");
    assert_eq!(small.algorithm, "SHA-256");
    assert_eq!(
        small.digest,
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    assert_eq!(small.size, 3);
    assert_eq!(small.path, "/abc.txt");

    let expected_big = Sha256::digest(&big_data)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    let big = mobaxtauri_lib::file_checksum::checksum_remote(&sftp, "/big.bin")
        .await
        .expect("multi-chunk checksum succeeds");
    assert_eq!(big.digest, expected_big);
    assert_eq!(big.size, big_data.len() as u64);

    assert!(
        mobaxtauri_lib::file_checksum::checksum_remote(&sftp, "/folder")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn remote_search_respects_caps_and_cancellation() {
    let ctx = TestContext::start("sftp-search-caps", HostTrust::Trusted, AuthorizedKey::None).await;
    std::fs::write(ctx.sftp_root.join("match-1.txt"), b"1").expect("seed match one");
    std::fs::write(ctx.sftp_root.join("match-2.txt"), b"2").expect("seed match two");
    std::fs::create_dir_all(ctx.sftp_root.join("nested")).expect("seed nested folder");
    std::fs::write(ctx.sftp_root.join("nested").join("match-3.txt"), b"3")
        .expect("seed nested match");
    let sftp = ctx.connected_sftp().await;

    let capped = mobaxtauri_lib::file_search::search_remote(
        &sftp,
        "/",
        "match",
        mobaxtauri_lib::file_search::SearchLimits {
            max_results: 1,
            max_directories: 100,
        },
        &mobaxtauri_lib::file_search::SearchCancel::default(),
    )
    .await
    .expect("capped search succeeds");
    assert!(capped.truncated);
    assert_eq!(capped.results.len(), 1);
    assert_eq!(capped.results[0].name, "match-1.txt");

    let cancelled = mobaxtauri_lib::file_search::SearchCancel::default();
    cancelled.cancel();
    let cancelled_outcome = mobaxtauri_lib::file_search::search_remote(
        &sftp,
        "/",
        "match",
        mobaxtauri_lib::file_search::SearchLimits::default(),
        &cancelled,
    )
    .await
    .expect("cancelled search returns partial outcome");
    assert!(cancelled_outcome.cancelled);
    assert!(cancelled_outcome.results.is_empty());
    assert_eq!(cancelled_outcome.scanned_directories, 0);
}

#[tokio::test]
async fn deploys_a_public_key_to_authorized_keys_idempotently() {
    let ctx = TestContext::start("ssh-key-deploy", HostTrust::Trusted, AuthorizedKey::None).await;
    let sftp = ctx.connected_sftp().await;
    let (_, public, _, _, _, _) =
        mobaxtauri_lib::ssh_keys::generate_key_pair("ed25519", "deployed", None)
            .expect("generate key");

    mobaxtauri_lib::ssh_keys::deploy_public_key(&sftp, "/", &public)
        .await
        .expect("first deploy");
    mobaxtauri_lib::ssh_keys::deploy_public_key(&sftp, "/", &public)
        .await
        .expect("second deploy");

    let content = std::fs::read_to_string(ctx.sftp_root.join(".ssh").join("authorized_keys"))
        .expect("authorized_keys is written");
    assert_eq!(
        content
            .lines()
            .filter(|line| line.trim() == public.trim())
            .count(),
        1,
        "duplicate keys must not be appended"
    );
}

#[tokio::test]
async fn unauthorized_key_is_rejected_with_an_actionable_message() {
    let ctx = TestContext::start("bad-pubkey", HostTrust::Trusted, AuthorizedKey::Encrypted).await;
    let error = match ctx
        .connect_with(
            None,
            Some("plain_test_key"),
            None,
            ctx.trusted_known_hosts(),
        )
        .await
    {
        Err(error) => error,
        Ok(_) => panic!("unauthorized key must fail"),
    };
    let message = error.to_string();
    assert!(
        message.contains("Public key authentication was rejected"),
        "unexpected message: {message}"
    );
}

#[tokio::test]
async fn encrypted_key_with_passphrase_authenticates() {
    // The encrypted fixture is the same ed25519 key as plain_test_key, so
    // the server accepts it once the passphrase unlocks the signature.
    let ctx = TestContext::start(
        "encrypted-key",
        HostTrust::Trusted,
        AuthorizedKey::Encrypted,
    )
    .await;
    let sftp = ctx
        .connect_with(
            None,
            Some("encrypted_test_key"),
            Some("mobaxtauri-test-passphrase"),
            ctx.trusted_known_hosts(),
        )
        .await
        .expect("encrypted key must authenticate");
    sftp.read_dir("/").await.expect("sftp session is live");
}

#[tokio::test]
async fn unknown_host_key_is_refused() {
    let ctx = TestContext::start("unknown-host", HostTrust::Unknown, AuthorizedKey::None).await;
    let result = ctx
        .connect_with(Some(PASSWORD), None, None, ctx.trusted_known_hosts())
        .await;
    assert!(result.is_err(), "unknown host key must be refused");
}

#[tokio::test]
async fn trusted_host_key_connects() {
    let ctx = TestContext::start("trusted-host", HostTrust::Trusted, AuthorizedKey::None).await;
    let sftp = ctx
        .connect_with(Some(PASSWORD), None, None, ctx.trusted_known_hosts())
        .await
        .expect("trusted host key must connect");
    sftp.read_dir("/").await.expect("sftp session is live");
}

#[tokio::test]
async fn mismatched_host_key_is_refused() {
    let ctx = TestContext::start("mismatched-host", HostTrust::Mismatch, AuthorizedKey::None).await;
    let result = ctx
        .connect_with(Some(PASSWORD), None, None, ctx.trusted_known_hosts())
        .await;
    assert!(result.is_err(), "mismatched host key must be refused");
}

/// An in-process SSH agent holding the fixture key, reachable through a
/// duplex channel — no OS agent service involved. Encrypted fixtures are
/// decrypted first, like a user would with their agent.
async fn spawn_agent_with_key(
    fixture: &str,
    passphrase: Option<&str>,
) -> AgentClient<tokio::io::DuplexStream> {
    let key = load_fixture_key(fixture);
    let key = match passphrase {
        Some(passphrase) => key.decrypt(passphrase).expect("fixture key must decrypt"),
        None => key,
    };
    let (client_side, agent_side) = tokio::io::duplex(64 * 1024);
    tokio::spawn(russh::keys::agent::server::serve(
        futures::stream::iter(vec![Ok(agent_side)]),
        (),
    ));
    let mut agent = AgentClient::connect(client_side);
    agent
        .add_identity(&key, &[])
        .await
        .expect("fixture key must load into the in-process agent");
    agent
}

/// Opens an unauthenticated client session against the test server.
async fn connect_unauthenticated(
    ctx: &TestContext,
    session_id: &str,
) -> russh::client::Handle<ClientHandler<tauri::test::MockRuntime>> {
    let handler = ClientHandler {
        app_handle: ctx.handle.clone(),
        session_id: session_id.to_string(),
        host: "127.0.0.1".to_string(),
        port: ctx.port,
        shell_channel_id: Arc::new(OnceLock::new()),
        known_hosts: ctx.trusted_known_hosts(),
        terminal_output: mpsc::unbounded_channel().0,
        remote_forwards: Arc::new(tokio::sync::Mutex::new(std::collections::HashMap::new())),
        host_key: Arc::new(std::sync::Mutex::new(None)),
        auth_banner: Arc::new(std::sync::Mutex::new(None)),
    };
    russh::client::connect(
        Arc::new(russh::client::Config::default()),
        ("127.0.0.1", ctx.port),
        handler,
    )
    .await
    .expect("client connects")
}

#[tokio::test]
async fn agent_auth_authenticates_with_the_loaded_key() {
    let ctx = TestContext::start("agent-auth", HostTrust::Trusted, AuthorizedKey::Plain).await;
    let mut agent = spawn_agent_with_key("plain_test_key", None).await;
    let mut session = connect_unauthenticated(&ctx, "it-agent-auth").await;

    let authenticated = authenticate_with_agent(&mut session, USER, &mut agent).await;
    assert!(
        authenticated,
        "the agent's authorized key must authenticate"
    );
}

#[tokio::test]
async fn agent_auth_rejects_unauthorized_keys() {
    // The server only authorizes the plain fixture; the agent holds the
    // independent encrypted-fixture key, so every identity is rejected.
    let ctx = TestContext::start("agent-reject", HostTrust::Trusted, AuthorizedKey::Plain).await;
    let mut agent =
        spawn_agent_with_key("encrypted_test_key", Some("mobaxtauri-test-passphrase")).await;
    let mut session = connect_unauthenticated(&ctx, "it-agent-reject").await;

    let authenticated = authenticate_with_agent(&mut session, USER, &mut agent).await;
    assert!(!authenticated, "unauthorized agent keys must be rejected");
}

#[tokio::test]
async fn agent_list_keys_reports_loaded_identities() {
    let mut agent = spawn_agent_with_key("plain_test_key", None).await;
    let identities = agent
        .request_identities()
        .await
        .expect("list agent identities");
    assert_eq!(identities.len(), 1);
    let key = identities[0].public_key();
    assert_eq!(
        key.fingerprint(HashAlg::Sha256).to_string(),
        fixture_fingerprint("plain_test_key"),
        "the agent must report the loaded fixture key"
    );
}

#[tokio::test]
async fn single_file_round_trip_is_byte_exact_including_chunking() {
    let ctx = TestContext::start("file-roundtrip", HostTrust::Trusted, AuthorizedKey::None).await;
    let sftp = ctx.connected_sftp().await;
    let transfers = mobaxtauri_lib::transfers::TransferManager::default();

    // Large enough to span several 64 KiB upload chunks; pseudo-random so
    // a lost or duplicated chunk cannot pass byte comparison by accident.
    let payload: Vec<u8> = (0..256 * 1024_usize).map(|i| (i % 251) as u8).collect();
    let local = ctx
        .sftp_root
        .parent()
        .expect("temp parent")
        .join("file-roundtrip-src.bin");
    std::fs::write(&local, &payload).expect("write local source");

    mobaxtauri_lib::sftp_transfer::upload_file(
        &ctx.handle,
        &sftp,
        &transfers,
        "it-session".to_string(),
        local.to_string_lossy().to_string(),
        "/files/big.bin".to_string(),
        "it-upload".to_string(),
        None,
    )
    .await
    .expect("upload succeeds");

    let uploaded = std::fs::read(ctx.sftp_root.join("files").join("big.bin"))
        .expect("uploaded file exists on the server");
    assert_eq!(uploaded, payload, "upload must be byte-exact across chunks");

    let download_target = ctx
        .sftp_root
        .parent()
        .expect("temp parent")
        .join("file-roundtrip-dst.bin");
    mobaxtauri_lib::sftp_transfer::download_file(
        &ctx.handle,
        &sftp,
        &transfers,
        "it-session".to_string(),
        "/files/big.bin".to_string(),
        download_target.to_string_lossy().to_string(),
        "it-download".to_string(),
    )
    .await
    .expect("download succeeds");

    let downloaded = std::fs::read(&download_target).expect("downloaded file exists");
    assert_eq!(downloaded, payload, "round trip must be byte-exact");
}

#[tokio::test]
async fn folder_upload_creates_the_whole_tree_including_empty_dirs() {
    let ctx = TestContext::start("folder-upload", HostTrust::Trusted, AuthorizedKey::None).await;
    let sftp = ctx.connected_sftp().await;
    let transfers = mobaxtauri_lib::transfers::TransferManager::default();

    let source = temp_dir("folder-upload-src");
    std::fs::create_dir_all(source.join("nested").join("deeper")).expect("create nested dirs");
    std::fs::create_dir_all(source.join("empty")).expect("create empty dir");
    std::fs::write(source.join("top.txt"), b"top-level").expect("write top file");
    std::fs::write(source.join("nested").join("mid.txt"), b"mid-level").expect("write mid file");
    std::fs::write(
        source.join("nested").join("deeper").join("leaf.txt"),
        b"leaf payload",
    )
    .expect("write leaf file");

    mobaxtauri_lib::sftp_transfer::upload_folder(
        &ctx.handle,
        &sftp,
        &transfers,
        "it-session".to_string(),
        source.to_string_lossy().to_string(),
        "/upload".to_string(),
        "it-folder-upload".to_string(),
        None,
    )
    .await
    .expect("folder upload succeeds");

    let root = ctx.sftp_root.join("upload");
    assert_eq!(
        std::fs::read(root.join("top.txt")).expect("top file"),
        b"top-level"
    );
    assert_eq!(
        std::fs::read(root.join("nested").join("mid.txt")).expect("mid file"),
        b"mid-level"
    );
    assert_eq!(
        std::fs::read(root.join("nested").join("deeper").join("leaf.txt")).expect("leaf file"),
        b"leaf payload"
    );
    let empty = root.join("empty");
    assert!(empty.is_dir(), "empty directories must be created remotely");
}

#[tokio::test]
async fn folder_download_preserves_the_remote_tree() {
    let ctx = TestContext::start("folder-download", HostTrust::Trusted, AuthorizedKey::None).await;
    let sftp = ctx.connected_sftp().await;
    let transfers = mobaxtauri_lib::transfers::TransferManager::default();

    // Seed the remote side of the chroot: files, nesting, and an empty dir.
    let remote = ctx.sftp_root.join("seeded");
    std::fs::create_dir_all(remote.join("sub").join("empty-inside")).expect("seed nested dirs");
    std::fs::create_dir_all(remote.join("void")).expect("seed empty dir");
    std::fs::write(remote.join("a.txt"), b"alpha").expect("seed a.txt");
    std::fs::write(remote.join("sub").join("b.bin"), b"\x00\x01\x02\xfe\xff").expect("seed b.bin");

    let target = temp_dir("folder-download-dst").join("out");
    mobaxtauri_lib::sftp_transfer::download_folder(
        &ctx.handle,
        &sftp,
        &transfers,
        "it-session".to_string(),
        "/seeded".to_string(),
        target.to_string_lossy().to_string(),
        "it-folder-download".to_string(),
        None,
    )
    .await
    .expect("folder download succeeds");

    assert_eq!(
        std::fs::read(target.join("a.txt")).expect("a.txt"),
        b"alpha"
    );
    assert_eq!(
        std::fs::read(target.join("sub").join("b.bin")).expect("b.bin"),
        b"\x00\x01\x02\xfe\xff"
    );
    assert!(
        target.join("void").is_dir(),
        "empty remote dirs must appear locally"
    );
    assert!(
        target.join("sub").join("empty-inside").is_dir(),
        "nested dirs must be preserved"
    );
}

#[tokio::test]
async fn folder_upload_conflict_policy_renames_the_target() {
    let ctx = TestContext::start("folder-conflict", HostTrust::Trusted, AuthorizedKey::None).await;
    let sftp = ctx.connected_sftp().await;
    let transfers = mobaxtauri_lib::transfers::TransferManager::default();

    std::fs::create_dir_all(ctx.sftp_root.join("existing")).expect("seed existing remote folder");

    let source = temp_dir("folder-conflict-src");
    std::fs::write(source.join("data.txt"), b"new-contents").expect("write source file");

    mobaxtauri_lib::sftp_transfer::upload_folder(
        &ctx.handle,
        &sftp,
        &transfers,
        "it-session".to_string(),
        source.to_string_lossy().to_string(),
        "/existing".to_string(),
        "it-conflict-upload".to_string(),
        Some("rename".to_string()),
    )
    .await
    .expect("conflict resolution with rename succeeds");

    let renamed = ctx.sftp_root.join("existing (2)");
    assert!(
        renamed.is_dir(),
        "rename policy must upload under a suffixed target"
    );
    assert_eq!(
        std::fs::read(renamed.join("data.txt")).expect("suffixed file"),
        b"new-contents"
    );
    assert!(
        ctx.sftp_root.join("existing").is_dir(),
        "the original remote folder must stay untouched"
    );
}

#[tokio::test]
async fn sync_push_applies_create_update_and_delete() {
    use mobaxtauri_lib::sftp_sync::{apply_sync, plan_sync, SyncConflictPolicy, SyncDirection};

    let ctx = TestContext::start("sync-push", HostTrust::Trusted, AuthorizedKey::None).await;
    let sftp = ctx.connected_sftp().await;
    let transfers = mobaxtauri_lib::transfers::TransferManager::default();
    let source = temp_dir("sync-push-src");

    std::fs::create_dir_all(source.join("sub")).expect("create local dir");
    std::fs::write(source.join("new.txt"), b"new").expect("write new");
    std::fs::write(source.join("changed.txt"), b"changed").expect("write changed");
    std::fs::write(source.join("same.txt"), b"same").expect("write same");

    let remote_root = "/sync-push";
    std::fs::create_dir_all(ctx.sftp_root.join("sync-push").join("target-only-dir"))
        .expect("create remote target-only dir");
    std::fs::write(ctx.sftp_root.join("sync-push").join("changed.txt"), b"old")
        .expect("seed remote changed");
    std::fs::write(ctx.sftp_root.join("sync-push").join("same.txt"), b"same")
        .expect("seed remote same");
    std::fs::write(
        ctx.sftp_root.join("sync-push").join("target-only.txt"),
        b"target-only",
    )
    .expect("seed remote target-only file");
    std::fs::write(
        ctx.sftp_root
            .join("sync-push")
            .join("target-only-dir")
            .join("nested.txt"),
        b"nested",
    )
    .expect("seed remote target-only nested file");

    let plan = plan_sync(
        &source,
        remote_root,
        mobaxtauri_lib::sftp_utils::collect_remote_tree(&sftp, remote_root)
            .await
            .expect("remote tree"),
        SyncDirection::Push,
        SyncConflictPolicy::Overwrite,
        true,
    )
    .await
    .expect("sync plan succeeds");

    assert_eq!(plan.create_count, 1);
    assert_eq!(plan.update_count, 1);
    assert_eq!(plan.delete_count, 3);

    let result = apply_sync(&ctx.handle, &sftp, &transfers, "it-session", plan)
        .await
        .expect("sync apply succeeds");

    assert_eq!(result.applied_create, 1);
    assert_eq!(result.applied_update, 1);
    assert_eq!(result.applied_delete, 3);
    assert!(result.failures.is_empty());

    let target = ctx.sftp_root.join("sync-push");
    assert_eq!(
        std::fs::read(target.join("new.txt")).expect("uploaded new file"),
        b"new"
    );
    assert_eq!(
        std::fs::read(target.join("changed.txt")).expect("updated file"),
        b"changed"
    );
    assert_eq!(
        std::fs::read(target.join("same.txt")).expect("unchanged file"),
        b"same"
    );
    assert!(!target.join("target-only.txt").exists());
    assert!(!target.join("target-only-dir").exists());
    assert!(target.join("sub").is_dir());
    let _ = std::fs::remove_dir_all(source);
}

#[tokio::test]
async fn sync_pull_applies_create_update_and_delete() {
    use mobaxtauri_lib::sftp_sync::{apply_sync, plan_sync, SyncConflictPolicy, SyncDirection};

    let ctx = TestContext::start("sync-pull", HostTrust::Trusted, AuthorizedKey::None).await;
    let sftp = ctx.connected_sftp().await;
    let transfers = mobaxtauri_lib::transfers::TransferManager::default();
    let target = temp_dir("sync-pull-dst").join("out");

    std::fs::create_dir_all(target.join("target-only-dir")).expect("create local target-only dir");
    std::fs::write(target.join("changed.txt"), b"old").expect("seed local changed");
    std::fs::write(target.join("same.txt"), b"same").expect("seed local same");
    std::fs::write(target.join("target-only.txt"), b"target-only")
        .expect("seed local target-only file");
    std::fs::write(target.join("target-only-dir").join("nested.txt"), b"nested")
        .expect("seed local target-only nested file");

    let remote_root = "/sync-pull";
    let remote = ctx.sftp_root.join("sync-pull");
    std::fs::create_dir_all(remote.join("sub")).expect("create remote dir");
    std::fs::write(remote.join("new.txt"), b"new").expect("seed remote new");
    std::fs::write(remote.join("changed.txt"), b"changed").expect("seed remote changed");
    std::fs::write(remote.join("same.txt"), b"same").expect("seed remote same");

    let plan = plan_sync(
        &target,
        remote_root,
        mobaxtauri_lib::sftp_utils::collect_remote_tree(&sftp, remote_root)
            .await
            .expect("remote tree"),
        SyncDirection::Pull,
        SyncConflictPolicy::Overwrite,
        true,
    )
    .await
    .expect("sync plan succeeds");

    assert_eq!(plan.create_count, 1);
    assert_eq!(plan.update_count, 1);
    assert_eq!(plan.delete_count, 3);

    let result = apply_sync(&ctx.handle, &sftp, &transfers, "it-session", plan)
        .await
        .expect("sync apply succeeds");

    assert_eq!(result.applied_create, 1);
    assert_eq!(result.applied_update, 1);
    assert_eq!(result.applied_delete, 3);
    assert!(result.failures.is_empty());

    assert_eq!(
        std::fs::read(target.join("new.txt")).expect("downloaded new file"),
        b"new"
    );
    assert_eq!(
        std::fs::read(target.join("changed.txt")).expect("updated file"),
        b"changed"
    );
    assert_eq!(
        std::fs::read(target.join("same.txt")).expect("unchanged file"),
        b"same"
    );
    assert!(!target.join("target-only.txt").exists());
    assert!(!target.join("target-only-dir").exists());
    assert!(target.join("sub").is_dir());
    let _ = std::fs::remove_dir_all(target.parent().expect("target parent"));
}

#[tokio::test]
async fn sync_push_aborts_when_the_source_changes() {
    use mobaxtauri_lib::sftp_sync::{apply_sync, plan_sync, SyncConflictPolicy, SyncDirection};

    let ctx = TestContext::start("sync-abort", HostTrust::Trusted, AuthorizedKey::None).await;
    let sftp = ctx.connected_sftp().await;
    let transfers = mobaxtauri_lib::transfers::TransferManager::default();
    let source = temp_dir("sync-abort-src");
    std::fs::write(source.join("new.txt"), b"new").expect("write new");

    let remote_root = "/sync-abort";
    std::fs::create_dir_all(ctx.sftp_root.join("sync-abort")).expect("create remote root");
    std::fs::write(
        ctx.sftp_root.join("sync-abort").join("target.txt"),
        b"target",
    )
    .expect("seed remote target");

    let plan = plan_sync(
        &source,
        remote_root,
        mobaxtauri_lib::sftp_utils::collect_remote_tree(&sftp, remote_root)
            .await
            .expect("remote tree"),
        SyncDirection::Push,
        SyncConflictPolicy::Overwrite,
        false,
    )
    .await
    .expect("sync plan succeeds");

    std::fs::write(source.join("changed.txt"), b"changed").expect("change source after preview");

    let result = apply_sync(&ctx.handle, &sftp, &transfers, "it-session", plan).await;
    assert!(result.is_err());
    assert!(
        !ctx.sftp_root.join("sync-abort").join("new.txt").exists(),
        "a stale plan must not apply any changes"
    );
    assert_eq!(
        std::fs::read(ctx.sftp_root.join("sync-abort").join("target.txt")).expect("target stays"),
        b"target"
    );
    let _ = std::fs::remove_dir_all(source);
}

fn modified_seconds(metadata: &std::fs::Metadata) -> Option<u64> {
    metadata
        .modified()
        .ok()
        .and_then(|value| value.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
}

#[tokio::test]
async fn folder_upload_resumes_completed_and_partial_files() {
    use mobaxtauri_lib::sftp_folder_resume::{
        append_remote_journal, write_remote_snapshot, FolderDirection, FolderFile, FolderSnapshot,
    };

    let ctx = TestContext::start(
        "folder-resume-upload",
        HostTrust::Trusted,
        AuthorizedKey::None,
    )
    .await;
    let sftp = ctx.connected_sftp().await;
    let transfers = mobaxtauri_lib::transfers::TransferManager::default();

    let source = temp_dir("folder-resume-upload-src");
    std::fs::write(source.join("done.txt"), b"already copied").expect("write done file");
    let payload: Vec<u8> = (0..200_000).map(|index| (index % 241) as u8).collect();
    std::fs::write(source.join("partial.bin"), &payload).expect("write partial source");

    let target_root = "/resume-upload-folder";
    std::fs::create_dir_all(ctx.sftp_root.join("resume-upload-folder")).expect("create target");
    std::fs::write(
        ctx.sftp_root.join("resume-upload-folder").join("done.txt"),
        b"already copied",
    )
    .expect("seed completed remote file");
    std::fs::write(
        ctx.sftp_root
            .join("resume-upload-folder")
            .join("partial.bin.mobaxtauri-part"),
        &payload[..60_000],
    )
    .expect("seed remote partial");

    let files = ["done.txt", "partial.bin"]
        .into_iter()
        .map(|relative| {
            let metadata = std::fs::metadata(source.join(relative)).expect("source metadata");
            FolderFile {
                relative_path: relative.to_string(),
                size: metadata.len(),
                modified: modified_seconds(&metadata),
            }
        })
        .collect();
    let snapshot = FolderSnapshot::new(
        FolderDirection::Upload,
        source.to_string_lossy().to_string(),
        target_root.to_string(),
        files,
    )
    .expect("snapshot");
    write_remote_snapshot(&sftp, target_root, &snapshot)
        .await
        .expect("write snapshot");
    append_remote_journal(&sftp, target_root, "done.txt")
        .await
        .expect("write journal");
    let local_metadata = std::fs::metadata(source.join("partial.bin")).expect("partial metadata");
    mobaxtauri_lib::sftp_resume::write_remote_sidecar(
        &sftp,
        &format!("{target_root}/partial.bin.mobaxtauri-part"),
        &mobaxtauri_lib::sftp_resume::local_source(
            &source.join("partial.bin").to_string_lossy(),
            &local_metadata,
        ),
    )
    .await
    .expect("write sidecar");
    *ctx.first_write_offset.lock().await = None;

    mobaxtauri_lib::sftp_transfer::upload_folder(
        &ctx.handle,
        &sftp,
        &transfers,
        "it-session".to_string(),
        source.to_string_lossy().to_string(),
        target_root.to_string(),
        "it-folder-resume-upload".to_string(),
        Some("overwrite".to_string()),
    )
    .await
    .expect("folder upload resumes");

    assert_eq!(
        std::fs::read(
            ctx.sftp_root
                .join("resume-upload-folder")
                .join("partial.bin")
        )
        .expect("uploaded partial"),
        payload
    );
    assert_eq!(
        *ctx.first_write_offset.lock().await,
        Some(60_000),
        "only the partial file should be written, starting at its offset"
    );
    assert!(
        !ctx.sftp_root
            .join("resume-upload-folder")
            .join(mobaxtauri_lib::sftp_folder_resume::FOLDER_MANIFEST_FILE)
            .exists(),
        "resume snapshot is removed after success"
    );
}

#[tokio::test]
async fn folder_download_resumes_completed_and_partial_files() {
    use mobaxtauri_lib::sftp_folder_resume::{
        append_local_journal, write_local_snapshot, FolderDirection, FolderFile, FolderSnapshot,
    };

    let ctx = TestContext::start(
        "folder-resume-download",
        HostTrust::Trusted,
        AuthorizedKey::None,
    )
    .await;
    let sftp = ctx.connected_sftp().await;
    let transfers = mobaxtauri_lib::transfers::TransferManager::default();

    let remote = ctx.sftp_root.join("resume-download-folder");
    std::fs::create_dir_all(&remote).expect("create remote folder");
    std::fs::write(remote.join("done.txt"), b"already copied").expect("seed done");
    let payload: Vec<u8> = (0..200_000).map(|index| (index % 229) as u8).collect();
    std::fs::write(remote.join("partial.bin"), &payload).expect("seed partial");

    let target = temp_dir("folder-resume-download-dst").join("out");
    std::fs::create_dir_all(&target).expect("create target");
    std::fs::write(target.join("done.txt"), b"already copied").expect("seed done target");
    std::fs::write(
        target.join("partial.bin.mobaxtauri-part"),
        &payload[..70_000],
    )
    .expect("seed local partial");

    let mut files = Vec::new();
    for relative in ["done.txt", "partial.bin"] {
        let metadata = sftp
            .metadata(format!("/resume-download-folder/{relative}"))
            .await
            .expect("remote metadata");
        files.push(FolderFile {
            relative_path: relative.to_string(),
            size: metadata.len(),
            modified: metadata.mtime.map(u64::from),
        });
    }
    let snapshot = FolderSnapshot::new(
        FolderDirection::Download,
        "/resume-download-folder".to_string(),
        target.to_string_lossy().to_string(),
        files,
    )
    .expect("snapshot");
    write_local_snapshot(&target, &snapshot)
        .await
        .expect("write snapshot");
    append_local_journal(&target, "done.txt")
        .await
        .expect("write journal");
    let partial_metadata = sftp
        .metadata("/resume-download-folder/partial.bin")
        .await
        .expect("partial metadata");
    mobaxtauri_lib::sftp_resume::write_local_sidecar(
        &format!("{}.mobaxtauri-part", target.join("partial.bin").display()),
        &mobaxtauri_lib::sftp_resume::remote_source(
            "/resume-download-folder/partial.bin",
            partial_metadata.len(),
            partial_metadata.mtime,
        ),
    )
    .await
    .expect("write sidecar");

    mobaxtauri_lib::sftp_transfer::download_folder(
        &ctx.handle,
        &sftp,
        &transfers,
        "it-session".to_string(),
        "/resume-download-folder".to_string(),
        target.to_string_lossy().to_string(),
        "it-folder-resume-download".to_string(),
        Some("overwrite".to_string()),
    )
    .await
    .expect("folder download resumes");

    assert_eq!(
        std::fs::read(target.join("partial.bin")).expect("downloaded partial"),
        payload
    );
    assert_eq!(
        *ctx.first_read_offset.lock().await,
        Some(70_000),
        "only the partial file should be read, starting at its offset"
    );
    assert!(
        !target
            .join(mobaxtauri_lib::sftp_folder_resume::FOLDER_MANIFEST_FILE)
            .exists(),
        "resume snapshot is removed after success"
    );
    let _ = std::fs::remove_dir_all(target.parent().expect("target parent"));
}

#[tokio::test]
async fn opted_in_sessions_log_the_shell_banner_as_plain_text() {
    use mobaxtauri_lib::session_log::SessionLogService;

    let ctx = TestContext::start("session-log", HostTrust::Trusted, AuthorizedKey::None).await;
    let log_dir = temp_dir("session-log-out");
    let service = SessionLogService::new(log_dir.clone());
    let writer = service.start("it-log").await.expect("start logging");

    let (handle, _channel_id, _channel, sftp) = SshSession::connect(
        ctx.handle.clone(),
        "it-log".to_string(),
        "127.0.0.1".to_string(),
        ctx.port,
        USER.to_string(),
        Some(PASSWORD.to_string()),
        None,
        None,
        false,
        true,
        AuthPromptService::default(),
        None,
        None,
        ctx.trusted_known_hosts(),
        ctx.remote_targets.clone(),
        Some(writer),
    )
    .await
    .expect("connects with session logging");
    sftp.read_dir("/").await.expect("sftp session is live");

    // Dropping the session closes the log through the output task.
    drop(handle);

    // Poll for the sealed file instead of guessing the task's latency.
    let deadline = tokio::time::Instant::now() + TEST_TIMEOUT;
    let content = loop {
        if tokio::time::Instant::now() > deadline {
            panic!("session log was not closed in time");
        }
        let logs = service.list().await.expect("list logs");
        if let Some(entry) = logs.first() {
            let bytes = std::fs::read(log_dir.join(&entry.file_name)).expect("read log");
            if let Ok(text) = String::from_utf8(bytes) {
                if text.contains("test-shell-ready") {
                    break text;
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    };
    assert!(
        content.contains("test-shell-ready"),
        "the shell banner must reach the plain-text log: {content:?}"
    );
    // No escape codes, CRLF pairs, or NUL bytes in the plain-text log.
    assert!(!content.contains('\x1b'), "no ANSI escapes: {content:?}");
    assert!(
        !content.contains("\r\n"),
        "normalized line endings: {content:?}"
    );
}

/// Loopback echo service: every accepted connection is echoed back.
async fn spawn_echo_server() -> (u16, tokio::task::JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind echo listener");
    let port = listener.local_addr().expect("echo local addr").port();
    let task = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _peer)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let mut buffer = [0_u8; 4096];
                loop {
                    match socket.read(&mut buffer).await {
                        Ok(0) | Err(_) => break,
                        Ok(count) => {
                            if socket.write_all(&buffer[..count]).await.is_err() {
                                break;
                            }
                        }
                    }
                }
            });
        }
    });
    (port, task)
}

async fn echo_round_trip(port: u16, payload: &[u8]) -> Vec<u8> {
    let mut client = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .expect("connect to the forward");
    client.write_all(payload).await.expect("write payload");
    let mut received = vec![0_u8; payload.len()];
    tokio::time::timeout(TEST_TIMEOUT, client.read_exact(&mut received))
        .await
        .expect("echo within timeout")
        .expect("echo read");
    received
}

#[tokio::test]
async fn local_forward_tunnels_tcp_through_the_session() {
    let ctx = TestContext::start("forward-local", HostTrust::Trusted, AuthorizedKey::None).await;
    let (handle, _sftp) = ctx.connected_session().await;
    let (echo_port, _echo) = spawn_echo_server().await;
    let forwards = mobaxtauri_lib::port_forward::ForwardManager::default();

    let forward = forwards
        .add_local(
            handle,
            "it-forward-local".to_string(),
            "127.0.0.1".to_string(),
            0,
            "127.0.0.1".to_string(),
            echo_port,
        )
        .await
        .expect("local forward starts");
    assert_eq!(
        forward.kind,
        mobaxtauri_lib::port_forward::ForwardKind::Local
    );
    assert!(forward.bind_port > 0, "an ephemeral port must be assigned");

    let received = echo_round_trip(forward.bind_port, b"ping-through-the-tunnel").await;
    assert_eq!(received, b"ping-through-the-tunnel");

    let listed = forwards.list().await;
    assert_eq!(listed.len(), 1, "the forward must be listed");

    assert!(forwards.remove(&forward.id).await, "forward removal");
    // Give the aborted accept loop a moment to drop the listener.
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(
        tokio::net::TcpStream::connect(("127.0.0.1", forward.bind_port))
            .await
            .is_err(),
        "the local port must be released after removal"
    );
}

#[tokio::test]
async fn dynamic_forward_proxies_socks5_connect_through_the_session() {
    let ctx = TestContext::start("forward-dynamic", HostTrust::Trusted, AuthorizedKey::None).await;
    let (handle, _sftp) = ctx.connected_session().await;
    let (echo_port, _echo) = spawn_echo_server().await;
    let forwards = mobaxtauri_lib::port_forward::ForwardManager::default();

    let forward = forwards
        .add_dynamic(
            handle,
            "it-forward-dynamic".to_string(),
            "127.0.0.1".to_string(),
            0,
        )
        .await
        .expect("dynamic forward starts");

    // Minimal SOCKS5 client: no-auth greeting, CONNECT to the echo service.
    let mut client = tokio::net::TcpStream::connect(("127.0.0.1", forward.bind_port))
        .await
        .expect("connect to the socks5 forward");
    client
        .write_all(&[0x05, 0x01, 0x00])
        .await
        .expect("socks5 greeting");
    let mut greeting_reply = [0_u8; 2];
    client
        .read_exact(&mut greeting_reply)
        .await
        .expect("socks5 greeting reply");
    assert_eq!(greeting_reply, [0x05, 0x00], "no-auth method accepted");

    let mut request = vec![0x05, 0x01, 0x00, 0x03, 9];
    request.extend_from_slice(b"127.0.0.1");
    request.extend_from_slice(&echo_port.to_be_bytes());
    client.write_all(&request).await.expect("socks5 connect");
    let mut reply = [0_u8; 10];
    client
        .read_exact(&mut reply)
        .await
        .expect("socks5 connect reply");
    assert_eq!(reply[0], 0x05, "socks5 version in reply");
    assert_eq!(reply[1], 0x00, "socks5 connect must succeed");

    client
        .write_all(b"socks-payload")
        .await
        .expect("write payload");
    let mut echoed = [0_u8; 13];
    tokio::time::timeout(TEST_TIMEOUT, client.read_exact(&mut echoed))
        .await
        .expect("echo within timeout")
        .expect("echo read");
    assert_eq!(&echoed, b"socks-payload");

    assert!(forwards.remove(&forward.id).await, "forward removal");
}

#[tokio::test]
async fn remote_forward_tunnels_server_connections_to_a_local_target() {
    let ctx = TestContext::start("forward-remote", HostTrust::Trusted, AuthorizedKey::None).await;
    let (handle, _sftp) = ctx.connected_session().await;
    let (echo_port, _echo) = spawn_echo_server().await;
    let forwards = mobaxtauri_lib::port_forward::ForwardManager::default();

    let forward = forwards
        .add_remote(
            ctx.remote_targets.clone(),
            handle,
            "it-forward-remote".to_string(),
            "127.0.0.1".to_string(),
            22022,
            "127.0.0.1".to_string(),
            echo_port,
        )
        .await
        .expect("remote forward starts");
    assert_eq!(
        forward.kind,
        mobaxtauri_lib::port_forward::ForwardKind::Remote
    );
    assert_eq!(forward.bind_port, 22022);

    // The harness opens a forwarded channel as soon as the forward is
    // accepted and pushes the probe payload through the tunnel.
    let echoed = tokio::time::timeout(TEST_TIMEOUT, async {
        loop {
            if let Some(bytes) = ctx.remote_probe.lock().await.clone() {
                break bytes;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("remote forward probe within timeout");
    assert_eq!(
        echoed, REMOTE_PROBE,
        "probe must reach the local echo target through the tunnel"
    );

    assert!(forwards.remove(&forward.id).await, "forward removal");
}

#[tokio::test]
async fn connects_through_a_bastion_session() {
    let bastion = TestContext::start("jump-bastion", HostTrust::Trusted, AuthorizedKey::None).await;
    let target = TestContext::start("jump-target", HostTrust::Trusted, AuthorizedKey::None).await;
    std::fs::write(target.sftp_root.join("behind-bastion.txt"), b"hello")
        .expect("seed target file");

    // Connect to the bastion, then open a transport channel to the target
    // through it ? the same path the app's ProxyJump flow takes.
    let (bastion_handle, _sftp) = bastion.connected_session().await;
    let channel = bastion_handle
        .channel_open_direct_tcpip("127.0.0.1", u32::from(target.port), "127.0.0.1", 0)
        .await
        .expect("bastion can reach the target");

    let (_handle, _channel_id, _channel, sftp) = SshSession::connect(
        target.handle.clone(),
        "it-jump".to_string(),
        "127.0.0.1".to_string(),
        target.port,
        USER.to_string(),
        Some(PASSWORD.to_string()),
        None,
        None,
        false,
        true,
        AuthPromptService::default(),
        None,
        Some(channel.into_stream()),
        target.trusted_known_hosts(),
        target.remote_targets.clone(),
        None,
    )
    .await
    .expect("connects through the bastion");

    let entries = sftp.read_dir("/").await.expect("sftp behind the bastion");
    let names: Vec<String> = entries.into_iter().map(|entry| entry.file_name()).collect();
    assert_eq!(names, vec!["behind-bastion.txt".to_string()]);
}
