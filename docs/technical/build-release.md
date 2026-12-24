# Build and release

MobaXTauri builds with Node.js, Rust, and the Tauri v2 CLI. Releases are produced by GitHub Actions from version tags and published as drafts for manual review.

## Local development

Prerequisites:

- Node.js 20 or newer (CI and the release workflow use Node.js 22)
- Rust stable via `rust-toolchain.toml`, pinned to **1.92.0**
- Tauri v2 platform prerequisites: WebView2 on Windows, Xcode command line tools on macOS, and GTK/WebKitGTK packages on Linux

Ubuntu/Debian system packages used by CI and the release workflow:

```bash
sudo apt-get update
sudo apt-get install -y libgtk-3-dev libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
```

Common commands:

```bash
npm install
npm run tauri dev          # run the desktop app in development
npm run tauri build        # build installers for the current platform
npm run build              # type-check and build the frontend only
npm test -- --run          # frontend tests
npm run project:check      # version, tsc, ESLint, Prettier, Clippy
npm run docs:dev           # Zensical preview server
npm run docs:check         # strict documentation build
```

Build artifacts are written under `src-tauri/target/release/bundle/`. Docs dependencies are managed with `uv` (`pyproject.toml` and `uv.lock`, Zensical 0.1.7).

## CI workflow

`.github/workflows/ci.yml` runs on pull requests and pushes to `main`:

| Job | Steps |
| :--- | :--- |
| `frontend` | `npm ci`, skill sync check (`sync-skills.mjs --check`), `npm run check:version`, `npm test -- --run`, `npm run build`, `npm run lint`, `npm run format:check` |
| `docs` | Python 3.13, `pip install zensical==0.1.7`, `zensical build --strict --clean` |
| `rust` | Rust 1.92.0 with rustfmt/clippy, Tauri system deps, `cargo test`, `cargo clippy --all-targets -- -D warnings`, `cargo fmt --all --check` |

## Release workflow

`.github/workflows/release.yml` triggers on tags matching `v*` and on manual dispatch:

1. **publish** runs on `macos-latest`, `ubuntu-22.04`, and `windows-latest` with `contents: write` and `fail-fast: false`:
   - Installs Node 22 and Rust 1.92.0; installs Linux dependencies on Ubuntu.
   - Runs `npm install`, `npm run check:version`, and `npm test -- --run`.
   - Runs `cargo test` on non-Windows platforms; Windows runs `cargo check --all-targets` because the Windows release runner has crashed with `STATUS_ACCESS_VIOLATION` launching the test binary.
   - Runs `tauri-apps/tauri-action@v0` with `tagName: v__VERSION__`, `releaseName: "MobaXTauri v__VERSION__"`, and `releaseDraft: true`, using bundle targets from `tauri.conf.json` (`msi`, `nsis`, `dmg`, `deb`, `appimage`).
   - Windows only: verifies `scripts/check-windows-imports.mjs src-tauri/target/release/mobaxtauri.exe vertdll.dll`, copies `mobaxtauri.exe` to `MobaXTauri_Portable.exe`, and uploads it to the draft release.
2. **checksums** downloads all release assets on Ubuntu, writes `SHA256SUMS.txt`, and uploads it to the release.

Expected assets: Windows MSI, NSIS setup, and portable exe; macOS aarch64 DMG; Linux DEB and AppImage; `SHA256SUMS.txt`.

## Version bump procedure

Version lives in six files; `scripts/check-version.mjs` verifies eight values:

1. `package.json` `version`
2. `package-lock.json` root `version` and `packages[""].version`
3. `src-tauri/tauri.conf.json` `version`
4. `src-tauri/Cargo.toml` package `version`
5. `src-tauri/Cargo.lock` `mobaxtauri` package version
6. UI labels: `src/components/SettingsModal.tsx` About version and the `src/components/Terminal.tsx` welcome banner

Release steps (from `AGENTS.md`):

1. Bump all six spots together and run `npm run check:version`.
2. Run the full validation gates: `npm run project:check`, `cargo test`, `npm test -- --run`, `npm run build`, `npm run docs:check`, and `node scripts/sync-skills.mjs --check`.
3. Commit as `chore(release): prepare version X.Y.Z`.
4. Tag `vX.Y.Z`, push `main` and the tag.
5. Wait for the draft release workflow; verify assets, launch at least one installer per platform, verify one asset against `SHA256SUMS.txt`, and compare names/metadata with `X.Y.Z`.
6. Review release notes and known limitations, then publish manually.

`docs/release-checklist.md` contains the full checklist used by maintainers.

## Windows toolchain pin and `vertdll.dll` guard

`rust-toolchain.toml` pins Rust `1.92.0`. Newer toolchains bundled an `api-ms-win-core-synch-l1-2-0` import archive that bound `WaitOnAddress` and `WakeByAddressAll` (Rust std thread parking) to `vertdll.dll`, whose export access-violates on some Windows 11 builds. Rust 1.92.0 binds the same symbols through the API-set DLL.

`scripts/check-windows-imports.mjs <binary> [forbidden.dll...]` parses the PE import table in pure Node and fails if a forbidden DLL is imported. The release workflow runs it against `vertdll.dll`. Keep the pin in sync across `rust-toolchain.toml`, `ci.yml`, and `release.yml` when upgrading, and re-verify the built binary first.

## Documentation deployment

`.github/workflows/docs.yml` builds and deploys the Zensical site to GitHub Pages:

- Triggers on pushes to `main` that touch `docs/**`, `zensical.toml`, `pyproject.toml`, `uv.lock`, or the workflow (plus manual dispatch).
- Uses `actions/configure-pages`, `actions/setup-python` (3.13), `pip install zensical==0.1.7`, `zensical build --clean --strict`, `upload-pages-artifact`, and `deploy-pages`.
- Requires GitHub Pages to be configured to publish with GitHub Actions; `site_url` is `https://dimastriann.github.io/mobaxtauri/`.

## Windows diagnostics workflow

`.github/workflows/windows-diagnostics.yml` is manual-only: it builds the frontend and a debug binary (`cargo build`) on `windows-latest` and uploads `src-tauri/target/debug/mobaxtauri.exe` as `MobaXTauri-console-debug`. Debug builds keep the console subsystem so panic output is visible. The binary is unsigned and unpackaged.

## Maintenance scripts

| Script | Purpose |
| :--- | :--- |
| `scripts/check-version.mjs` | Version consistency check |
| `scripts/check-windows-imports.mjs` | PE import guard for release binaries |
| `scripts/sync-skills.mjs` | Mirror `.agents/skills` → `.claude/skills`; `--check` fails on drift |
| `scripts/tauri-stress-run.ps1`, `tauri-stress-driver.ps1` | WebDriver stress harnesses |
| `scripts/generate-odoo-api-log.ps1`, `.sh` | Large synthetic log generator |
| `scripts/capture-docs-screenshots.ps1` | Sanitized documentation screenshot capture |
