import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { agentTestEnvironment } from "./agent-test-environment.mjs";

const execFileAsync = promisify(execFile);
const root = await fs.mkdtemp(path.join(os.tmpdir(), "codex-manager-platform-services-"));
await agentTestEnvironment(root);
process.env.CODEX_PROFILE_MANAGER_PLATFORM_OVERRIDE = "win32";

const {
  createWorktree,
  getWorktreeDiff,
  listWorktrees,
  removeWorktree,
  commitWorktree
} = await import("../dist-electron/main/worktree-service.js");
const { createAgentRun, getAgentRun, startAgentRun } = await import("../dist-electron/main/agent-scheduler.js");
const { createProfile, permanentlyDeleteProfile } = await import("../dist-electron/main/profile-service.js");
const { exportSession, listSessions } = await import("../dist-electron/main/session-service.js");
const { getMetricsSnapshot } = await import("../dist-electron/main/metrics-service.js");
const { getAppServerTelemetrySnapshot, ingestAppServerEvent } = await import("../dist-electron/main/app-server-telemetry.js");
const { listMcpServers, listSkills } = await import("../dist-electron/main/skills-service.js");
const { readConfig, writeConfig } = await import("../dist-electron/main/config-service.js");

const repo = path.join(root, "repo");
const worktree = path.join(root, "worktree");
await fs.mkdir(repo, { recursive: true });
await execFileAsync("git", ["init", "-b", "main", repo]);
await fs.writeFile(path.join(repo, "README.md"), "initial\n");
await execFileAsync("git", ["-C", repo, "add", "."]);
await execFileAsync("git", ["-C", repo, "-c", "user.name=Codex Test", "-c", "user.email=test@example.invalid", "commit", "-m", "initial"]);

const profile = (await createProfile({
  name: "Platform Services",
  codexAppPath: "C:\\Users\\Tester\\ChatGPT.exe",
  inheritDefaultConfig: false,
  provider: {
    type: "third_party_responses",
    displayName: "Test Provider",
    baseUrl: "https://proxy.example.invalid/v1",
    model: "gpt-5.2",
    apiKey: "sk-platform-services-test",
    reasoningEffort: "medium"
  }
})).profile;

try {
  const createdWorktree = await createWorktree({ repositoryPath: repo, worktreePath: worktree, branch: "agent-work", createBranch: true });
  assert(createdWorktree.branch === "agent-work", "worktree branch should be created");
  await fs.writeFile(path.join(worktree, "change.txt"), "changed\n");
  const diff = await getWorktreeDiff({ worktreePath: worktree });
  assert(diff.includes("change.txt"), "worktree diff should include changed file");
  const commit = await commitWorktree({ worktreePath: worktree, message: "test worktree commit" });
  assert(commit.hash.length >= 7, "worktree commit should return a hash");
  const merged = await (await import("../dist-electron/main/worktree-service.js")).mergeWorktree({ repositoryPath: repo, branch: "agent-work" });
  assert(merged.hash.length >= 7, "worktree merge should return a hash");
  assert((await listWorktrees(repo)).some((item) => item.branch === "agent-work"), "worktree should be listed");

  const config = await readConfig(profile.id);
  await writeConfig({ profileId: profile.id, content: `${config.content}\n[mcp_servers.test]\ncommand = "node"\nargs = ["server.js"]\n` });
  await fs.mkdir(path.join(profile.paths.codexHome, "skills", "sample"), { recursive: true });
  await fs.writeFile(path.join(profile.paths.codexHome, "skills", "sample", "SKILL.md"), "# Sample\nA test skill.\n");
  const skills = await listSkills({ profileId: profile.id });
  const mcp = await listMcpServers({ profileId: profile.id });
  assert(skills.some((item) => item.name === "sample"), "skills should be discoverable");
  assert(mcp.some((item) => item.name === "test"), "MCP servers should be discoverable");

  const sessionPath = path.join(profile.paths.codexHome, "sessions", "2026", "01", "rollout-test.jsonl");
  await fs.mkdir(path.dirname(sessionPath), { recursive: true });
  await fs.writeFile(sessionPath, `${JSON.stringify({ type: "session_meta", payload: { session_id: "session-test", cwd: repo } })}\n${JSON.stringify({ type: "event_msg", payload: { message: "hello" } })}\n`);
  const sessions = await listSessions({ profileId: profile.id });
  assert(sessions.some((item) => item.id === "session-test"), "sessions should be indexed");
  const exported = await exportSession({ sessionPath, format: "markdown" });
  assert((await fs.readFile(exported.path, "utf8")).includes("hello"), "session Markdown export should include messages");

  const run = await createAgentRun({
    name: "Platform service run",
    projectPath: repo,
    tasks: [{ id: "one", title: "one", prompt: "job-smoke", profileId: profile.id, requiresApproval: true }]
  });
  await startAgentRun(run.id);
  let waiting = await getAgentRun(run.id);
  for (let attempt = 0; attempt < 20 && waiting?.state === "READY"; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    waiting = await getAgentRun(run.id);
  }
  assert(waiting?.state === "WAITING_APPROVAL", `agent run should wait for approval, got ${waiting?.state}`);
  const { approveAgentTask } = await import("../dist-electron/main/agent-scheduler.js");
  await approveAgentTask(run.id, "one");
  let completed = null;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    completed = await getAgentRun(run.id);
    if (["SUCCESS", "FAILED", "CANCELED"].includes(completed?.state ?? "")) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert(completed?.state === "SUCCESS", `agent run should succeed, got ${completed?.state}`);

  const metrics = await getMetricsSnapshot();
  assert(metrics.profiles.some((item) => item.profileId === profile.id), "metrics should include the profile");
  await ingestAppServerEvent({ profileId: profile.id, event: { type: "response.completed", status: "completed", latency_ms: 120, usage: { input_tokens: 10, output_tokens: 20 }, api_key: "must-be-redacted" } });
  const telemetry = await getAppServerTelemetrySnapshot();
  assert(telemetry.requests === 1 && telemetry.inputTokens === 10 && telemetry.outputTokens === 20, "App Server telemetry should aggregate sanitized events");
  assert(!(await fs.readFile(path.join(profile.paths.codexHome, "logs", "app-server-events.jsonl"), "utf8")).includes("must-be-redacted"), "telemetry must redact secrets");
  await removeWorktree({ repositoryPath: repo, worktreePath: worktree });
  console.log("Platform service verification passed.");
} finally {
  await permanentlyDeleteProfile(profile.id).catch(() => undefined);
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
