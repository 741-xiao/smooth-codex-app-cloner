import fs from "node:fs/promises";
import path from "node:path";
import { getAppPaths } from "./paths.js";
import { loadRegistry } from "./registry.js";
import type { ManagedProfile } from "../shared/types.js";

export function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

/** Check every existing component, including the root and junctions on Windows. */
export async function assertPlainPath(root: string, target: string): Promise<void> {
  if (!inside(root, target)) throw new Error("Path is outside the managed directory.");
  let current = path.resolve(root);
  for (const part of ["", ...path.relative(root, target).split(path.sep).filter(Boolean)]) {
    current = path.join(current, part);
    try {
      if ((await fs.lstat(current)).isSymbolicLink()) throw new Error("Symbolic links and junctions cannot be modified.");
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
  }
}

export async function activeProfile(id: string): Promise<ManagedProfile> {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("Invalid profile.");
  const profile = (await loadRegistry()).profiles.find(candidate => candidate.id === id && candidate.status === "active");
  if (!profile) throw new Error("An active managed profile is required.");
  const root = getAppPaths().defaultProfileRoot;
  const home = path.join(root, id, "codex-home");
  if (path.relative(home, profile.paths.codexHome)) throw new Error("Unmanaged Codex home.");
  await assertPlainPath(root, home);
  if (!(await fs.stat(home)).isDirectory()) throw new Error("Managed profile directory is missing.");
  return profile;
}

export async function readOptionalText(file: string, limit = 2 * 1024 * 1024): Promise<string | null> {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > limit) throw new Error("Expected a regular file within the size limit.");
    const data = await fs.readFile(file);
    const text = data.toString("utf8");
    if (!Buffer.from(text).equals(data)) throw new Error("The file must be valid UTF-8.");
    return text;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}
