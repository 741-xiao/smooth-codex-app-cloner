# Electron → Tauri 2 migration matrix

Last audited on 2026-12-27. The Electron implementation remains the reference
runtime and fallback. Tauri currently builds and starts, but it does not yet
provide feature parity.

## Rust command inventory

| Rust command | Electron equivalent | Status | Dependencies | Test / acceptance |
| --- | --- | --- | --- | --- |
| `app_info` | `app:get-info` | Partial | Tauri runtime | Tauri bundle starts |
| `environment_get` | `environment:get` | Partial | Windows detection, Codex CLI | Current implementation reports only Tauri runtime |
| `profiles_list` | `profiles:list` | Partial | JSON registry, app-data path | Rust registry list implemented, profile creation acceptance pending |
| `profiles_runtime` | `profiles:runtime` | Partial | PowerShell process inspection | Runtime matching and Electron stop/restart acceptance pass |
| `announcement_get` | `app:get-announcement` | Stub | Cache/update service | Returns no announcement |

| `create_profile` | `profiles:create` | Partial | Registry, filesystem, DPAPI secret store | Rust creation and DPAPI write compile; real Tauri profile acceptance pending |
| `delete_profile` / `restore_profile` | `profiles:delete` / `profiles:restore` | Partial | Registry | Rust status transitions implemented |
| `permanently_delete_profile` | `profiles:delete-permanently` | Partial | Safe filesystem deletion | Rust deletion implemented, safety regression pending |
| `open_profile` | `profiles:open` | Partial | Windows process launch | Direct launch, stop and restart implemented in Electron; provider secret injection pending |

## Core Electron handlers

| Electron handler group | TypeScript implementation | Rust status | Required migration work |
| --- | --- | --- | --- |
| App info/language/announcements | `src/main/index.ts` | Partial | Port cache, locale state, click tracking |
| Updates | `src/main/index.ts` with `electron-updater` | Missing | Tauri updater plugin, signed feed, download/install events |
| Environment/diagnostics | `environment.ts`, `diagnostics.ts` | Missing | Port Windows/AppX/Codex checks and redacted diagnostics |
| Dialogs/shell reveal | `index.ts` | Missing | Tauri dialog and opener plugins |
| Profile list/create/update/delete/restore | `profile-service.ts`, `registry.ts` | Missing | Port registry, safe paths, deletion guards |
| Profile launch/runtime | `profile-service.ts`, `runtime.ts`, `launcher.ts` | Missing | Port MSIX detection, process tree, detached launch and PID matching |
| Config backups/editing | `codex-config.ts`, `config-service.ts` | Missing | Port TOML validation, backup/restore and profile migration |
| Provider testing/models | `provider-test.ts` | Missing | Port async Responses API calls and redaction |
| Credential storage | `secrets.ts` | Missing | Port DPAPI/Windows Credential Manager storage |
| Subscription auth | `subscription-auth.ts` | Missing | Port browser authorization and polling |

## Advanced services

| Service | Electron status | Tauri status | Test |
| --- | --- | --- | --- |
| Git Worktree | Implemented in `worktree-service.ts` | Missing | Electron `verify:platform-services` passes |
| Agent DAG and approval | Custom roles, dependency scheduling, bounded concurrency, worktrees, approval, pause, stop and retry | Missing | `verify:agents`, `verify:workspace-ui` and `verify:codex-workspace` |
| Sessions/export | Implemented in `session-service.ts` | Missing | Index/export passes in Electron |
| Metrics | Implemented in `metrics-service.ts` | Missing | Snapshot passes in Electron |
| App Server telemetry | Implemented in `app-server-telemetry.ts` | Missing | Secret redaction and P50/P95 aggregation pass in Electron |
| Skills/MCP | Discovery, scoped installation, updates, switches, dependency checks, comparison, selective sync and recovery | Missing | `verify:tools`, `verify:workspace-ui` and `verify:codex-workspace` |
| Config editor | Implemented in `config-service.ts` | Missing | Backup and validation pass in Electron |

## Original requirement coverage

The source requirements in `Codex-Manager-Pro.md` call for independent profiles,
official and provider authentication, Responses API provider management,
Agent DAG scheduling, Worktrees, unified sessions, usage metrics, config
editing, Skills/MCP, diagnostics, backups, packaging, and security controls.

The current Electron path covers the P0 profile and Windows launch flow plus
the service foundation for Worktrees, Agents, Sessions, Metrics, Skills/MCP,
config backups, and telemetry. The Tauri path currently covers only the shell
and five bootstrap commands. It does not yet satisfy the requirement that
Tauri run all implemented functionality without Electron.

## Migration gates

1. Port secure storage and profile registry to Rust.
2. Port Codex path detection, process launch, AppX handling, and runtime state.
3. Port provider tests, config backups, and subscription auth.
4. Port Worktree, Agent, Session, telemetry, Skills/MCP, and diagnostics.
5. Replace the Tauri fallback stubs with real commands and add IPC integration
   tests against temporary profile roots.
6. Run P0 two-instance tests with Electron disabled.
7. Build and verify unsigned NSIS, MSI, and Portable outputs.

## Current conclusion

The Tauri package is a migration shell and development artifact. It must not be
presented as the final functional delivery until the Rust command parity rows
above are complete and the no-Electron acceptance gate passes.
