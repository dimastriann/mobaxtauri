# macOS smoke test

Version: ______ OS: ______ Tester: ______ Date: ______

## Install and launch

- [ ] Open the DMG and drag MobaXTauri to Applications.
- [ ] First launch from Applications succeeds (Gatekeeper warning handled).
- [ ] First launch creates the app-data folder and opens the dashboard.
- [ ] Updating over the previous version keeps profiles and the vault.

## Connection and auth

- [ ] Password session connects and opens a shell.
- [ ] Saved-password session connects without re-typing.
- [ ] Private-key session connects; encrypted key prompts for the passphrase.
- [ ] SSH agent via `SSH_AUTH_SOCK` connects with **Use SSH Agent**.
- [ ] Unknown host key prompts; mismatch warns; trust is remembered.
- [ ] ProxyJump through a connected bastion works.
- [ ] Startup command runs on connect and again on reconnect.

## Terminal and sessions

- [ ] Multiple tabs from one saved profile with numbered titles.
- [ ] Double-click activates; Open New Connection adds another instance.
- [ ] Split view, tab reorder, and bulk close work.
- [ ] Resize and full-screen TUIs (`vim`, `htop`) render correctly.
- [ ] UTF-8/CJK/emoji output and search work.
- [ ] Recording export, snippets, and command palette work.
- [ ] Run a plain snippet and a template with a repeated parameter in SSH and local terminals. Check the preview, target and single execution with history enabled and disabled.
- [ ] Cancel a template and switch sessions while previewing. Confirm no command is sent and the old preview cannot run.
- [ ] Closing with live sessions asks for confirmation.
- [ ] Terminal link hover/open, search counts, and right-click selection actions work.

## SFTP and tunnels

- [ ] Browse, filter, and breadcrumb navigation.
- [ ] File/folder upload, drag & drop, empty directories.
- [ ] File/folder download and conflict policies.
- [ ] Multi-select batch download/delete.
- [ ] Properties/chmod persists.
- [ ] Transfer queue progress/speed/ETA/cancel/toasts.
- [ ] Local, SOCKS5, remote forwards.
- [ ] Files search/reveal, checksums, remote rename/delete, and built-in editor work.

## Settings and data

- [ ] Trusted Hosts manager.
- [ ] SSH key generation/register/copy/deploy/export/delete.
- [ ] Workspace restore with duplicate instances.
- [ ] Backup/restore and imports.
- [ ] Themes/fonts/shortcuts/language persist.
- [ ] Restart leaves no ephemeral instances.
