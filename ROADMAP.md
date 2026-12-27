# Codex Manager Pro roadmap

## P0 technical verification — complete for the current environment

- Inspect the repository, toolchain, Codex CLI, and installed desktop package.
- Build the existing Electron desktop application.
- Detect the installed OpenAI Codex MSIX package.
- Generate isolated Windows profile launchers.
- Launch two profiles with independent user-data directories and verify their
  runtime PIDs.
- Keep tests isolated from the user's real registry and secret store.

## P1 core system

- Add a first-class environment check page with installation source, version,
  executable, cache state, and actionable diagnostics.
- Harden process-tree stop and recovery behavior for all supported Codex
  installation types.
- Add explicit provider/auth state transitions and migration-safe profile
  schema versioning.
- Review packaging prerequisites and restore blocked Electron/esbuild install
  scripts in a controlled build environment.

## P2 advanced features

- Add scheduler and Agent DAG execution backed by an explicit state machine.
- Add Git Worktree lifecycle management with pre-merge checks.
- Add session search, export, and user-approved migration between profiles.
- Add usage, latency, token, and provider health metrics.

## P3 and P4 productization

- Complete internationalization and accessibility review.
- Add backup, restore, diagnostics export, and security regression suites.
- Produce reproducible Windows installers and document signing status.
- Revisit Tauri 2 migration after the Electron behavior is fully specified.
