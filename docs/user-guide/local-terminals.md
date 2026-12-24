# Local terminals

Local terminals run your machine's shell in a real PTY, using the same terminal renderer as SSH tabs. They are useful for local commands without leaving MobaXTauri.

## Open a local terminal

Use the **Local** menu in the title bar. It lists detected profiles and actions:

- **Automatic** — the detected default shell, marked **Default**
- **PowerShell 7 (pwsh)** on Windows when available
- **Windows PowerShell** on Windows
- **Command Prompt (cmd)** on Windows
- **Git Bash** on Windows when located
- **WSL · `<distro>`** for each installed WSL distribution
- **Custom shell…** — choose any executable and optional arguments
- **New SSH session…** — open the SSH session dialog instead

On Linux and macOS the detected profiles come from `$SHELL`, then available `bash`, `zsh`, and `sh` executables.

Each profile opens in its own local tab and becomes active. Tab names reflect the profile, such as **Local Terminal**, `WSL · Ubuntu`, `Local · pwsh`, or `Local · Git Bash`.

!!! note "Broadcast input excludes local tabs"
    Local tabs are not included when **Broadcast input to visible panes** is active.

## Local terminal profiles

### Built-in Local Terminal tab

The sidebar's fixed **Local Terminal** row opens the shell selected in **Settings → Terminal → Local terminal shell**. Choices are **Automatic (detect)** (default), PowerShell 7, Windows PowerShell, Command Prompt, Git Bash, and installed WSL distributions. The setting applies the next time a local shell starts.

### Custom shell

Choose **Custom shell…** to specify:

- **Executable path** — for example `C:\Program Files\Git\bin\bash.exe`
- **Arguments (optional)** — for example `--login -i`; quoted arguments are supported

The tab name uses the executable's base name without `.exe`.

### Shell exit behavior

When a local shell exits, the terminal prints `Shell exited with code {code}` and offers:

- `R` — start a new shell in the same tab
- `Q` — close the tab

## Session behavior

Local terminal tabs are ephemeral: they are not saved as session profiles, are not shown in the sidebar, and do not auto-reconnect. Closing a local tab closes the PTY process. Local tabs are excluded from SSH commands such as key deployment and port forwarding.
