[English](README.md) | [简体中文](README.zh-CN.md)

# Codex Multi Launcher

**Codex Multi Launcher (Codex 多开助手)** is a desktop profile manager for running multiple isolated Codex / ChatGPT windows on macOS and Windows. Each profile can use a separate ChatGPT account, API key, Base URL, model, app data directory, and selected conversation history.

[![Latest release](https://img.shields.io/github/v/release/741-xiao/smooth-codex-app-cloner?display_name=tag)](https://github.com/741-xiao/smooth-codex-app-cloner/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/741-xiao/smooth-codex-app-cloner/total)](https://github.com/741-xiao/smooth-codex-app-cloner/releases)
[![Issues](https://img.shields.io/github/issues/741-xiao/smooth-codex-app-cloner)](https://github.com/741-xiao/smooth-codex-app-cloner/issues)

- [Product website](https://jqymodi.github.io/codex-multi-launcher/)
- [Download the latest release](https://github.com/741-xiao/smooth-codex-app-cloner/releases/latest)
- [User guide](https://jqymodi.github.io/codex-multi-launcher/manual.html)
- [Subscription service guide](https://jqymodi.github.io/codex-multi-launcher/subscription.html)
- [Report an issue](https://github.com/741-xiao/smooth-codex-app-cloner/issues)

![Codex Multi Launcher dashboard](https://raw.githubusercontent.com/JqyModi/codex-multi-launcher/main/user-manual-assets/01-dashboard.png)

## Why

Codex Desktop is easy to use with one account and one configuration. The friction starts when you want to:

- keep work, personal, and provider-specific Codex windows open side by side;
- sign in to different ChatGPT accounts without sharing app state;
- switch between official account login, OpenAI API keys, and Responses-compatible providers;
- preserve selected project or task conversations when creating a new isolated profile;
- avoid repeatedly editing `config.toml`, environment variables, and launch arguments.

Codex Multi Launcher turns those workflows into a guided desktop interface.

## Features

- Create multiple isolated Codex / ChatGPT desktop profiles.
- Use ChatGPT account login or an API-key-based provider per profile.
- Configure a separate API key, Base URL, model, and provider name.
- Sync selected project conversations, temporary task conversations, or both.
- Import history from the source app and from existing launcher profiles.
- Keep `CODEX_HOME` and `--user-data-dir` isolated for every profile.
- Generate launchers that can be opened directly from the app.
- Check for updates and install supported releases from inside the app.
- Encrypt API keys locally and exclude them from diagnostics.
- Preserve Codex global state, project lists, and conversation history across restarts.
- Scan, install, update, enable and compare Skills and MCP servers. Preview selected changes, sync across profiles and undo changes.
- Schedule agents with custom roles, dependencies, bounded concurrency and independent Git worktrees. Approve, pause, cancel and retry tasks. See the [workspace guide in Chinese](WORKSPACE.zh-CN.md).

## Platform Support

| Platform | Packages | Distribution status |
| --- | --- | --- |
| Windows x64 | Installer and portable | Unsigned |
| Windows ARM64 | Installer and portable | Unsigned, cross-compiled on Windows x64 |
| macOS | Source build | No signed or notarized macOS package in this release |

Download packages and the SHA-256 manifest from the [latest release](https://github.com/741-xiao/smooth-codex-app-cloner/releases/latest). Choose the architecture shown under **Settings → System → About → System type**. Use Setup to install or Portable to run without installing.

## Authentication Modes

### ChatGPT account

Creates an isolated app window where you can sign in with a ChatGPT account. This mode does not require a Base URL or API key and does not overwrite the account session used by another profile.

### API key

Supports the official OpenAI API and third-party endpoints that implement the Responses API. Compatibility depends on the provider's actual API behavior; a Chat Completions-only endpoint may not work with Codex Desktop.

### Subscription service

Creates a ready-to-use profile after the user completes browser-based registration, purchase, and device authorization. No Base URL or API key needs to be entered manually. See the [step-by-step guide](https://jqymodi.github.io/codex-multi-launcher/subscription.html).

## Conversation History Sync

When creating a profile, you can choose:

- project conversations only;
- temporary task conversations only;
- all supported conversations;
- one or more source profiles.

The copied history becomes part of the new isolated profile. Later conversations stay independent.

## Local Development

```bash
npm install
npm run dev
```

Run validation:

```bash
npm run typecheck
npm run verify:e2e
```

Build packages:

```bash
npm run package:mac:arm64
npm run package:win:x64
npm run package:win:x64:latest
npm run verify:release-candidate:win:latest
npm run package:win:arm64:latest
npm run verify:release-candidate:win:arm64:latest
npm run package:mac:arm64:latest
npm run verify:release-candidate:mac:arm64:latest
```

The standard Windows build writes NSIS and Portable artifacts to `dist-app/`.
The latest isolated Windows build writes NSIS, Portable, and unpacked artifacts
to `dist-app-latest/` and validates the installer, portable executable, update
metadata, checksums, and packaged `app.asar`.
Windows ARM64 artifacts use `dist-app-win-arm64-latest/`. macOS ARM64 zip and
app artifacts use `dist-app-mac-arm64-latest/` and are built on a macOS runner.

## Documentation

- [Product requirements](docs/PRD.md)
- [Technical specification](docs/TECH_SPEC.md)
- [Configuration schema](docs/CONFIG_SCHEMA.md)
- [Provider compatibility](docs/PROVIDER_COMPATIBILITY.md)
- [Conversation history migration](docs/session-history-migration.md)
- [Release checklist](docs/RELEASE_CHECKLIST.md)

## Security and Privacy

- API keys are stored in a local encrypted file.
- API keys are not written into launch scripts or diagnostics reports.
- ChatGPT account credentials remain managed by the official Codex / ChatGPT app.
- Profiles use separate local app and Codex data directories.

Please do not include API keys, account cookies, or private conversation content in public issues.

## Feedback

Use [GitHub Issues](https://github.com/741-xiao/smooth-codex-app-cloner/issues) for bug reports and feature requests. Include the app version, operating system, login method and steps to reproduce the problem. Remove sensitive details from any diagnostics before sharing them.

## Disclaimer

Codex Multi Launcher is an independent community project. It is not affiliated with, endorsed by, or sponsored by OpenAI. Codex, ChatGPT, and OpenAI are trademarks of their respective owner.
