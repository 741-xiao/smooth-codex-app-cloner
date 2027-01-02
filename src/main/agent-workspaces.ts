import path from "node:path";
import { getAppPaths, getDefaultCodexHome } from "./paths.js";
import { assertPlainPath, inside } from "./managed-paths.js";
import { createWorktree, listWorktrees, removeWorktree, repositoryHead } from "./worktree-service.js";
import type { AgentRun, AgentTaskRecord } from "../shared/types.js";

export async function checkProject(project: string, isolated: boolean) {
  const { root, hash } = await repositoryHead(project).catch(() => {
    throw new Error("Select a Git repository with at least one commit.");
  });
  if (isolated && path.relative(root, project)) throw new Error("Select the repository root for isolated tasks.");
  const { appDataDir, defaultProfileRoot, defaultUserDataRoot } = getAppPaths();
  const privateRoots = [appDataDir, defaultProfileRoot, defaultUserDataRoot, getDefaultCodexHome(),
    path.join(path.dirname(getDefaultCodexHome()), ".agents")];
  if (privateRoots.some(dir => inside(root, dir) || inside(dir, root))) {
    throw new Error("Choose a project outside the Codex and profile data directories.");
  }
  return hash;
}

async function locateTree(run: AgentRun, task: AgentTaskRecord) {
  const position = run.tasks.findIndex(item => item.id === task.id) + 1;
  if (!position || !task.isolated || !run.baseCommit || !/^run-[a-f\d-]{36}$/.test(run.id)) {
    throw new Error("Invalid worktree owner.");
  }
  const root = getAppPaths().appDataDir;
  const worktreePath = path.join(root, "agent-worktrees", run.id.slice(4), String(position));
  const branch = `smooth/${run.id.slice(4)}/${position}`;
  await assertPlainPath(root, worktreePath);
  if ((task.worktreePath && path.relative(worktreePath, task.worktreePath)) ||
    (task.worktreeBranch && task.worktreeBranch !== branch)) throw new Error("Worktree ownership changed.");
  const match = (await listWorktrees(run.projectPath)).find(item => !path.relative(item.path, worktreePath));
  if (match && (match.branch !== branch || match.locked || match.prunable)) throw new Error("Worktree branch or lock changed.");
  return { worktreePath, branch, match };
}

export async function prepareWorktree(run: AgentRun, task: AgentTaskRecord, restore = false) {
  const { worktreePath, branch, match } = await locateTree(run, task);
  if (!match) {
    if (task.worktreePath && !restore) throw new Error("The original worktree is unavailable. Restore it first.");
    await createWorktree({
      repositoryPath: run.projectPath, worktreePath, branch, createBranch: !restore, startPoint: run.baseCommit
    });
  }
  return { worktreePath, worktreeBranch: branch, archived: false };
}

export async function archiveWorktree(run: AgentRun, task: AgentTaskRecord) {
  const { worktreePath, match } = await locateTree(run, task);
  if (!match) throw new Error("The task worktree is not registered.");
  // Never force removal. Keep the branch, refuse uncommitted, untracked and ignored files.
  await removeWorktree({ repositoryPath: run.projectPath, worktreePath }, true);
}
