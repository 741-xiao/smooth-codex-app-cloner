import path from "node:path";
import fs from "node:fs/promises";
import { getAppPaths } from "./paths.js";
import { decryptLocal, encryptLocal } from "./secrets.js";
import { assertPlainPath, isMissing, readOptionalText } from "./managed-paths.js";
import { atomicWrite } from "./fs-utils.js";
import type { AgentRun } from "../shared/types.js";

const historyRoot = () => path.join(getAppPaths().appDataDir, "agent-runs");
const runName = /^run-[a-f\d-]{36}$/;

export async function storeAgentRun(run: AgentRun): Promise<void> {
  if (!runName.test(run.id) || run.legacy) throw new Error("Read-only history.");
  const root = historyRoot();
  await assertPlainPath(getAppPaths().appDataDir, root);
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  const data = await encryptLocal(JSON.stringify(run), "smooth:agent:" + run.id);
  await atomicWrite(path.join(root, run.id + ".enc"), JSON.stringify(data));
}

function recoverInterrupted(run: AgentRun): boolean {
  if (!["READY", "RUNNING", "WAITING_APPROVAL", "PAUSED", "CANCELING"].includes(run.state)) return false;
  let interrupted = false;
  for (const task of run.tasks) {
    if (task.state === "RUNNING" || task.state === "CANCELING") {
      task.state = run.state === "CANCELING" ? "CANCELED" : "FAILED";
      task.error = "Interrupted. Inspect your worktree and running processes before retrying.";
      task.finishedAt = new Date().toISOString();
      task.pauseRequested = false;
      interrupted = true;
    }
  }
  if (run.state === "CANCELING") {
    run.state = "CANCELED";
    run.finishedAt = new Date().toISOString();
  } else if (interrupted && !run.tasks.some(task => ["PENDING", "WAITING_APPROVAL", "PAUSED"].includes(task.state))) {
    run.state = "FAILED";
    run.finishedAt = new Date().toISOString();
  } else {
    run.state = "PAUSED";
    run.dispatchPaused = true;
  }
  return true;
}

/** Keep the pre-upgrade JSON untouched. It can contain command lines and raw event streams. */
async function legacySummaries(): Promise<AgentRun[]> {
  const file = path.join(getAppPaths().appDataDir, "agent-runs.json");
  try {
    const old: unknown = JSON.parse(await readOptionalText(file, 64 * 1024 * 1024) ?? "[]");
    if (!Array.isArray(old)) return [];
    return old.flatMap((item, i): AgentRun[] => {
      if (!item || typeof item.name !== "string" || typeof item.createdAt !== "string") return [];
      return [{
        id: `legacy-${i}`, name: item.name, createdAt: item.createdAt, startedAt: null, finishedAt: null,
        state: ["SUCCESS", "FAILED", "CANCELED"].includes(item.state) ? item.state : "PAUSED",
        legacy: true, tasks: [], maxParallel: 1, projectPath: typeof item.projectPath === "string" ? item.projectPath : ""
      }];
    });
  } catch { return []; }
}

export async function loadAgentRuns(): Promise<AgentRun[]> {
  const root = historyRoot();
  await assertPlainPath(getAppPaths().appDataDir, root);
  const files = await fs.readdir(root).catch(error => {
    if (isMissing(error)) return [];
    throw error;
  });
  const runs = await legacySummaries();
  for (const file of files) {
    const id = path.basename(file, ".enc");
    if (id + ".enc" !== file || !runName.test(id)) continue;
    try {
      const source = await readOptionalText(path.join(root, file), 64 * 1024 * 1024);
      if (!source) throw new Error();
      const run: AgentRun = JSON.parse(await decryptLocal(JSON.parse(source), "smooth:agent:" + id));
      if (run.id !== id) throw new Error();
      if (recoverInterrupted(run)) await storeAgentRun(run);
      runs.push(run);
    } catch {
      throw new Error("Could not read encrypted Agent history. The original records are preserved.");
    }
  }
  return runs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
