# Authentication and host keys

MobaXTauri supports password, private key, SSH agent, and keyboard-interactive/MFA authentication. Every SSH connection verifies the server's host key before authentication proceeds.

## Authentication methods

Choose an authentication method in the **New SSH Session** or **Edit SSH Session** dialog.

### Password

- Enter the password in the **Password (Optional)** field and keep **Save password in vault** on to store it in the encrypted vault.
- Turn saving off to use the password for this connection only; the password is kept in memory and is not persisted.
- When no password or saved credential is available, the terminal prompts inline: `Password for {user}@{host}:` with masked input.
- The vault unlocks with a per-install key from the OS keychain. If the keychain key is unavailable, MobaXTauri asks for a vault master password derived with Argon2id.

See [Security and privacy](security-privacy.md) for vault storage, auto-lock, and keychain details.

### Private key

- Select **Private Key**, enter or browse to an OpenSSH/PEM private key file, and connect.
- If the key is encrypted, the terminal prompts for the passphrase: `Private key passphrase:`. The passphrase is not stored by the app.
- A rejected passphrase can be retried up to three times; after that the app suggests reviewing the key file outside the application and shows the reconnect banner.
- An unreadable, malformed, or wrongly encrypted key fails explicitly instead of silently falling back to another method.

### SSH Agent

Select **SSH Agent** to authenticate with keys already loaded in your agent. The private keys never leave the agent.

- **Windows**: the OpenSSH agent named pipe (`\\.\pipe\openssh-ssh-agent`) or Pageant.
- **Linux/macOS**: the agent socket from `SSH_AUTH_SOCK`.

The agent's offered identities are tried in order; keys are managed with `ssh-add` or Pageant, not in MobaXTauri.

### Keyboard-interactive / MFA

**Allow keyboard-interactive (MFA) prompts** is enabled by default. When password and key authentication do not succeed (or the server requests it), the app opens an authentication dialog that shows the server's prompt name, instructions, and one field per requested value. Fields with hidden echo are masked.

- Submit answers with **Continue** or cancel with **Cancel**.
- The backend waits up to 120 seconds for a response before timing out.
- Serve OTP/2FA prompts this way; plain password methods are still attempted first.

### Authentication order

For each connection attempt, MobaXTauri tries authentication methods in this order:

1. SSH agent (when selected)
2. Private key (when a path is configured)
3. Password (typed or saved credential)
4. Keyboard-interactive (when enabled and still unauthenticated)

Failure messages name the methods that were attempted and keep the specific rejection reason (for example `Password authentication was rejected`) so the terminal can prompt again.

## ProxyJump (jump host)

Use another saved SSH profile as a jump host to reach a private host:

1. Open and connect the jump-host profile first.
2. Edit the target profile and choose the jump host in **Jump Host (ProxyJump)**.
3. Connect the target profile.

MobaXTauri opens a `direct-tcpip` channel through the jump session and runs a full SSH session to the target inside it. If the jump host is not connected, the connection fails with a message to connect it first. One jump host is supported per profile; multi-hop chains are not configured in the UI.

## Host-key verification

MobaXTauri uses trust-on-first-use (TOFU) host-key verification. When a server presents an unknown key — or a key different from the one stored for that host and port — the connection pauses and shows a dialog with the host, key type, and SHA-256 fingerprint.

| Situation | Dialog | Actions |
| :--- | :--- | :--- |
| No stored key for `host:port` | **Unknown host key** | **Reject** or **Trust and connect** |
| Stored key differs | **Host key mismatch** with a man-in-the-middle warning | **Reject** or **Replace key and connect** |

Verify the fingerprint against your server or provider before trusting it. Certificate host keys are refused.

- **Trust and connect** stores one key entry for `host:port` in `known_hosts.json` and retries the connection.
- **Replace key and connect** replaces the stored entry for that host and port after a key change.
- **Reject** aborts the handshake.
- A connection resumes only after a host key is accepted; the backend fails closed if the known-hosts store cannot be read.

### Trusted hosts manager

Manage trusted keys in **Settings → SSH → Trusted Hosts**:

- The list shows `host:port`, key type and fingerprint, and **First seen**.
- Remove a host to require verification again on the next connection.
- **Export** saves a JSON backup of all trusted hosts; **Import** merges entries after a confirmation warning.
- The store lives at `known_hosts.json` in the app data directory. Imported entries must contain a host, key type, and a fingerprint starting with `SHA256:`; duplicates and malformed rows are skipped. A corrupt store starts empty rather than trusting hosts silently.

## Connection failures and re-prompts

- When a saved credential is unavailable (vault locked and master password needed, or credential deleted), the terminal prompts for the password instead of failing permanently.
- When a saved password is rejected, the terminal re-prompts for a password.
- When keyboard-interactive is cancelled, timed out, or rejected, the connection closes and shows the reconnect banner.
- Auto-reconnect only runs when the session can connect without a prompt: agent, private key path, in-memory password, or a saved vault credential. See [Terminal and sessions](terminal.md#auto-reconnect).
