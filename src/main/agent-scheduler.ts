import fs from "node:fs/promises";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { getAppPaths } from "./paths.js";
import { listProfiles } from "./registry.js";
import type { AgentRun, AgentRunState, AgentTaskRecord, AgentTaskSpec, CreateAgentRunInput } from "../shared/types.js";

const activeProcesses = new Map<string, ChildProcess>();

export async function listAgentRuns(): Promise<AgentRun[]> {
  const file = runsFile();
  const raw = await fs.readFile(file, "utf8").catch(() => "[]");
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed as AgentRun[] : [];
  } catch {
    return [];
  }
}

export async function getAgentRun(runId: string): Promise<AgentRun | null> {
  return (await listAgentRuns()).find((run) => run.id === runId) ?? null;
}

export async function createAgentRun(input: CreateAgentRunInput): Promise<AgentRun> {
  validateDag(input.tasks);
  const name = input.name.trim();
  const projectPath = path.resolve(input.projectPath);
  if (!name || !input.tasks.length) throw new Error("An Agent run needs a name and at least one task.");
  await fs.stat(projectPath).then((stat) => {
    if (!stat.isDirectory()) throw new Error("Agent project path must be a directory.");
  }).catch(() => { throw new Error(`Agent project path does not exist: ${projectPath}`); });

  const now = new Date().toISOString();
  const run: AgentRun = {
    id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    state: "PENDING",
    createdAt: now,
    startedAt: null,
    finishedAt: null,
    projectPath,
    tasks: input.tasks.map((task) => ({
      ...task,
      dependsOn: [...(task.dependsOn ?? [])],
      state: "PENDING",
      startedAt: null,
      finishedAt: null,
      exitCode: null,
      output: "",
      error: null
    }))
  };
  const runs = await listAgentRuns();
  runs.unshift(run);
  await saveRuns(runs);
  return run;
}

export async function startAgentRun(runId: string): Promise<AgentRun> {
  const run = await requireRun(runId);
  if (!["PENDING", "PAUSED", "READY"].includes(run.state)) return run;
  run.state = "READY";
  run.startedAt ??= new Date().toISOString();
  await saveRun(run);
  void executeRun(run.id);
  return run;
}

export async function pauseAgentRun(runId: string): Promise<AgentRun> {
  const run = await requireRun(runId);
  if (run.state === "RUNNING" || run.state === "READY") run.state = "PAUSED";
  await saveRun(run);
  return run;
}

export async function cancelAgentRun(runId: string): Promise<AgentRun> {
  const run = await requireRun(runId);
  const process = activeProcesses.get(runId);
  process?.kill();
  for (const task of run.tasks) {
    if (["PENDING", "READY", "RUNNING", "WAITING_APPROVAL", "PAUSED"].includes(task.state)) {
      task.state = "CANCELED";
      task.finishedAt = new Date().toISOString();
    }
  }
  run.state = "CANCELED";
  run.finishedAt = new Date().toISOString();
  await saveRun(run);
  return run;
}

export async function approveAgentTask(runId: string, taskId: string): Promise<AgentRun> {
  const run = await requireRun(runId);
  const task = run.tasks.find((item) => item.id === taskId);
  if (!task || task.state !== "WAITING_APPROVAL") throw new Error("This task is not waiting for approval.");
  task.state = "PENDING";
  task.requiresApproval = false;
  run.state = "READY";
  await saveRun(run);
  void executeRun(runId);
  return run;
}

export async function rejectAgentTask(runId: string, taskId: string): Promise<AgentRun> {
  const run = await requireRun(runId);
  const task = run.tasks.find((item) => item.id === taskId);
  if (!task || task.state !== "WAITING_APPROVAL") throw new Error("This task is not waiting for approval.");
  task.state = "CANCELED";
  task.finishedAt = new Date().toISOString();
  task.error = "Rejected by the user.";
  run.state = "FAILED";
  run.finishedAt = new Date().toISOString();
  await saveRun(run);
  return run;
}

async function executeRun(runId: string): Promise<void> {
  const run = await requireRun(runId);
  if (run.state === "CANCELED" || run.state === "PAUSED") return;
  run.state = "RUNNING";
  await saveRun(run);

  try {
    while (true) {
      const next = run.tasks.filter((task) => task.state === "PENDING" && dependenciesSuccessful(run.tasks, task));
      const blocked = run.tasks.some((task) => task.state === "PENDING" && dependenciesFailed(run.tasks, task));
      if (blocked) throw new Error("A task dependency failed, so the run cannot continue.");
      if (!next.length) break;
      const approvalTask = next.find((task) => task.requiresApproval);
      if (approvalTask) {
        approvalTask.state = "WAITING_APPROVAL";
        run.state = "WAITING_APPROVAL";
        await saveRun(run);
        return;
      }
      await Promise.all(next.map((task) => executeTask(run, task)));
      const refreshed = await requireRun(runId);
      Object.assign(run, refreshed);
      if ((run.state as AgentRunState) === "CANCELED" || (run.state as AgentRunState) === "PAUSED") return;
    }

    const failed = run.tasks.some((task) => task.state === "FAILED");
    run.state = failed ? "FAILED" : "SUCCESS";
    run.finishedAt = new Date().toISOString();
    await saveRun(run);
  } catch (error) {
    run.state = "FAILED";
    run.finishedAt = new Date().toISOString();
    const message = error instanceof Error ? error.message : String(error);
    const pending = run.tasks.find((task) => task.state === "PENDING");
    if (pending) pending.error = message;
    await saveRun(run);
  }
}

async function executeTask(run: AgentRun, task: AgentTaskRecord): Promise<void> {
  task.state = "RUNNING";
  task.startedAt = new Date().toISOString();
  await saveRun(run);
  const profile = task.profileId ? (await listProfiles(true)).find((item) => item.id === task.profileId) : null;
  const environment = { ...process.env, ...(profile ? { CODEX_HOME: profile.paths.codexHome } : {}) };
  const command = task.command?.trim() || "codex";
  const args = task.command?.trim() ? [] : ["exec", "--json", task.prompt];
  const child = process.platform === "win32"
    ? spawn("cmd.exe", ["/d", "/s", "/c", [command, ...args.map(quoteShellArgument)].join(" ")], { cwd: task.worktreePath || run.projectPath, env: environment })
    : spawn(command, args, { cwd: task.worktreePath || run.projectPath, env: environment });
  activeProcesses.set(run.id, child);
  const chunks: string[] = [];
  child.stdout?.on("data", (chunk) => chunks.push(String(chunk)));
  child.stderr?.on("data", (chunk) => chunks.push(String(chunk)));
  await new Promise<void>((resolve) => {
    child.once("error", (error) => {
      task.state = "FAILED";
      task.error = error.message;
      task.finishedAt = new Date().toISOString();
      resolve();
    });
    child.once("exit", (code, signal) => {
      task.output = chunks.join("").slice(-200_000);
      task.exitCode = code;
      task.finishedAt = new Date().toISOString();
      task.state = signal ? "CANCELED" : code === 0 ? "SUCCESS" : "FAILED";
      if (code !== 0 && !task.error) task.error = `Agent task exited with code ${code ?? "unknown"}.`;
      resolve();
    });
  });
  activeProcesses.delete(run.id);
  await saveRun(run);
}

function dependenciesSuccessful(tasks: AgentTaskRecord[], task: AgentTaskRecord): boolean {
  return (task.dependsOn ?? []).every((id) => tasks.find((item) => item.id === id)?.state === "SUCCESS");
}

function dependenciesFailed(tasks: AgentTaskRecord[], task: AgentTaskRecord): boolean {
  return (task.dependsOn ?? []).some((id) => ["FAILED", "CANCELED"].includes(tasks.find((item) => item.id === id)?.state ?? ""));
}

function validateDag(tasks: AgentTaskSpec[]): void {
  const ids = new Set(tasks.map((task) => task.id));
  if (ids.size !== tasks.length || [...ids].some((id) => !id.trim())) throw new Error("Agent task IDs must be unique and non-empty.");
  for (const task of tasks) for (const dependency of task.dependsOn ?? []) if (!ids.has(dependency)) throw new Error(`Unknown task dependency: ${dependency}`);
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error("Agent task graph contains a cycle.");
    if (visited.has(id)) return;
    visiting.add(id);
    const task = tasks.find((item) => item.id === id);
    for (const dependency of task?.dependsOn ?? []) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  };
  for (const task of tasks) visit(task.id);
}

async function requireRun(runId: string): Promise<AgentRun> {
  const run = await getAgentRun(runId);
  if (!run) throw new Error(`Agent run not found: ${runId}`);
  return run;
}

async function saveRun(run: AgentRun): Promise<void> {
  const runs = await listAgentRuns();
  const index = runs.findIndex((item) => item.id === run.id);
  if (index === -1) runs.unshift(run);
  else runs[index] = run;
  await saveRuns(runs);
}

async function saveRuns(runs: AgentRun[]): Promise<void> {
  const file = runsFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(runs, null, 2)}\n`, { mode: 0o600 });
}

function runsFile(): string {
  return path.join(getAppPaths().appDataDir, "agent-runs.json");
}

function quoteShellArgument(value: string): string {
  return `"${value.replace(/"/g, "\\\"")}"`;
}
