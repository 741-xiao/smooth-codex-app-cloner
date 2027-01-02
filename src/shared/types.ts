export type ProviderType = "official_openai" | "third_party_responses";

export type ProviderRoute = "programming" | "skydive";

export type ProfileAuthMode = "api_key" | "chatgpt_account" | "subscription";

export type SubscriptionAuthorizationState = "pending" | "payment_required" | "selection_required" | "authorized" | "denied" | "expired" | "error";

export interface SubscriptionAuthorizationOption {
  id: number;
  group_id: number;
  group_name: string;
  expires_at: string;
}

export type ProfileStatus = "active" | "disabled" | "deleted";

/**
 * Codex execution permissions owned by one managed profile.
 *
 * These values map directly to the profile's `config.toml` and deliberately
 * live with the profile instead of being read from the manager process or a
 * shared default Codex home.
 */
export type ProfileSandboxMode = "read-only" | "workspace-write" | "danger-full-access";
export type ProfileApprovalPolicy = "on-request" | "never";

export interface ProfilePermissions {
  sandboxMode: ProfileSandboxMode;
  approvalPolicy: ProfileApprovalPolicy;
  /** Allow shell commands to make outbound network requests in workspace-write mode. */
  networkAccess: boolean;
}

export type RuntimeStatus = "running" | "not_running" | "unknown" | "error";

export interface AppPaths {
  appDataDir: string;
  profilesFile: string;
  secretsFile: string;
  masterKeyFile: string;
  defaultProfileRoot: string;
  defaultUserDataRoot: string;
  defaultLauncherRoot: string;
}

export interface EnvironmentCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  importance: "required" | "optional";
  detail: string;
  path?: string;
}

export interface EnvironmentReport {
  codexAppPath: string;
  codexExecutablePath: string;
  codexAppExists: boolean;
  codexExecutableExists: boolean;
  codexCliPath: string | null;
  codexCliVersion: string | null;
  nodePath: string | null;
  nodeVersion: string | null;
  checks: EnvironmentCheck[];
}

export interface ProviderConfig {
  type: ProviderType;
  id: string;
  displayName: string;
  baseUrl?: string;
  wireApi: "responses";
  envKeyName: string;
  model: string;
  reasoningEffort: "low" | "medium" | "high" | "xhigh";
}

export interface ProfilePaths {
  codexAppPath: string;
  codexHome: string;
  userDataDir: string;
  launcherPath: string;
}

export interface LaunchMetadata {
  lastLaunchedAt: string | null;
  lastKnownPid: number | null;
  lastKnownUserDataDir: string;
}

export interface ProfileAppearance {
  iconBackgroundColor: string;
}

export interface ProfileAuthConfig {
  mode: ProfileAuthMode;
}

export interface ProviderRoutePlan {
  route: ProviderRoute;
  profileId: string;
  transport: "responses" | "official_skydive_desktop";
  providerId: string | null;
  baseUrl: string | null;
  model: string | null;
  userDataDir: string | null;
  /** A non-secret reference. The router never returns credential material. */
  credential:
    | { kind: "profile_api_key"; providerId: string }
    | { kind: "chatgpt_desktop_login" };
  canDispatch: boolean;
  reason: string;
}

export interface DualChannelRoutePlan {
  programming: ProviderRoutePlan;
  skydive: ProviderRoutePlan;
}

export interface SkydiveIntegrationStatus {
  state: "desktop_only" | "unavailable";
  platform: "darwin" | "win32" | "linux";
  officialClientDetected: boolean;
  officialClientPath: string | null;
  taskSubmission: "unsupported";
  taskStatusQuery: "unsupported";
  credentialIsolation: "enforced";
  detail: string;
}

export interface SkydiveLaunchResult {
  pid: number | null;
  nextAction: "select_skydive_in_chatgpt";
  integration: SkydiveIntegrationStatus;
}

export interface ManagedProfile {
  id: string;
  name: string;
  status: ProfileStatus;
  paths: ProfilePaths;
  provider: ProviderConfig;
  auth: ProfileAuthConfig;
  permissions: ProfilePermissions;
  appearance: ProfileAppearance;
  launch: LaunchMetadata;
  timestamps: {
    createdAt: string;
    updatedAt: string;
  };
}

export interface ProfileRuntimeInfo {
  profileId: string;
  status: RuntimeStatus;
  pid: number | null;
  detail: string;
}

export interface ConfigBackupInfo {
  profileId: string;
  backupPath: string;
  createdAt: string;
  reason: string;
}

export interface DiagnosticsReport {
  generatedAt: string;
  environment: EnvironmentReport;
  profiles: Array<{
    id: string;
    name: string;
    status: ProfileStatus;
    provider: {
      type: ProviderType;
      displayName: string;
      baseUrl?: string;
      model: string;
      envKeyName: string;
    };
    paths: ProfilePaths;
    permissions: ProfilePermissions;
    appearance: ProfileAppearance;
    runtime?: ProfileRuntimeInfo;
    backupCount: number;
  }>;
}

export interface ProfileRegistry {
  schemaVersion: 1;
  profiles: ManagedProfile[];
}

export type SessionHistorySyncScope = "projects" | "tasks" | "all";

export type SessionHistorySyncSourceType = "default" | "profile";

export interface SessionHistorySyncSourceInput {
  type: SessionHistorySyncSourceType;
  profileId?: string;
}

export interface SessionHistorySyncInput {
  enabled: boolean;
  scope: SessionHistorySyncScope;
  sources?: SessionHistorySyncSourceInput[];
}

export interface SessionHistorySyncResolvedSource {
  type: SessionHistorySyncSourceType;
  label: string;
  codexHome: string;
  profileId?: string;
}

export interface CreateProfileInput {
  name: string;
  authMode?: ProfileAuthMode;
  /** Opaque, short-lived ID issued by the main-process subscription authorization flow. */
  subscriptionAuthorizationSessionId?: string;
  codexAppPath?: string;
  inheritDefaultConfig?: boolean;
  syncHistory?: SessionHistorySyncInput;
  launcherDirectory?: string;
  appearance?: Partial<ProfileAppearance>;
  permissions?: Partial<ProfilePermissions>;
  provider: {
    type: ProviderType;
    displayName: string;
    baseUrl?: string;
    model: string;
    apiKey?: string;
    reasoningEffort?: ProviderConfig["reasoningEffort"];
  };
}

export interface CreateProfileResult {
  profile: ManagedProfile;
  configPath: string;
  launcherPath: string;
}

export interface UpdateProfileInput {
  profileId: string;
  appearance?: Partial<ProfileAppearance>;
  permissions?: Partial<ProfilePermissions>;
  provider: {
    displayName: string;
    baseUrl?: string;
    model: string;
    apiKey?: string;
    reasoningEffort?: ProviderConfig["reasoningEffort"];
  };
}

export interface UpdateProfileResult {
  profile: ManagedProfile;
  configPath: string;
  launcherPath: string;
}

export interface ReauthorizeSubscriptionProfileInput {
  profileId: string;
  subscriptionAuthorizationSessionId: string;
}

export interface RestoreConfigBackupInput {
  profileId: string;
  backupPath: string;
}

export interface RestoreConfigBackupResult {
  profileId: string;
  configPath: string;
  restoredFrom: string;
}

export interface ProviderTestInput {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ProfileProviderTestInput {
  profileId: string;
  baseUrl?: string;
  apiKey?: string;
  model: string;
}

export interface ProviderModelOption {
  id: string;
  displayName?: string;
}

export interface ProviderModelsInput {
  baseUrl: string;
  apiKey: string;
}

export interface ProfileProviderModelsInput {
  profileId: string;
  baseUrl?: string;
  apiKey?: string;
}

export interface ProviderModelsResult {
  status: "passed" | "auth_failed" | "unreachable" | "invalid_url" | "no_models" | "unknown_error";
  ok: boolean;
  summary: string;
  details: string;
  models: ProviderModelOption[];
  httpStatus?: number;
}

export interface ProviderTestResult {
  status: "passed" | "auth_failed" | "unreachable" | "responses_unsupported" | "invalid_url" | "unknown_error";
  ok: boolean;
  summary: string;
  details: string;
  testedModelsEndpoint: boolean;
  testedResponsesEndpoint: boolean;
  httpStatus?: number;
}

export interface StartSubscriptionAuthorizationInput {
  deviceName?: string;
  campaignId?: string;
  appVersion?: string;
}

export interface SubscriptionAuthorizationSession {
  id: string;
  authorizationUrl: string;
  expiresAt: string;
  pollIntervalMs: number;
  state: SubscriptionAuthorizationState;
}

export interface SubscriptionAuthorizationStatus {
  id: string;
  expiresAt: string;
  pollIntervalMs: number;
  state: SubscriptionAuthorizationState;
  providerName?: string;
  defaultModel?: string;
  subscriptionExpiresAt?: string;
  subscriptions?: SubscriptionAuthorizationOption[];
  error?: string;
}

export interface LauncherResult {
  launcherPath: string;
  executablePath: string;
}

export interface AppInfo {
  name: string;
  version: string;
  author: string;
  authorUrl: string;
  repositoryUrl: string;
  releasesUrl: string;
  issuesUrl: string;
  sponsorUrl: string;
  productPageUrl: string;
}

export interface UpdateCheckResult {
  status: "up_to_date" | "update_available" | "error";
  currentVersion: string;
  latestVersion: string | null;
  releaseName?: string;
  releaseUrl?: string;
  publishedAt?: string;
  changelog?: string;
  error?: string;
}

export interface UpdateDownloadEvent {
  state: "downloading" | "downloaded" | "installing" | "installed" | "error";
  progress?: number;
  version?: string;
  error?: string;
}

export type AnnouncementPlatform = "aix" | "android" | "darwin" | "freebsd" | "haiku" | "linux" | "openbsd" | "sunos" | "win32" | "cygwin" | "netbsd";
export type AnnouncementLocale = "zh" | "en" | "ru";

export interface AnnouncementTranslation {
  label?: string;
  title?: string;
  description?: string;
  ctaText?: string;
}

export interface AnnouncementItem {
  id: string;
  enabled: boolean;
  priority: number;
  placement: "dashboard_top";
  type: "info" | "promo" | "warning" | "success";
  label?: string;
  title: string;
  description?: string;
  ctaText?: string;
  ctaUrl?: string;
  startAt?: string;
  endAt?: string;
  platforms?: AnnouncementPlatform[];
  minAppVersion?: string;
  maxAppVersion?: string | null;
  dismissible?: boolean;
  translations?: Partial<Record<AnnouncementLocale, AnnouncementTranslation>>;
}

export interface AnnouncementResult {
  item: AnnouncementItem | null;
  source: "remote" | "cache" | "none";
  fetchedAt?: string;
}

export interface CodexApi {
  getAppInfo(): Promise<AppInfo>;
  getAnnouncement(locale?: AnnouncementLocale): Promise<AnnouncementResult>;
  setLanguage(locale: AnnouncementLocale): Promise<{ ok: true }>;
  dismissAnnouncement(id: string): Promise<{ ok: true }>;
  trackAnnouncementClick(id: string): Promise<{ ok: true }>;
  checkForUpdates(): Promise<UpdateCheckResult>;
  downloadUpdate(): Promise<{ ok: true }>;
  installUpdate(): Promise<{ ok: true }>;
  onUpdateEvent(listener: (event: UpdateDownloadEvent) => void): () => void;
  openExternalUrl(url: string): Promise<{ ok: true }>;
  getEnvironmentReport(): Promise<EnvironmentReport>;
  getDiagnosticsReport(): Promise<DiagnosticsReport>;
  pickCodexAppPath(): Promise<string | null>;
  pickLauncherDirectory(): Promise<string | null>;
  pickWorkspaceDirectory(kind: "project" | "skill"): Promise<string | null>;
  revealPath(path: string): Promise<{ ok: true }>;
  listProfiles(includeDeleted?: boolean): Promise<ManagedProfile[]>;
  listConfigBackups(profileId: string): Promise<ConfigBackupInfo[]>;
  getRuntimeStatus(): Promise<ProfileRuntimeInfo[]>;
  testProvider(input: ProviderTestInput): Promise<ProviderTestResult>;
  testProfileProvider(input: ProfileProviderTestInput): Promise<ProviderTestResult>;
  listProviderModels(input: ProviderModelsInput): Promise<ProviderModelsResult>;
  listProfileProviderModels(input: ProfileProviderModelsInput): Promise<ProviderModelsResult>;
  getSkydiveIntegrationStatus(): Promise<SkydiveIntegrationStatus>;
  getProviderRoute(input: { profileId: string; route: ProviderRoute }): Promise<ProviderRoutePlan>;
  getDualChannelRoutes(input: { programmingProfileId: string; skydiveProfileId: string }): Promise<DualChannelRoutePlan>;
  startSubscriptionAuthorization(input: StartSubscriptionAuthorizationInput): Promise<SubscriptionAuthorizationSession>;
  pollSubscriptionAuthorization(sessionId: string): Promise<SubscriptionAuthorizationStatus>;
  cancelSubscriptionAuthorization(sessionId: string): Promise<{ ok: true }>;
  createProfile(input: CreateProfileInput): Promise<CreateProfileResult>;
  updateProfile(input: UpdateProfileInput): Promise<UpdateProfileResult>;
  reauthorizeSubscriptionProfile(input: ReauthorizeSubscriptionProfileInput): Promise<UpdateProfileResult>;
  restoreConfigBackup(input: RestoreConfigBackupInput): Promise<RestoreConfigBackupResult>;
  deleteProfile(profileId: string): Promise<{ ok: true }>;
  permanentlyDeleteProfile(profileId: string): Promise<{ ok: true }>;
  restoreProfile(profileId: string): Promise<{ ok: true }>;
  generateLauncher(profileId: string): Promise<LauncherResult>;
  openProfile(profileId: string): Promise<{ pid: number | null }>;
  openOfficialSkydive(profileId: string): Promise<SkydiveLaunchResult>;
  stopProfile(profileId: string): Promise<{ ok: true }>;
  restartProfile(profileId: string): Promise<{ pid: number | null }>;
  listWorktrees(repositoryPath: string): Promise<WorktreeInfo[]>;
  createWorktree(input: CreateWorktreeInput): Promise<WorktreeInfo>;
  removeWorktree(input: RemoveWorktreeInput): Promise<{ ok: true }>;
  getWorktreeDiff(input: WorktreeDiffInput): Promise<string>;
  commitWorktree(input: CommitWorktreeInput): Promise<{ hash: string }>;
  mergeWorktree(input: MergeWorktreeInput): Promise<{ hash: string }>;
  listAgentRuns(): Promise<AgentRun[]>;
  createAgentRun(input: CreateAgentRunInput): Promise<AgentRun>;
  startAgentRun(runId: string): Promise<AgentRun>;
  pauseAgentRun(runId: string): Promise<AgentRun>;
  cancelAgentRun(runId: string): Promise<AgentRun>;
  getAgentRun(runId: string): Promise<AgentRun | null>;
  approveAgentTask(runId: string, taskId: string): Promise<AgentRun>;
  rejectAgentTask(runId: string, taskId: string): Promise<AgentRun>;
  retryAgentTask(runId: string, taskId: string): Promise<AgentRun>;
  controlAgentTask(runId: string, taskId: string, action: "pause" | "resume" | "cancel"): Promise<AgentRun>;
  manageAgentWorktree(runId: string, taskId: string, action: "archive" | "restore"): Promise<AgentRun>;
  listSessions(input?: ListSessionsInput): Promise<SessionSummary[]>;
  exportSession(input: ExportSessionInput): Promise<{ path: string }>;
  getMetricsSnapshot(): Promise<MetricsSnapshot>;
  ingestAppServerEvent(input: AppServerTelemetryEventInput): Promise<{ ok: true }>;
  getAppServerTelemetrySnapshot(): Promise<AppServerTelemetrySnapshot>;
  listSkills(input?: ListSkillsInput): Promise<SkillInfo[]>;
  listMcpServers(input?: ListMcpServersInput): Promise<McpServerInfo[]>;
  inspectTools(source: ToolSource): Promise<ToolInventory>;
  previewToolChange(request: ToolChangeRequest): Promise<ToolPreview>;
  applyToolChange(previewId: string): Promise<ToolCheckpoint>;
  restoreToolChange(profileId: string, checkpointId: string): Promise<void>;
  readConfig(profileId: string): Promise<ConfigDocument>;
  writeConfig(input: WriteConfigInput): Promise<ConfigDocument>;
}

export type AgentRunState = "PENDING" | "READY" | "RUNNING" | "WAITING_APPROVAL" | "PAUSED" | "CANCELING" | "SUCCESS" | "FAILED" | "CANCELED";
export type AgentTaskState = AgentRunState | "BLOCKED";

export interface AgentTaskSpec {
  id: string;
  title: string;
  prompt: string;
  dependsOn?: string[];
  role?: string;
  profileId: string;
  isolated?: boolean;
  requiresApproval?: boolean;
  shareResults?: boolean;
}

export interface AgentTaskRecord extends AgentTaskSpec {
  state: AgentTaskState;
  attempts: number;
  approved: boolean;
  pauseRequested?: boolean;
  worktreePath?: string;
  worktreeBranch?: string;
  archived?: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  output: string;
  error: string | null;
}

export interface AgentRun {
  id: string;
  name: string;
  state: AgentRunState;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  projectPath: string;
  tasks: AgentTaskRecord[];
  maxParallel: number;
  dispatchPaused?: boolean;
  savePending?: boolean;
  baseCommit?: string;
  legacy?: boolean;
}

export interface CreateAgentRunInput {
  name: string;
  projectPath: string;
  tasks: AgentTaskSpec[];
  maxParallel?: number;
}

export interface WorktreeInfo {
  path: string;
  head: string;
  branch: string | null;
  detached: boolean;
  locked: boolean;
  prunable: boolean;
}

export interface CreateWorktreeInput {
  repositoryPath: string;
  worktreePath: string;
  branch: string;
  createBranch?: boolean;
  startPoint?: string;
}

export interface RemoveWorktreeInput {
  repositoryPath: string;
  worktreePath: string;
  force?: boolean;
}

export interface WorktreeDiffInput {
  worktreePath: string;
  staged?: boolean;
}

export interface CommitWorktreeInput {
  worktreePath: string;
  message: string;
}

export interface MergeWorktreeInput {
  repositoryPath: string;
  branch: string;
  message?: string;
}

export interface SessionSummary {
  id: string;
  profileId: string | null;
  profileName: string | null;
  codexHome: string;
  path: string;
  cwd: string | null;
  title: string | null;
  updatedAt: string | null;
  providerId: string | null;
}

export interface ListSessionsInput {
  profileId?: string;
  query?: string;
  limit?: number;
}

export interface ExportSessionInput {
  sessionPath: string;
  format: "jsonl" | "markdown";
  destinationPath?: string;
}

export interface MetricsSnapshot {
  generatedAt: string;
  profiles: Array<{
    profileId: string;
    profileName: string;
    launches: number;
    lastLaunchAt: string | null;
    running: boolean;
    sessions: number;
  }>;
  totals: {
    launches: number;
    sessions: number;
    runningProfiles: number;
  };
}

export interface AppServerTelemetryEventInput {
  profileId: string;
  event: Record<string, unknown>;
}

export interface AppServerTelemetrySnapshot {
  generatedAt: string;
  requests: number;
  successful: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  profiles: Array<{ profileId: string; requests: number; failed: number; inputTokens: number; outputTokens: number }>;
}

export interface SkillInfo {
  name: string;
  path: string;
  scope: "default" | "profile";
  profileId?: string;
  description: string | null;
}

export interface ListSkillsInput {
  profileId?: string;
}

export interface McpServerInfo {
  name: string;
  profileId: string | null;
  codexHome: string;
  command: string | null;
  args: string[];
  enabled: boolean;
}

export interface ListMcpServersInput {
  profileId?: string;
}

export type ToolSource = { kind: "profile"; profileId: string } | { kind: "default" } | { kind: "shared" };
export interface McpOptions {
  startup_timeout_sec?: number;
  tool_timeout_sec?: number;
  required?: boolean;
}
export type McpDefinition = (
  | { transport: "stdio"; command: string; args: string[]; envVars: string[] }
  | { transport: "http"; url: string; bearerTokenEnvVar?: string }
  | { transport: "npm"; package: string; version: string; args: string[]; envVars: string[] }
) & { options?: McpOptions };

export interface ToolCheck {
  label: string;
  status: "ok" | "missing" | "unknown";
}

export interface ToolEntry {
  key: string;
  kind: "skill" | "mcp";
  name: string;
  description: string;
  version?: string;
  enabled: boolean;
  digest: string;
  path?: string;
  definition?: McpDefinition;
  fields: string[];
  checks: ToolCheck[];
  blockedReason?: string;
  toggleBlocked?: boolean;
}

export interface ToolCheckpoint {
  id: string;
  createdAt: string;
  keys: string[];
  interrupted?: boolean;
}

export interface ToolInventory {
  source: ToolSource;
  entries: ToolEntry[];
  warnings: string[];
  checkpoint?: ToolCheckpoint;
}

export type ToolChange =
  | { kind: "skill"; directory: string; replaceKey?: string }
  | { kind: "mcp"; name: string; definition: McpDefinition; replace: boolean }
  | { kind: "toggle"; key: string; enabled: boolean }
  | { kind: "sync"; source: ToolSource; keys: string[] };

export interface ToolChangeRequest {
  profileId: string;
  change: ToolChange;
}

export interface ToolPreview {
  id: string;
  profileId: string;
  items: Array<{
    key: string;
    action: "install" | "update" | "enable" | "disable";
    before: string;
    after: string;
    previousMcp?: McpDefinition;
    nextMcp?: McpDefinition;
    skillSource?: string;
    files?: { added: number; changed: number; removed: number };
    fileChanges?: Array<{ action: "added" | "changed" | "removed"; path: string }>;
    checks: ToolCheck[];
  }>;
  packages: string[];
}

export interface ConfigDocument {
  profileId: string;
  path: string;
  content: string;
  updatedAt: string | null;
}

export interface WriteConfigInput {
  profileId: string;
  content: string;
}
