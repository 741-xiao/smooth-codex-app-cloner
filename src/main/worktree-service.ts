import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getAppPaths } from "./paths.js";
import { inside } from "./managed-paths.js";
import type { CommitWorktreeInput, CreateWorktreeInput, MergeWorktreeInput, RemoveWorktreeInput, WorktreeDiffInput, WorktreeInfo } from "../shared/types.js";

const execFileAsync = promisify(execFile);

export async function repositoryHead(repositoryPath: string): Promise<{ root: string; hash: string }> {
  const directory = await ensureRepository(repositoryPath);
  const root = path.resolve((await runGit(["-C", directory, "rev-parse", "--show-toplevel"])).trimEnd());
  const hash = (await runGit(["-C", root, "rev-parse", "--verify", "HEAD^{commit}"])).trim();
  return { root, hash };
}

export async function listWorktrees(repositoryPath: string): Promise<WorktreeInfo[]> {
  const root = await ensureRepository(repositoryPath);
  const { stdout } = await execFileAsync("git", ["-C", root, "worktree", "list", "--porcelain", "-z"], { maxBuffer: 1024 * 1024 * 4 });
  return parseWorktreeList(stdout);
}

export async function createWorktree(input: CreateWorktreeInput): Promise<WorktreeInfo> {
  const root = await ensureRepository(input.repositoryPath);
  const target = path.resolve(input.worktreePath);
  const branch = input.branch.trim();
  if (!branch || branch.startsWith("-") || /[\0\r\n]/.test(branch)) {
    throw new Error("A valid Git branch is required.");
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  const args = ["-C", root, "worktree", "add"];
  if (input.createBranch) {
    if (input.startPoint?.trim().startsWith("-")) throw new Error("Invalid Git starting point.");
    args.push("-b", branch, target, input.startPoint?.trim() || "HEAD");
  } else {
    args.push(target, branch);
  }
  await runGit(args);
  const trees = await listWorktrees(root);
  const result = trees.find((item) => samePath(item.path, target));
  if (!result) throw new Error("Git created the worktree but it could not be found afterward.");
  return result;
}

export async function removeWorktree(input: RemoveWorktreeInput, protectIgnored = false): Promise<{ ok: true }> {
  const root = await ensureRepository(input.repositoryPath);
  const target = path.resolve(input.worktreePath);
  if (!protectIgnored && inside(path.join(getAppPaths().appDataDir, "agent-worktrees"), target)) {
    throw new Error("Use the owning Agent task to archive this worktree.");
  }
  const trees = await listWorktrees(root);
  const match = trees.find((item) => samePath(item.path, target));
  if (!match) throw new Error(`Worktree is not registered: ${target}`);
  if (!input.force) {
    const status = await runGit(["-C", target, "status", "--porcelain", "--untracked-files=all", ...(protectIgnored ? ["--ignored"] : [])]);
    if (status.trim()) throw new Error("Worktree has uncommitted changes. Review or commit them before removal.");
  }
  await runGit(["-C", root, "worktree", "remove", ...(input.force ? ["--force"] : []), target]);
  return { ok: true };
}

export async function getWorktreeDiff(input: WorktreeDiffInput): Promise<string> {
  const root = await ensureRepository(input.worktreePath);
  const args = ["-C", root, "diff"];
  if (input.staged) args.push("--cached");
  const { stdout } = await execFileAsync("git", args, { maxBuffer: 1024 * 1024 * 8 });
  if (input.staged) return stdout;
  const status = await runGit(["-C", root, "status", "--porcelain"]);
  const untracked = status.split(/\r?\n/).filter((line) => line.startsWith("?? ")).map((line) => `Untracked: ${line.slice(3)}`);
  return [stdout.trimEnd(), ...untracked].filter(Boolean).join("\n") + (stdout || untracked.length ? "\n" : "");
}

export async function commitWorktree(input: CommitWorktreeInput): Promise<{ hash: string }> {
  const root = await ensureRepository(input.worktreePath);
  const message = input.message.trim();
  if (!message || message.length > 500) throw new Error("A commit message is required.");
  await runGit(["-C", root, "add", "--all"]);
  await runGit(["-C", root, "commit", "-m", message]);
  const hash = (await runGit(["-C", root, "rev-parse", "HEAD"])).trim();
  return { hash };
}

export async function mergeWorktree(input: MergeWorktreeInput): Promise<{ hash: string }> {
  const root = await ensureRepository(input.repositoryPath);
  const status = await runGit(["-C", root, "status", "--porcelain"]);
  if (status.trim()) throw new Error("The destination repository has uncommitted changes.");
  const branch = input.branch.trim();
  if (!branch || branch.startsWith("-")) throw new Error("A valid branch is required.");
  await runGit(["-C", root, "merge", "--no-ff", branch, ...(input.message ? ["-m", input.message.trim()] : [])]);
  return { hash: (await runGit(["-C", root, "rev-parse", "HEAD"])).trim() };
}

async function ensureRepository(candidate: string): Promise<string> {
  const root = path.resolve(candidate);
  const stat = await fs.stat(root).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`Git directory not found: ${root}`);
  await runGit(["-C", root, "rev-parse", "--show-toplevel"]);
  return root;
}

async function runGit(args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", args, { maxBuffer: 1024 * 1024 * 8 });
    return stdout;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Git command failed: ${detail}`);
  }
}

function parseWorktreeList(raw: string): WorktreeInfo[] {
  const records = raw.split("\0\0").map((block) => block.split("\0").filter(Boolean));
  return records.flatMap((lines) => {
    const values = new Map(lines.map((line) => {
      const index = line.indexOf(" ");
      return index === -1 ? [line, ""] : [line.slice(0, index), line.slice(index + 1)];
    }));
    const treePath = values.get("worktree");
    const head = values.get("HEAD");
    if (!treePath || !head) return [];
    return [{
      path: treePath,
      head,
      branch: values.get("branch")?.replace(/^refs\/heads\//, "") || null,
      detached: values.has("detached"),
      locked: values.has("locked"),
      prunable: values.has("prunable")
    }];
  });
}

function samePath(left: string, right: string): boolean {
  return !path.relative(left, right);
}
