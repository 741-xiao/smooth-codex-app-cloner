import { invoke } from "@tauri-apps/api/core";
import type { AnnouncementLocale, CodexApi } from "../shared/types";

export function installTauriBridge(): void {
  if (!("__TAURI_INTERNALS__" in window) || window.codexProfileManager) return;
  const unsupported = (name: string) => async () => {
    throw new Error(`${name} is not migrated to Tauri yet. Use the Electron compatibility build for this operation.`);
  };
  const api = {
    getAppInfo: () => invoke("app_info"),
    getAnnouncement: () => invoke("announcement_get"),
    setLanguage: async (_locale: AnnouncementLocale) => ({ ok: true as const }),
    dismissAnnouncement: async () => ({ ok: true as const }),
    trackAnnouncementClick: async () => ({ ok: true as const }),
    checkForUpdates: unsupported("Update checks"),
    downloadUpdate: unsupported("Update downloads"),
    installUpdate: unsupported("Update installation"),
    onUpdateEvent: () => () => undefined,
    openExternalUrl: unsupported("External links"),
    getEnvironmentReport: () => invoke("environment_get"),
    getDiagnosticsReport: unsupported("Diagnostics"),
    pickCodexAppPath: unsupported("Codex path picker"),
    pickLauncherDirectory: unsupported("Launcher directory picker"),
    revealPath: unsupported("Path reveal"),
    listProfiles: () => invoke("profiles_list"),
    listConfigBackups: async () => [],
    restoreConfigBackup: unsupported("Config restore"),
    getRuntimeStatus: () => invoke("profiles_runtime"),
    testProvider: unsupported("Provider test"),
    testProfileProvider: unsupported("Profile provider test"),
    listProviderModels: unsupported("Provider models"),
    listProfileProviderModels: unsupported("Profile provider models"),
    startSubscriptionAuthorization: unsupported("Subscription authorization"),
    pollSubscriptionAuthorization: unsupported("Subscription authorization"),
    cancelSubscriptionAuthorization: async () => ({ ok: true as const }),
    createProfile: unsupported("Profile creation"),
    updateProfile: unsupported("Profile update"),
    reauthorizeSubscriptionProfile: unsupported("Subscription reauthorization"),
    deleteProfile: unsupported("Profile deletion"),
    permanentlyDeleteProfile: unsupported("Profile deletion"),
    restoreProfile: unsupported("Profile restore"),
    generateLauncher: unsupported("Launcher generation"),
    openProfile: unsupported("Profile launch"),
    listWorktrees: unsupported("Worktrees"),
    createWorktree: unsupported("Worktrees"),
    removeWorktree: unsupported("Worktrees"),
    getWorktreeDiff: unsupported("Worktrees"),
    commitWorktree: unsupported("Worktrees"),
    mergeWorktree: unsupported("Worktrees"),
    listAgentRuns: unsupported("Agents"),
    createAgentRun: unsupported("Agents"),
    startAgentRun: unsupported("Agents"),
    pauseAgentRun: unsupported("Agents"),
    cancelAgentRun: unsupported("Agents"),
    getAgentRun: unsupported("Agents"),
    approveAgentTask: unsupported("Agent approvals"),
    rejectAgentTask: unsupported("Agent approvals"),
    listSessions: async () => [],
    exportSession: unsupported("Session export"),
    getMetricsSnapshot: async () => ({ generatedAt: new Date().toISOString(), profiles: [], totals: { launches: 0, sessions: 0, runningProfiles: 0 } }),
    ingestAppServerEvent: unsupported("App Server telemetry"),
    getAppServerTelemetrySnapshot: async () => ({ generatedAt: new Date().toISOString(), requests: 0, successful: 0, failed: 0, inputTokens: 0, outputTokens: 0, p50LatencyMs: null, p95LatencyMs: null, profiles: [] }),
    listSkills: async () => [],
    listMcpServers: async () => [],
    readConfig: unsupported("Config editor"),
    writeConfig: unsupported("Config editor")
  } as unknown as CodexApi;
  window.codexProfileManager = api;
}
