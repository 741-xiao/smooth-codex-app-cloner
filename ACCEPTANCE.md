# Codex Manager Pro acceptance

## P0 acceptance matrix

| Check | Result | Evidence |
| --- | --- | --- |
| Workspace and Git state inspected | Pass | `codex-manager-pro/p0`, clean before implementation |
| Node/TypeScript build | Pass | `npm run typecheck`, `npm run build` |
| Codex CLI detected | Pass | `codex --version` → `0.174.0` |
| Codex Desktop installation detected | Pass | `OpenAI.Codex` MSIX `26.1218.6710.0` |
| AppX cache copied and validated | Pass | `npm run verify:win-appx` |
| Windows launcher is profile-scoped | Pass | `npm run verify:win-launcher` |
| Profile data inheritance is isolated | Pass | `npm run verify:win-inheritance` |
| Windows profile creation smoke test | Pass | `npm run verify:win-profile-create` |
| Session history sync on Windows | Pass | `npm run verify:win-session-sync` |
| Two profiles run simultaneously | Pass | `npm run verify:win-p0`, distinct PIDs and user-data directories |

## P0 evidence boundary

The two-profile check uses temporary profile roots and a test Provider key. It
verifies process launch, PID separation, and runtime matching by
`--user-data-dir`. It does not claim that OAuth login, a real third-party
Provider, or API billing has been validated.

## Outstanding acceptance work

- Validate official ChatGPT account login through the official UI with a user
  who has authorized credentials.
- Validate a real Responses-compatible provider with a user-supplied key.
- Run a Windows installer build after the blocked package install scripts are
  approved in the build environment.
- Add a Windows-native test for stop-all and process-tree recovery.
