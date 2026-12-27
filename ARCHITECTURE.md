# Codex Manager Pro architecture

## Current P0 baseline

The desktop application is an Electron main process with a React and Vite
renderer. Profile operations run in the main process and are exposed through a
preload IPC bridge.

- `src/main/paths.ts` resolves Codex installations and platform paths.
- `src/main/registry.ts` stores managed profile metadata.
- `src/main/profile-service.ts` creates profiles, writes configuration, starts
  Codex, and records launch metadata.
- `src/main/codex-config.ts` writes isolated `CODEX_HOME` data and syncs
  selected session history.
- `src/main/secrets.ts` stores API keys in the local encrypted store.
- `src/main/runtime.ts` identifies running profiles from their
  `--user-data-dir` argument.
- `src/main/launcher.ts` generates Windows `.cmd` launchers and macOS `.app`
  launchers.

## Windows launch path

1. Resolve the selected `ChatGPT.exe` or `Codex.exe`.
2. Preserve the per-profile `CODEX_HOME` and `user-data-dir`.
3. Prefer direct execution of a valid MSIX executable under `WindowsApps`.
4. If Windows rejects direct execution, try the local AppX cache as a
   compatibility fallback.
5. Match runtime status by the profile-specific `--user-data-dir`, never by a
   reused PID alone.

The direct MSIX path is important because moving the executable outside its
package can trigger a Windows side-by-side configuration error. The cache is
still retained for systems where direct execution is blocked.

## Data isolation

Every profile receives its own Codex home, Electron user-data directory,
launcher, configuration backups, and provider metadata. Test overrides place
all application-owned data below the supplied temporary home, including the
Windows roaming application-data path.

## Architecture deviation

The supplied product brief prefers Tauri 2 and Rust. This branch already has a
working Electron implementation and packaging configuration, while Rust and
Cargo are not installed on the current machine. P0 keeps Electron to validate
the Windows behavior first. A Tauri migration requires a separate design and
compatibility spike.
