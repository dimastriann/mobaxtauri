# Getting started

This page covers installing MobaXTauri, verifying a release download, and making your first connection.

## Install MobaXTauri

Published builds are available on the [GitHub Releases page](https://github.com/dimastriann/mobaxtauri/releases). The release workflow produces:

| Platform | Assets |
| :--- | :--- |
| Windows | MSI installer, NSIS setup, portable `.exe` |
| macOS | Apple silicon (aarch64) DMG |
| Linux | DEB package, AppImage |

Because MobaXTauri is early-beta software, read the release notes and known limitations before running a build.

!!! note "Windows portable executable"
    The Windows installers download the WebView2 bootstrapper when the runtime is missing. The portable `.exe` does not; install the Microsoft Edge WebView2 Runtime first if it is not already present.

### Verify the download

Every release publishes `SHA256SUMS.txt` next to the installers. Verify a download before running it.

=== "Windows (PowerShell)"

    ```powershell
    Get-FileHash .\MobaXTauri_0.21.0_x64_en-US.msi -Algorithm SHA256
    ```

    Compare the value with the matching line in `SHA256SUMS.txt`.

=== "macOS / Linux"

    ```bash
    sha256sum -c SHA256SUMS.txt
    ```

    macOS also provides `shasum -a 256 -c SHA256SUMS.txt`.

On Windows, downloaded executables carry the Mark-of-the-Web, and Smart App Control or Microsoft Defender can block unsigned downloads shortly after launch. See [Troubleshooting](troubleshooting.md#3-check-whether-the-os-is-blocking-the-downloaded-binary) if the app closes immediately.

## First launch

When MobaXTauri opens you land on the **Dashboard**, with the built-in **Local Terminal** available from the sessions list. The main areas are reached from the left navigation rail:

- **Dashboard** — quick connect, folders, recent connections, and saved counts
- **Terminals** — sidebar, session tabs, split panes, and the active terminal
- **Files** — dual-pane local/remote Files workspace
- **Settings** — appearance, terminal, startup, SSH, keys, shortcuts, commands, history, and about

For a full tour of the window, see [Interface tour](interface-tour.md).

## Make your first connection

### Quick Connect

1. Enter `user@host` or `user@host:port` in the **Quick Connect** field in the title bar, or in the Dashboard's quick-connect box.
2. Press ++enter++ (or select **Connect** on the Dashboard).
3. A new terminal tab opens and connects. If no credential is available, the terminal asks for the password inline with a masked prompt.
4. If the server presents an unknown host key, a verification dialog appears before authentication completes. Confirm the fingerprint against the server, then choose **Trust and connect**.

Quick Connect creates an ephemeral tab: it is not saved to your sessions and is not persisted across restarts. The port defaults to 22; the **Default Port** preference in Settings applies to saved session forms.

### Create a saved connection

1. Select **New Session** (the `+` button in the sidebar, tab bar, or dashboard, or press `Ctrl+Shift+N`).
2. Fill in the required fields: **Remote Host**, **Port**, and **Username**; optionally add a **Session Name**, **Folder**, **Tag**, and **Notes**.
3. Choose an authentication method: **Password**, **Private Key**, or **SSH Agent**. Password saving is on by default and stores the password in the local encrypted vault.
4. Select **Connect** to create and open the session, or edit an existing profile from its right-click menu.

See [Saved connections](connections.md) and [Authentication and host keys](authentication.md) for every option.

## Open another session

MobaXTauri can keep many sessions open at once. Open additional tabs from saved profiles, split the terminal area into 2 or 4 panes, or open local shells from the **Local** menu. See [Terminal and sessions](terminal.md) for tabs, split layouts, broadcast input, and pop-out windows.

## Find things quickly

- Press `Ctrl+K` to open the **Command palette** and search sessions, workspaces, snippets, settings, and actions.
- Press `Ctrl+,` to open **Settings**.
- Press `Ctrl+Shift+O` to open the **Workspace library**.
- Press `Ctrl+Shift+R` to open **Command history** after enabling capture.

## Next steps

- [Interface tour](interface-tour.md)
- [Saved connections](connections.md)
- [Files and SFTP](files-sftp.md)
- [Security and privacy](security-privacy.md)
