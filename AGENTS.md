# Codex Manager Pro project notes

## Scope

This repository currently contains the Electron Windows/macOS desktop
application from the `origin/jqy/win` line. The public site files are retained
for release publishing. P0 work targets the desktop application under `src/`.

## Development rules

- Keep Codex and ChatGPT credentials in the existing local secret store. Never
  add API keys, cookies, OAuth tokens, or conversation contents to source,
  logs, fixtures, or commits.
- Use temporary roots and `CODEX_PROFILE_MANAGER_HOME_OVERRIDE` for automated
  profile tests. This keeps the registry and encrypted secret store out of the
  real user profile.
- Run `npm run typecheck` and `npm run build` before considering a change
  complete.
- Windows P0 checks are available through `npm run verify:win-p0`,
  `npm run verify:win-appx`, `npm run verify:win-launcher`,
  `npm run verify:win-inheritance`, `npm run verify:win-profile-create`, and
  `npm run verify:win-session-sync`.
- Do not change the user's existing Codex installation or delete user profile
  data as part of tests.

## Architecture decision

The current application uses Electron because the repository already contains
the working desktop implementation and its Windows packaging path. Tauri 2 and
Rust remain a future architecture investigation, not a P0 prerequisite.
