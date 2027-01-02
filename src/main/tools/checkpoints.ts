import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { atomicWrite } from "../fs-utils.js";
import { decryptLocal, encryptLocal } from "../secrets.js";
import { activeProfile, assertPlainPath, isMissing, readOptionalText } from "../managed-paths.js";
import { mergeManagedConfig } from "../codex-config.js";
import { component, toolStorage } from "./schema.js";
import { readSkillTree, stageSkill, type SkillTree } from "./skill.js";
import type { ToolCheckpoint } from "../../shared/types.js";

const identifier = z.uuid();
const receipt = z.strictObject({
  id: identifier, previous: identifier.nullable(), createdAt: z.string(), keys: z.array(z.string()),
  state: z.enum(["prepared", "applied", "restoring"]),
  config: z.strictObject({ before: z.string().nullable(), after: z.string() }).nullable(),
  trees: z.array(z.strictObject({ folder: component, before: z.string().nullable(), after: z.string() }))
});
type Receipt = z.infer<typeof receipt>;
export interface SkillWrite { folder: string; incoming: SkillTree; original?: SkillTree }

const rootFor = (home: string) => path.join(toolStorage(home), "changes");
const directoryFor = (home: string, id: string) => path.join(rootFor(home), identifier.parse(id));
const contextFor = (home: string, id: string) => `smooth:tools:${path.basename(path.dirname(home))}:${id}`;

async function readHead(home: string): Promise<Receipt | undefined> {
  const root = rootFor(home);
  await assertPlainPath(path.dirname(home), root);
  const head = await readOptionalText(path.join(root, "head"), 80);
  if (head === null || head === "-") return;
  try {
    const dir = directoryFor(home, head);
    await assertPlainPath(root, dir);
    const data = await readOptionalText(path.join(dir, "checkpoint.enc"), 32 * 1024 * 1024);
    if (!data) throw new Error();
    const saved = receipt.parse(JSON.parse(await decryptLocal(JSON.parse(data), contextFor(home, head))));
    if (saved.id !== head) throw new Error();
    return saved;
  } catch {
    throw new Error("Cannot verify the last tool checkpoint. All backups were preserved.");
  }
}

async function persist(home: string, saved: Receipt): Promise<void> {
  const encrypted = await encryptLocal(JSON.stringify(saved), contextFor(home, saved.id));
  await atomicWrite(path.join(directoryFor(home, saved.id), "checkpoint.enc"), JSON.stringify(encrypted));
}

function describe(saved: Receipt): ToolCheckpoint {
  const { id, createdAt, keys, state } = saved;
  return { id, createdAt, keys, interrupted: state !== "applied" };
}

export async function latestCheckpoint(home: string): Promise<ToolCheckpoint | undefined> {
  const saved = await readHead(home);
  return saved && describe(saved);
}

async function treeHash(home: string, dir: string): Promise<string | null> {
  await assertPlainPath(path.dirname(home), dir);
  try {
    await fs.lstat(dir);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  return (await readSkillTree(dir)).hash;
}

const changed = () => new Error("Files changed since preview or backup. Existing files and backups have been preserved.");

/** A write-ahead receipt makes every intermediate rename recoverable after a crash. */
export async function commitTools(
  home: string, keys: string[], before: string | null, after: string, writes: SkillWrite[]
): Promise<ToolCheckpoint> {
  const current = await readHead(home);
  if (current && current.state !== "applied") throw new Error("Restore the interrupted operation first.");
  const id = randomUUID();
  const dir = directoryFor(home, id);
  const configPath = path.join(home, "config.toml");
  const saved: Receipt = {
    id, previous: current?.id ?? null, createdAt: new Date().toISOString(), keys, state: "prepared",
    config: (before ?? "") === after ? null : { before, after },
    trees: writes.map(({ folder, incoming, original }) => ({ folder, before: original?.hash ?? null, after: incoming.hash }))
  };
  await assertPlainPath(path.dirname(home), dir);
  await fs.mkdir(rootFor(home), { recursive: true, mode: 0o700 });
  await fs.mkdir(dir, { mode: 0o700 });
  await fs.mkdir(path.join(dir, "before"));
  await fs.mkdir(path.join(dir, "removed"));
  for (const { folder, incoming } of writes) await stageSkill(incoming, path.join(dir, "staged", folder));
  await assertPlainPath(path.dirname(home), path.join(home, "skills"));
  if (writes.length) await fs.mkdir(path.join(home, "skills"), { recursive: true });
  for (const item of saved.trees) {
    if (await treeHash(home, path.join(home, "skills", item.folder)) !== item.before) throw changed();
  }
  if (await readOptionalText(configPath) !== before) throw changed();
  await persist(home, saved);
  await atomicWrite(path.join(rootFor(home), "head"), id);
  try {
    for (const item of saved.trees) {
      const target = path.join(home, "skills", item.folder);
      if (await treeHash(home, target) !== item.before) throw changed();
      if (item.before) await fs.rename(target, path.join(dir, "before", item.folder));
      await fs.rename(path.join(dir, "staged", item.folder), target);
    }
    if (saved.config) {
      if (await readOptionalText(configPath) !== before) throw changed();
      await atomicWrite(configPath, after);
    }
    saved.state = "applied";
    await persist(home, saved);
    return describe(saved);
  } catch (error) {
    try {
      await undoCheckpoint(home, id);
    } catch {
      throw new Error("Interrupted operation. Changes and backups are preserved. Check the files before restoring.");
    }
    throw error;
  }
}

export async function undoCheckpoint(home: string, id: string): Promise<void> {
  const saved = await readHead(home);
  if (!saved || saved.id !== id) throw new Error("The selected checkpoint is no longer current.");
  const dir = directoryFor(home, id);
  const configPath = path.join(home, "config.toml");
  let original = saved.config?.before;
  const current = await readOptionalText(configPath);
  const partial = saved.state !== "applied";
  if (saved.config && !(partial && current === original) && current !== saved.config.after) {
    // Accept only a byte-for-byte replay of the launcher's own config rewrite.
    const profile = await activeProfile(path.basename(path.dirname(home)));
    original = mergeManagedConfig(saved.config.before ?? "", profile);
    if (!(partial && current === original) && current !== mergeManagedConfig(saved.config.after, profile)) throw changed();
  }
  await assertPlainPath(dir, path.join(dir, "removed"));
  const jobs = [];
  // Validate the entire change set before moving even one file back.
  for (const item of saved.trees) {
    const target = path.join(home, "skills", item.folder);
    const backup = path.join(dir, "before", item.folder);
    const hash = await treeHash(home, target);
    if (partial && hash === item.before) continue;
    if (hash !== item.after && !(partial && hash === null)) throw changed();
    if (item.before && await treeHash(home, backup) !== item.before) throw changed();
    jobs.push({ target, backup, hash, item });
  }
  saved.state = "restoring";
  await persist(home, saved);
  for (const { target, backup, hash, item } of jobs) {
    if (await treeHash(home, target) !== hash) throw changed();
    if (hash) await fs.rename(target, path.join(dir, "removed", item.folder));
    if (item.before) await fs.rename(backup, target);
  }
  if (original !== undefined && original !== current) {
    if (await readOptionalText(configPath) !== current) throw changed();
    if (original === null) await fs.rename(configPath, path.join(dir, "removed", "config.toml"));
    else await atomicWrite(configPath, original);
  }
  await atomicWrite(path.join(rootFor(home), "head"), saved.previous ?? "-");
}
