# SSH keys

MobaXTauri includes a key manager for generating and organizing SSH key pairs, registering existing private keys, and deploying public keys to connected servers. Manage keys in **Settings → Keys**.

## Key list

The **SSH Keys** section lists registered keys with:

- **Name**, **Encrypted** badge for passphrase-protected keys
- **Managed** for keys generated in MobaXTauri, or **External** for registered files
- Key type and SHA-256 fingerprint
- Filesystem path and **Created** date

Managed private keys are stored under the app data `keys/` folder and referenced by `ssh_keys.json`. External keys stay where they are; the app stores only metadata and reads the key file when used.

## Generate a key

1. Select **Generate Key**.
2. Enter a **Key Name** (required), choose **Algorithm** (`Ed25519` default or `RSA`), add an optional **Comment**, and optionally a **Passphrase**.
3. Select **Generate**.

The passphrase is not stored by MobaXTauri; connecting with an encrypted key asks for it each time. Generated keys appear with the **Managed** badge and can be used directly as the **Private Key** in a connection profile.

## Register an existing key

1. Select **Register Key** and choose a private key file.
2. The key must parse as an OpenSSH private key and be at most 1 MB.
3. The key is listed as **External**; the original file is not copied or moved.

## Key actions

| Action | Behavior |
| :--- | :--- |
| **Copy public key** | Copies the OpenSSH public key line to the clipboard |
| **Deploy** | Appends the public key to `~/.ssh/authorized_keys` on the active connected SSH session |
| **Export** | Saves a copy of the private key file to a location you choose |
| **Remove** | Deletes metadata; for managed keys, also deletes the managed private key file |

### Deploy a public key

Deployment requires an active, connected SSH session. Open the SSH tab you want to authorize, return to **Settings → Keys**, and select **Deploy** on the key. The button is disabled when the active tab is local or disconnected.

Deployment creates `~/.ssh` if needed, preserves existing authorized keys, avoids adding a duplicate key line, and applies `0700` to `~/.ssh` and `0600` to `authorized_keys`.

## Passphrase-protected keys

When a connection uses an encrypted private key, MobaXTauri prompts in the terminal for the passphrase. The passphrase is kept only for that connection and is never saved. See [Authentication and host keys](authentication.md#private-key) for retry behavior.

## Security notes

- Exporting a private key writes it to the destination you choose; protect that file appropriately.
- Removing a managed key deletes its file from app data. Removing an external key only removes it from the manager list.
- Deploying a public key trusts the key for the remote account; only deploy keys you control.
