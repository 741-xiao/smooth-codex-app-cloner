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
| Agent DAG service | Pass | `npm run verify:platform-services`, persisted run and task success |
| Git Worktree service | Pass | `npm run verify:platform-services`, create/diff/commit/remove |
| Unified session service | Pass | `npm run verify:platform-services`, index and Markdown export |
| Skills and MCP discovery | Pass | `npm run verify:platform-services` |
| Config editor backup | Pass | `npm run verify:platform-services` |
| Metrics snapshot | Pass | `npm run verify:platform-services` |
| Agent approval workflow | Pass | `npm run verify:platform-services`, WAITING_APPROVAL then approve |
| App Server telemetry redaction | Pass | `npm run verify:platform-services`, token/latency aggregation |
| Tauri 2 environment | Pass | `npm run verify:tauri`, Rust/MSVC/WebView2 detected |
| Unsigned NSIS/MSI build | Pass | `npm run tauri:build`, `npm run verify:tauri-bundles` |

## Electron workspace checks

The [workspace guide](WORKSPACE.zh-CN.md) documents the supported sources,
confirmation boundaries, recovery flow and commands.

| Check | Evidence |
| --- | --- |
| Tool previews, selective sync, stale edits, interruption and undo | `npm run verify:tools` |
| Public npm package install, version upgrade and rollback | `npm run verify:tools -- --network` |
| Task queue, process cancellation, Git worktrees and storage failures | `npm run verify:agents` with isolated test processes |
| Actual CLI discovery, strict config and execution protocol | `npm run verify:codex-workspace` with a loopback Responses endpoint |
| Electron renderer, preload and main-process integration | `npm run verify:workspace-ui` with test-only dialog responses |

These checks use independent temporary profiles. They do not require a paid
model call or a personal login. The npm check installs a public package with
lifecycle scripts disabled and does not run that package.

## P0 evidence boundary

The two-profile check uses temporary profile roots and a test Provider key. It
verifies process launch, PID separation, and runtime matching by
`--user-data-dir`. It does not claim that OAuth login, a real third-party
Provider, or API billing has been validated.

## Outstanding acceptance work

- Validate official ChatGPT account login through the official UI with a user
  who has authorized credentials.
- Validate a real Responses-compatible provider with a user-supplied key.
- Run the Electron Windows installer build after the blocked package install
  scripts are approved in the build environment.
- Add a Windows-native test for stop-all and process-tree recovery.
- Port the remaining Electron profile IPC handlers into Rust Tauri commands.
- Validate real token and cost telemetry from live Codex App Server events.
- Add code signing once a Windows signing certificate is available.
