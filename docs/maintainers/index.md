# Maintainers

This section collects the operational checklists used when preparing and verifying a MobaXTauri release. The checklists are also stored in the repository under `docs/` and are included in the published documentation so contributors can see the current process.

## Release process

- [Release checklist](../release-checklist.md) — pre-release checks, draft GitHub release verification, and post-publish steps.
- [Smoke-test checklists](../smoke-tests/README.md) — manual verification steps for:
  - [Windows](../smoke-tests/windows.md)
  - [macOS](../smoke-tests/macos.md)
  - [Linux](../smoke-tests/linux.md)

## Contributing

- [Contributing guide](https://github.com/dimastriann/mobaxtauri/blob/main/CONTRIBUTING.md)
- [Code of Conduct](https://github.com/dimastriann/mobaxtauri/blob/main/CODE_OF_CONDUCT.md)
- [Security policy](https://github.com/dimastriann/mobaxtauri/blob/main/SECURITY.md)
- [Roadmap](https://github.com/dimastriann/mobaxtauri/blob/main/ROADMAP.md)

## Documentation workflow

The documentation site is built with [Zensical](https://zensical.org/). To work on it locally you need Python 3.11+ and `uv`:

```bash
uv sync
npm run docs:dev      # preview with live reload at http://localhost:8000
npm run docs:check    # strict build used by CI
```

- Site configuration and navigation live in `zensical.toml`.
- Content lives in `docs/`; screenshots live in `docs/assets/screenshots/`.
- The docs CI job and the Pages deployment workflow run `zensical build --strict`, so broken internal links and anchors fail the build.
- The repository's `assets/img/` screenshots are referenced by the README; keep them untouched unless intentionally refreshing the README.
- The `.agents/skills/docs-maintenance` skill documents the update workflow for agents.
