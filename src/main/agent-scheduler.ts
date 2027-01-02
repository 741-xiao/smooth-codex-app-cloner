import path from "node:path";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { activeProfile } from "./managed-paths.js";
import { loadAgentRuns, storeAgentRun } from "./agent-store.js";
import { executeAgentTask, type TaskResult } from "./agent-runner.js";
import { archiveWorktree, checkProject, prepareWorktree } from "./agent-workspaces.js";
import type { AgentRun, AgentTaskRecord, AgentTaskSpec, CreateAgentRunInput } from "../shared/types.js";

const id = z.string().regex(/^[\w-]{1,100}$/);
const inputSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  projectPath: z.string().max(4096).refine(path.isAbsolute),
  maxParallel: z.number().int().min(1).max(8).default(2),
  tasks: z.array(z.strictObject({
    id, title: z.string().trim().min(1).max(160), prompt: z.string().trim().min(1).max(24000),
    role: z.string().trim().max(2000).optional(), profileId: z.string().min(1).max(160),
    dependsOn: z.array(id).max(63).default([]), isolated: z.boolean().default(true),
    requiresApproval: z.boolean().default(true), shareResults: z.boolean().default(false)
  })).min(1).max(64)
});
const now = () => new Date().toISOString();
const active = new Map<string, AbortController>();
const jobId = (run: AgentRun, task: AgentTaskRecord) => `${run.id}/${task.id}/${task.attempts}`;
const terminal = (run: AgentRun) => ["SUCCESS", "FAILED", "CANCELED"].includes(run.state);
let history: AgentRun[] | undefined;
let queue: Promise<void> = Promise.resolve();
const pendingWrites = new Set<string>();

// Only state transitions and persistence are serialized. Git setup and Codex run outside the queue.
function locked<T>(job: (runs: AgentRun[]) => Promise<T>): Promise<T> {
  const next = queue.then(async () => {
    history ??= await loadAgentRuns();
    return job(history);
  });
  queue = next.then(() => undefined, () => undefined);
  return next;
}

export function listAgentRuns(): Promise<AgentRun[]> {
  return locked(async runs => {
    for (const run of runs) {
      if (pendingWrites.has(run.id)) {
        try { await storeAgentRun(run); pendingWrites.delete(run.id); }
        catch { /* Keep the state visible and allow cancellation even on a full disk. */ }
      }
    }
    return runs.map(snapshot);
  });
}

function snapshot(run: AgentRun): AgentRun {
  return { ...structuredClone(run), savePending: pendingWrites.has(run.id) };
}

export function getAgentRun(runId: string): Promise<AgentRun | null> {
  return locked(async runs => {
    const run = runs.find(item => item.id === runId);
    return run ? snapshot(run) : null;
  });
}

export async function createAgentRun(input: CreateAgentRunInput): Promise<AgentRun> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) throw new Error("Invalid task specification. Select a profile and fill in every title and instruction.");
  const { name, tasks, maxParallel } = parsed.data;
  validateDag(tasks);
  for (const profileId of new Set(tasks.map(task => task.profileId))) await activeProfile(profileId);
  const projectPath = await fs.realpath(parsed.data.projectPath).catch(() => { throw new Error("Project not found."); });
  const baseCommit = await checkProject(projectPath, tasks.some(task => task.isolated));
  const run: AgentRun = {
    id: `run-${randomUUID()}`, name, state: "PENDING", projectPath, maxParallel, baseCommit,
    createdAt: now(), startedAt: null, finishedAt: null,
    tasks: tasks.map(task => ({
      ...task, dependsOn: [...new Set(task.dependsOn)], state: "PENDING", attempts: 0, approved: false,
      startedAt: null, finishedAt: null, exitCode: null, output: "", error: null
    }))
  };
  return locked(async runs => {
    await storeAgentRun(run);
    runs.unshift(run);
    return structuredClone(run);
  });
}

function requireTask(run: AgentRun, taskId: string): AgentTaskRecord {
  const task = run.tasks.find(item => item.id === taskId);
  if (!task) throw new Error("Task not found.");
  return task;
}

function finish(run: AgentRun, state: "SUCCESS" | "FAILED" | "CANCELED"): void {
  run.state = state;
  run.finishedAt ??= now();
  run.dispatchPaused = false;
}

function dispatch(run: AgentRun): AgentTaskRecord[] {
  const jobs: AgentTaskRecord[] = [];
  if (terminal(run) || !run.startedAt && run.state !== "CANCELING") return jobs;
  const tasks = run.tasks;
  let running = tasks.filter(t => t.state === "RUNNING" || t.state === "CANCELING").length;
  if (run.state === "CANCELING") {
    if (!running) finish(run, "CANCELED");
    return jobs;
  }
  const inputs = (task: AgentTaskRecord) => (task.dependsOn ?? []).map(key => requireTask(run, key));
  for (const task of tasks) if (task.state === "BLOCKED") task.state = "PENDING";
  // A dependency can appear later in the array. Propagate failure through the entire DAG.
  let changed: boolean;
  do {
    changed = false;
    for (const task of tasks) {
      if (task.state === "PENDING" && inputs(task).some(t => ["FAILED", "CANCELED", "BLOCKED"].includes(t.state))) {
        task.state = "BLOCKED";
        changed = true;
      }
    }
  } while (changed);
  if (!run.dispatchPaused) {
    for (const task of tasks) {
      if (task.state !== "PENDING" || !inputs(task).every(t => t.state === "SUCCESS")) continue;
      if (task.requiresApproval && !task.approved) {
        task.state = "WAITING_APPROVAL";
      } else if (running < run.maxParallel) {
        task.state = "RUNNING";
        task.startedAt = now();
        task.attempts++;
        running++;
        jobs.push(task);
      }
    }
  }
  if (tasks.every(t => ["SUCCESS", "FAILED", "CANCELED", "BLOCKED"].includes(t.state))) {
    finish(run, tasks.every(t => t.state === "SUCCESS") ? "SUCCESS" : "FAILED");
  } else if (run.dispatchPaused) run.state = "PAUSED";
  else if (running) run.state = "RUNNING";
  else if (tasks.some(t => t.state === "WAITING_APPROVAL")) run.state = "WAITING_APPROVAL";
  else run.state = "PAUSED";
  return jobs;
}

function mutate(runId: string, update: (run: AgentRun) => void | Promise<void>, retainOnFailure = false): Promise<AgentRun> {
  return locked(async runs => {
    const index = runs.findIndex(item => item.id === runId && !item.legacy);
    if (index < 0) throw new Error("Agent run not found or read-only.");
    let run = structuredClone(runs[index]);
    await update(run);
    const fallback = retainOnFailure ? structuredClone(run) : undefined;
    let jobs = dispatch(run);
    try {
      await storeAgentRun(run);
      pendingWrites.delete(run.id);
    } catch (error) {
      if (!fallback) throw error;
      // A process may already have exited, or a stop may be required immediately.
      // Retain those facts but never dispatch a new process without a durable record.
      run = fallback;
      run.dispatchPaused = true;
      jobs = dispatch(run);
      pendingWrites.add(run.id);
    }
    runs[index] = run;
    for (const task of run.tasks) if (task.state === "CANCELING") active.get(jobId(run, task))?.abort();
    for (const task of jobs) {
      const controller = new AbortController();
      active.set(jobId(run, task), controller);
      void runAttempt(run, task, controller.signal)
        .finally(() => active.delete(jobId(run, task)));
    }
    return snapshot(run);
  });
}

async function runAttempt(run: AgentRun, task: AgentTaskRecord, signal: AbortSignal): Promise<void> {
  let result: TaskResult;
  try {
    await activeProfile(task.profileId);
    if (path.relative(run.projectPath, await fs.realpath(run.projectPath))) throw new Error("Project path changed.");
    await checkProject(run.projectPath, !!task.isolated);
    signal.throwIfAborted();
    let ready = run;
    if (task.isolated) {
      const tree = await prepareWorktree(run, task);
      ready = await mutate(run.id, draft => {
        const current = requireTask(draft, task.id);
        if (current.attempts === task.attempts) Object.assign(current, tree);
      });
    }
    signal.throwIfAborted();
    result = await executeAgentTask(ready, requireTask(ready, task.id), signal);
  } catch (error) {
    const detail = error instanceof Error && !("code" in error) && !error.message.startsWith("Git command failed")
      ? error.message : "Check the profile, project and worktree status.";
    result = { exitCode: null, output: "", error: detail };
  }
  await mutate(run.id, draft => {
    const current = requireTask(draft, task.id);
    if (task.attempts !== current.attempts || !["CANCELING", "RUNNING"].includes(current.state)) return;
    current.finishedAt = now();
    if (signal.aborted || current.state === "CANCELING") {
      current.state = current.pauseRequested ? "PAUSED" : "CANCELED";
      current.pauseRequested = false;
      current.approved = false;
    } else {
      Object.assign(current, result);
      current.state = result.error ? "FAILED" : "SUCCESS";
    }
  }, true);
}

export const startAgentRun = (runId: string) => mutate(runId, run => {
  if (run.state !== "PENDING" && !run.dispatchPaused) throw new Error("Run is not waiting to start.");
  run.state = "READY";
  run.startedAt ??= now();
  run.dispatchPaused = false;
});

export const pauseAgentRun = (runId: string) => mutate(runId, run => {
  if (!run.startedAt || terminal(run) || run.state === "CANCELING") throw new Error("Run is not active.");
  run.dispatchPaused = true;
}, true);

function stopTask(task: AgentTaskRecord, pause: boolean): void {
  if (["RUNNING", "CANCELING"].includes(task.state)) {
    task.pauseRequested = pause;
    task.state = "CANCELING";
  } else {
    task.state = pause ? "PAUSED" : "CANCELED";
    task.finishedAt = pause ? null : now();
  }
}

export const cancelAgentRun = (runId: string) => mutate(runId, run => {
  if (terminal(run)) throw new Error("Run has already finished.");
  run.state = "CANCELING";
  for (const task of run.tasks) {
    if (!["FAILED", "SUCCESS", "CANCELED", "BLOCKED"].includes(task.state)) stopTask(task, false);
  }
}, true);

function resetTask(task: AgentTaskRecord) {
  if (task.archived) throw new Error("Restore the worktree first.");
  task.state = "PENDING";
  task.startedAt = task.finishedAt = null;
  task.error = null;
  task.output = "";
  task.exitCode = null;
  task.approved = false;
}

export const controlAgentTask = (runId: string, taskId: string, action: "pause" | "resume" | "cancel") => mutate(runId, run => {
  if (!run.startedAt || terminal(run) || run.state === "CANCELING") throw new Error("Run is not active.");
  const task = requireTask(run, taskId);
  if (action === "resume" && task.state === "PAUSED") resetTask(task);
  else if (["pause", "cancel"].includes(action) && ["PENDING", "RUNNING", "WAITING_APPROVAL", "PAUSED"].includes(task.state)) {
    stopTask(task, action === "pause");
  } else throw new Error("Task state has changed.");
}, action === "pause" || action === "cancel");

export const retryAgentTask = (runId: string, taskId: string) => mutate(runId, run => {
  const task = requireTask(run, taskId);
  if (run.state === "CANCELING" || !["FAILED", "CANCELED"].includes(task.state)) throw new Error("Only stopped or failed tasks can be retried.");
  resetTask(task);
  run.startedAt ??= now();
  run.finishedAt = null;
  run.state = "READY";
});

function decideTask(runId: string, taskId: string, approve: boolean) {
  return mutate(runId, run => {
    const task = requireTask(run, taskId);
    if (task.state !== "WAITING_APPROVAL") throw new Error("This task is not waiting for approval.");
    if (approve) {
      task.approved = true;
      task.state = "PENDING";
    } else {
      stopTask(task, false);
      task.error = "Rejected by the user.";
    }
  });
}

export const approveAgentTask = (runId: string, taskId: string) => decideTask(runId, taskId, true);
export const rejectAgentTask = (runId: string, taskId: string) => decideTask(runId, taskId, false);

export const manageAgentWorktree = (runId: string, taskId: string, action: "archive" | "restore") => mutate(runId, async run => {
  const task = requireTask(run, taskId);
  if (!task.worktreePath || !["SUCCESS", "FAILED", "CANCELED"].includes(task.state)) throw new Error("Finish the task before archiving.");
  if (action === "archive" && !task.archived) {
    await archiveWorktree(run, task);
    task.archived = true;
  } else if (action === "restore" && task.archived) {
    Object.assign(task, await prepareWorktree(run, task, true));
  } else throw new Error("Worktree state changed.");
}, true);

export function hasActiveAgents(): boolean {
  return active.size > 0 || !!history?.some(run => !run.legacy && !!run.startedAt && !terminal(run) && !run.dispatchPaused);
}

export async function stopActiveAgents(): Promise<void> {
  const runs = await listAgentRuns();
  for (const run of runs) {
    if (!run.legacy && run.startedAt && !terminal(run) && (!run.dispatchPaused || run.tasks.some(t => ["RUNNING", "CANCELING"].includes(t.state)))) {
      await cancelAgentRun(run.id).catch(async error => {
        const latest = await getAgentRun(run.id);
        if (!latest || !terminal(latest)) throw error;
      });
    }
  }
  const deadline = Date.now() + 15000;
  while (active.size && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 80));
  if (active.size) throw new Error("Some Agent processes are still stopping.");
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
