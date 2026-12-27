# Codex Manager Pro progress

## 2026-12-27 — P0 environment and launch validation

### Environment

- Workspace switched from the static-site `main` line to local branch
  `codex-manager-pro/p0`, based on `origin/jqy/win`.
- Windows build reported by `Get-ComputerInfo` is Windows 10 Home China,
  build 26200, x64.
- Node `26.1.0`, npm `12.1.0`, pnpm `11.24.0`, Python `3.13.7`, Git
  `2.55.0`, and .NET `10.0.401` are available.
- Codex CLI `0.174.0` is installed globally through `@openai/codex`.
- Rust `1.101.0`, Cargo `1.101.0`, rustup `1.29.3`, and Tauri CLI `2.13.1`
  are installed. Go and Yarn are not installed.
- Codex Desktop is installed as the `OpenAI.Codex` MSIX package
  `26.1218.6710.0`.

### Changes

- Removed broad Windows installation-root recursion from normal detection.
- Kept explicitly supplied invalid paths as missing results instead of scanning
  protected trees.
- Made the home override isolate Windows roaming app data for tests.
- Made session global-state merging retain IDs from copied rollouts when no
  SQLite thread database is present.
- Prefer direct MSIX execution and use the local AppX copy only as a fallback.
- Added isolated Windows AppX and two-profile P0 verification scripts.
- Added project architecture, roadmap, acceptance, and development notes.

### Validation

- `npm ci` completed. npm reported 35 audit findings and blocked install
  scripts for Electron, Electron-winstaller, and esbuild.
- `npm run typecheck` passed.
- `npm run build` passed.
- Windows launcher, inheritance, profile-create, session-sync, AppX launch,
  and two-profile P0 isolation checks passed.

### Known limits

- `npm run verify:e2e` is a macOS-specific test that expects a `.app` bundle
  and `Contents` directory. It is not a valid Windows P0 acceptance test.
- Real ChatGPT account OAuth and provider network acceptance remain pending
  because no user credentials or provider API key were supplied.
- The current product implementation remains Electron-based.

## 2026-12-27 — P1–P4 service foundation

### Toolchain

- Rust `1.101.0` and Cargo `1.101.0` installed through rustup.
- Tauri CLI `2.13.1` installed through the official npm distribution after the
  source build ran out of disk space.
- The generated AppX cache was recreated after the toolchain build completed.

### Implemented

- Persisted Agent DAG runs with task states, dependencies, pause/cancel, output,
  and Codex CLI execution.
- Git Worktree listing, creation, diff, commit, and safe removal.
- Unified session indexing and JSONL/Markdown export.
- Profile launch/session metrics snapshot.
- Skills and MCP discovery from Codex homes and config files.
- Config read/write with a manual backup before every write.
- New Advanced UI page exposing Agents, Worktrees, Sessions, Metrics, and
  Skills/MCP.
- Tauri 2 migration shell with app/environment/profile commands and Windows
  NSIS/MSI bundle configuration.
- Agent approval workflow with `WAITING_APPROVAL`, approve, and reject states.
- App Server telemetry ingestion with secret redaction, token totals, and
  P50/P95 latency aggregation.
- `npm run verify:platform-services` covering the new backend services.

### Validation

- TypeScript checks and production build pass after the P1–P4 foundation.
- P0 Windows checks and `verify:platform-services` pass.

### Remaining product work


### Tauri scope

The Tauri shell and unsigned Windows bundles are complete. Remaining migration
work is porting every Electron profile IPC handler into Rust commands. Electron
remains the compatibility runtime until that parity work is complete.

### Final Tauri artifacts

- NSIS SHA-256 `224b918fbf574faa8b7d3deaa535690d8919f7a7a2dffd057c7c3525b71c3e7b`.
- MSI SHA-256 `8aa4da57bd05597a4ff72608e65f5e2bd286aff6490bc7a39547f028b1341257`.

## 2026-12-27 — Delivery route reset

Electron + React + TypeScript is now the formal delivery runtime. Tauri/Rust
code remains in the repository as an experimental fallback and will not receive
feature expansion until the Electron dual-open workflow passes real acceptance.
