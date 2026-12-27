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

## Tauri 2 migration shell

`src-tauri` is now a buildable Tauri 2 application with the same Vite `dist`
output, Windows NSIS/MSI targets, and a small command bridge for app info,
environment, and empty profile state. Electron remains the compatibility
runtime while the remaining profile IPC commands are ported from TypeScript to
Rust. This keeps the migration incremental and preserves the validated
Electron path during the transition.

## Data isolation

Every profile receives its own Codex home, Electron user-data directory,
launcher, configuration backups, and provider metadata. Test overrides place
all application-owned data below the supplied temporary home, including the
Windows roaming application-data path.

## Architecture decision

Rust `1.101.0`, Cargo `1.101.0`, and Tauri CLI `2.8.4` are now installed. The
existing Electron implementation remains the production path while the Tauri
toolchain is used for a migration spike and future packaging work. P1–P4
service boundaries are framework-neutral and can be moved behind Tauri IPC
without changing their data contracts.
