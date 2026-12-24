# Testing

MobaXTauri has frontend unit/component tests, Rust unit tests, a Rust integration suite running an in-process SSH/SFTP server, manual platform smoke tests, and WebDriver-based stress tooling.

## Frontend tests

- Framework: Vitest with jsdom and Testing Library; files are colocated as `*.test.ts` / `*.test.tsx` under `src/`, covering stores, hooks, utilities, and components.
- `src/test/setup.ts` stubs Tauri internals (`__TAURI_INTERNALS__`, event plugin internals), polyfills `matchMedia`, and provides `scrollIntoView` for jsdom.
- `src/i18n/i18n.test.ts` enforces key-set parity between `en.ts` and `id.ts`, interpolation, fallback, and locale normalization.

Commands:

```bash
npm test -- --run     # run once
npm run test:ui       # Vitest UI
npm run build         # tsc + Vite production build
npm run lint          # ESLint with zero warnings allowed
npm run format:check  # Prettier check
```

## Rust tests

### Unit tests

Modules contain `#[cfg(test)]` suites for pure logic and service behavior:

- `sftp_utils` (paths, permission merging, formatting, tree walkers)
- `ssh` (startup command payload, key decoding, failure descriptions, UTF-8 splitting)
- `session_log` (ANSI stripping and retention), `persistence` (migrations and backup selection), `known_hosts`, `transfers` (queue, bandwidth math), `local_shell`, `command_history`, `session_manager`, `sftp_folder_resume`, `vault_key`, `session_types`, `sftp_conflict`, `local_fs`, `startup`, `sftp_sync`, `ssh_keys`, `auth_prompts`, `diagnostics_report`, `health`, `terminal_theme`, `lib`, `recording`, `sftp_resume`, `diagnostics`.

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

### Integration tests

`src-tauri/tests/ssh_integration.rs` runs the real client code against an in-process `russh` server whose SFTP subsystem is backed by a temporary directory:

- Fixture host and client keys live in `src-tauri/src/test_fixtures/`; they are synthetic test-only keys documented in that folder's `README.md`. Never add real keys.
- Tests use a mock Tauri runtime and 20-second per-test timeouts.
- Coverage includes password and keyboard-interactive flows, plain and encrypted key auth, wrong-password messages, agent auth and listing, unknown/trusted/mismatched host keys, connection reports and timings, byte-exact uploads/downloads, folder transfers and resume, conflict renaming, sync push/pull and abort-on-change, permissions, batch removal, key deployment, session logging, port forwards (local, dynamic, remote), and ProxyJump through a bastion.

## Manual and stress testing

- `docs/smoke-tests/` contains Windows, macOS, and Linux checklists used before a release; `docs/release-checklist.md` lists the full release gate.
- `src-tauri/examples/ssh_stress.rs` is a headless russh client used for connection stress drills against a disposable server.
- `scripts/tauri-stress-run.ps1` and `scripts/tauri-stress-driver.ps1` launch the built app through `tauri-driver`/WebDriver and poll the terminal buffers via diagnostic hooks (`__MOBAXTERM_STORE`, `__MOBAXTERM_TERMS`) for STALL or CRASH evidence. Credentials come from a local file and are never printed.
- `scripts/generate-odoo-api-log.ps1` / `.sh` generate large synthetic logs for terminal stress testing.
- `scripts/capture-docs-screenshots.ps1` uses the same WebDriver infrastructure to capture sanitized documentation screenshots.

## Quality gates

| Scope | Commands |
| :--- | :--- |
| Frontend | `npm run test -- --run`, `npm run build`, `npm run lint`, `npm run format:check` |
| Backend | `cargo test --manifest-path src-tauri/Cargo.toml`, `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`, `cargo fmt --manifest-path src-tauri/Cargo.toml --all --check` |
| Combined | `npm run project:check` (version check, `tsc --noEmit`, ESLint, Prettier check, Clippy) |
| Repository hygiene | `npm run check:version`, `node scripts/sync-skills.mjs --check` |
| Documentation | `npm run docs:check` (Zensical strict build) |

CI runs frontend checks, documentation checks, and Rust tests/Clippy/format on pull requests and pushes to `main`. See [Build and release](build-release.md).

## Adding tests

- Put frontend tests beside the module as `*.test.ts(x)` and use Testing Library queries by role or label.
- Put Rust unit tests in the owning module's `#[cfg(test)] mod tests`, testing pure helpers and invariants with in-memory or temp-dir fixtures.
- Add protocol-level flows to `ssh_integration.rs` with explicit timeouts; do not depend on an external network or real SSH server.
- Keep all fixture credentials synthetic and under `src-tauri/src/test_fixtures/`.
- Never include real hostnames, IP addresses, credentials, private keys, or session logs in tests or fixtures.
