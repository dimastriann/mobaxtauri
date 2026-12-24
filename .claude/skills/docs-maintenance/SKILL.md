---
name: docs-maintenance
description: Workflow for updating the MobaXTauri Zensical documentation site (docs/, zensical.toml, user and technical guides, maintainer checklists, screenshots). Use when adding, editing, or reviewing documentation, when user-visible behavior or settings change, or when Tauri commands, events, persistence, CI, or release workflows change.
---

# MobaXTauri documentation maintenance

The documentation site is built with **Zensical 0.1.7** from `docs/` using
`zensical.toml` at the repository root. It is published to GitHub Pages at
`https://dimastriann.github.io/mobaxtauri/` by `.github/workflows/docs.yml`.
Strict link and anchor validation is enabled, and both the docs job in
`.github/workflows/ci.yml` and the Pages workflow fail on any warning.

## Layout

- `docs/index.md` — landing page: early-beta notice, feature table, guide links.
- `docs/user-guide/` — task-oriented functional guide (connections, auth,
  terminals, local profiles, SFTP, sync, keys, workspaces, palette, command
  history, tunnels, import/export, settings reference, security, troubleshooting).
- `docs/technical/` — architecture, repository layout, frontend, backend, IPC
  reference, events, SSH lifecycle, SFTP/transfers, persistence/vault,
  diagnostics/startup, testing, build/release, security model.
- `docs/maintainers/` — maintainer landing page for existing checklists.
- Existing internal docs remain in place and are part of the published site:
  `docs/release-checklist.md` and `docs/smoke-tests/**`.
- `docs/assets/brand/` — logo/favicon copy (source of truth is `assets/brand/`).
- `docs/assets/screenshots/` — screenshots used by the guide.
- `docs/assets/stylesheets/extra.css` — small Aurora-aligned theme overrides.

Navigation is explicit in `zensical.toml` (`[project].nav`). A new page is not
published or linked unless it is added there and linked from the relevant index.

## Commands

```bash
uv sync                     # install Zensical from pyproject.toml/uv.lock
npm run docs:dev            # preview at http://localhost:8000 with live reload
npm run docs:check          # zensical build --strict --clean (required gate)
node scripts/sync-skills.mjs --check
```

If `package.json` scripts or this skill change, run `npm run sync:skills` before
committing; CI fails when `.claude/skills` drifts from `.agents/skills`.

## Keeping docs accurate

Document behavior from the code, not from assumptions. Useful sources:
`src/i18n/en.ts` for exact labels/defaults, `README.md`/`ROADMAP.md` for
overview, `src-tauri/src/lib.rs` for commands/events, module-level tests for
invariants, and `.github/workflows/` for CI/release behavior.

Update docs in the same change set (or the next atomic commit) when touching:

| Change | Pages to update |
| :--- | :--- |
| User-visible workflow, button, label, default, shortcut | Relevant `user-guide/` page and `settings-reference.md` |
| Setting, preference, default, validation bound | `user-guide/settings-reference.md` and the feature page |
| New/removed Tauri command | `technical/ipc-reference.md` (+ `user-guide/` feature page) |
| New/changed event payload | `technical/events.md` and the consuming feature page |
| Session ID, workspace, tab, or auth flow | `user-guide/workspaces.md`, `authentication.md`, `technical/frontend.md`, `ssh-lifecycle.md` |
| Persistence schema, vault, file names, retention | `technical/persistence-vault.md`, `security-model.md`, `user-guide/security-privacy.md` |
| SFTP/resume/sync/conflict/permissions behavior | `technical/sftp-transfers.md`, `user-guide/files-sftp.md`, `directory-sync.md` |
| Startup/safe mode/logging/diagnostics | `technical/diagnostics-startup.md`, `user-guide/troubleshooting.md` |
| CI, release workflow, version files, scripts | `technical/build-release.md`, `technical/repository-layout.md`, `maintainers/index.md` |
| New feature or area | Add/update a user-guide page, technical section, landing feature table, and `zensical.toml` nav |

## Writing rules

- **User Guide** is task-oriented: exact labels in **bold**, steps, tables of
  options/defaults, warnings for destructive or privacy-sensitive behavior.
- **Technical Guide** is implementation-oriented: module names, invariants,
  wire shapes, limits, file paths, and file references where useful.
- Use relative `.md` links between docs pages. Verify heading anchors exist;
  the strict build fails on missing pages, images, or anchors.
- Repository-root files (`README.md`, `SECURITY.md`, `CONTRIBUTING.md`,
  `ROADMAP.md`, `LICENSE`) are outside `docs_dir`. Link to them with absolute
  `https://github.com/dimastriann/mobaxtauri/blob/main/...` URLs.
- Avoid unresolved bracket text in Markdown; Zensical treats bracketed text as
  a potential reference and warns in strict mode.
- Never include real credentials, private keys, hostnames, IPs, terminal logs,
  or personal filesystem paths in docs, examples, or screenshots. Use
  `*.example.com` demo hosts and synthetic values.
- Screenshots use demo data and may show an earlier app version; do not claim
  they are live captures unless they were taken from the current build.

## Screenshots

Use `scripts/capture-docs-screenshots.ps1` on Windows to capture current,
sanitized screenshots:

- It refuses to run while `mobaxtauri` or `tauri-driver` is running, backs up
  `%APPDATA%\com.dn201.mobaxtauri` and
  `%LOCALAPPDATA%\com.dn201.mobaxtauri\EBWebView` under `tmp/`, seeds a demo
  profile (example.com hosts, synthetic known hosts and command history), drives
  the real app with `tauri-driver` + `msedgedriver`, and restores the backups in
  a `finally` block.
- Capture requires a release build produced through the Tauri CLI (debug builds
  load `http://localhost:1420`). Use `npx tauri build --no-bundle` or
  `npm run tauri build`; the script defaults to
  `src-tauri/target/release/mobaxtauri.exe`.
- The script looks for a matching driver at
  `tmp/msedgedriver-<webview2 version>/msedgedriver.exe` and then
  `tmp/msedgedriver/msedgedriver.exe`; pass `-NativeDriverPath` if needed.
- Output goes to `docs/assets/screenshots/` with stable names
  (`dashboard-current.png`, `workspace-library.png`, `command-palette.png`,
  `command-history.png`, `settings-ssh.png`, `settings-history.png`,
  `settings-appearance.png`). Review every new image for personal data before
  committing.
- Keep `assets/img/*` (README screenshots) untouched unless explicitly
  refreshing the README; copy or capture guide-specific files under
  `docs/assets/screenshots/` instead.
- Never stage `tmp/` or backup folders; they are gitignored but still private.

## Validation and commits

- Run `npm run docs:check` before committing doc changes.
- If docs touch `package.json`, Python config, or scripts, run the relevant
  repository gates; if this skill changes, run `npm run sync:skills` and
  `node scripts/sync-skills.mjs --check`.
- Slice docs work into atomic commits with a Conventional Commit subject, e.g.
  `docs: add the functional user guide`, `docs: add the technical guide`,
  `docs: add docs screenshot capture script`, `docs: add documentation maintenance skill`.
- Review `git diff --staged` for secrets, real infrastructure details, and
  unrelated assets before committing.
- Do not amend, squash, or rewrite commits unless explicitly requested.
