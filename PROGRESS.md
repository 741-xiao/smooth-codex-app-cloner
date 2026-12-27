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
- Rust, Cargo, Rustup, Tauri CLI, Go, and Yarn are not installed.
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
