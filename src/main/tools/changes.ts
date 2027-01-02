import path from "node:path";
import { lstat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { withConfigLock } from "../fs-utils.js";
import { activeProfile, inside } from "../managed-paths.js";
import type { McpDefinition, ToolChangeRequest, ToolCheckpoint, ToolEntry, ToolPreview } from "../../shared/types.js";
import { readToolConfig, record, setServer, setSkillEnabled } from "./config.js";
import { checkDefinition, describeServer, serverValues } from "./mcp.js";
import { commitTools, latestCheckpoint, undoCheckpoint, type SkillWrite } from "./checkpoints.js";
import { scanSource, type Scan } from "./inventory.js";
import { installPackage } from "./npm.js";
import { component, digest, requestSchema } from "./schema.js";
import { inspectSkill, type SkillTree } from "./skill.js";

interface Step { entry: ToolEntry; before?: ToolEntry; tree?: SkillTree; definition?: McpDefinition }
interface Pending { request: ToolChangeRequest; fingerprint: string; expires: number; preview: ToolPreview }
const pending = new Map<string, Pending>();
const expired = () => new Error("Preview expired or changed. Review the new preview before applying.");

function describe(entry?: ToolEntry): string {
  if (!entry) return "—";
  return [entry.kind === "skill" ? entry.name : entry.description, entry.kind === "skill" && entry.version,
    entry.enabled ? "ON" : "OFF", entry.digest.slice(0, 10)].filter(Boolean).join(" · ");
}

function compareFiles(original: SkillTree | undefined, incoming: SkillTree) {
  const files = { added: 0, changed: 0, removed: 0 };
  const fileChanges: NonNullable<ToolPreview["items"][number]["fileChanges"]> = [];
  function add(action: keyof typeof files, file: string) {
    files[action]++;
    if (fileChanges.length < 80) fileChanges.push({ action, path: file });
  }
  // Show removals first so they cannot be buried under hundreds of additions.
  if (original) for (const file of original.files.keys()) if (!incoming.files.has(file)) add("removed", file);
  for (const [file, hash] of incoming.files) {
    if (!original?.files.has(file)) add("added", file);
    else if (original.files.get(file) !== hash) add("changed", file);
  }
  return { files, fileChanges };
}

async function gather(request: ToolChangeRequest, target: Scan): Promise<Step[]> {
  const { change, profileId } = request;
  switch (change.kind) {
    case "toggle": {
      const before = target.entries.get(change.key);
      if (!before || before.toggleBlocked) throw new Error("This switch is unavailable.");
      return [{ before, entry: { ...before, enabled: change.enabled } }];
    }
    case "skill": {
      const before = change.replaceKey ? target.entries.get(change.replaceKey) : undefined;
      if (change.replaceKey && before?.kind !== "skill") throw new Error("Select an installed Skill to update.");
      const folder = component.safeParse(before?.key.slice(6) ?? path.basename(change.directory));
      if (!folder.success) throw new Error("Unsupported Skill folder name.");
      if (inside(change.directory, target.home)) throw new Error("Choose a standalone Skill directory.");
      const skill = await inspectSkill(change.directory, target.config, folder.data);
      if (!skill) throw new Error("Select the directory containing SKILL.md.");
      if (skill.entry.blockedReason) throw new Error(skill.entry.blockedReason);
      if (before && before.name !== skill.entry.name && !before.blockedReason) throw new Error("Skill names differ.");
      if (!before && target.entries.has(skill.entry.key)) throw new Error("Skill already installed. Choose Update.");
      return [{ before, entry: { ...skill.entry, enabled: before?.enabled ?? true }, tree: skill.tree }];
    }
    case "mcp": {
      const key = "mcp:" + change.name;
      const before = target.entries.get(key);
      if (!!before !== change.replace) throw new Error("MCP state changed. Refresh and select Install or Update.");
      const def = change.definition;
      return [{ before, definition: def, entry: {
        key, kind: "mcp", name: change.name, description: describeServer(def), enabled: before?.enabled ?? true,
        fields: [], checks: await checkDefinition(def), digest: digest(JSON.stringify(def))
      } }];
    }
    case "sync": {
      if (change.source.kind === "profile" && change.source.profileId === profileId) throw new Error("Choose another source.");
      if (new Set(change.keys).size !== change.keys.length) throw new Error("Duplicate selection.");
      const source = await scanSource(change.source, new Set(change.keys));
      return change.keys.map(key => {
        const entry = source.entries.get(key);
        if (!entry || entry.blockedReason) throw new Error(`Cannot sync ${key}. Review source restrictions.`);
        if (entry.definition?.transport === "stdio" && [entry.definition.command, ...entry.definition.args]
          .some(arg => path.isAbsolute(arg) && inside(source.source.kind === "profile" ? path.dirname(source.home) : source.home, arg))) {
          throw new Error("MCP refers to files inside its source profile. Install them on the target first.");
        }
        return { before: target.entries.get(key), entry, tree: source.trees.get(key), definition: entry.definition };
      });
    }
  }
}

async function plan(request: ToolChangeRequest, id: string) {
  const { change, profileId } = request;
  const filter = change.kind === "toggle" ? [change.key] : change.kind === "sync" ? change.keys :
    change.kind === "skill" ? [change.replaceKey ?? "skill:" + path.basename(change.directory)] : ["mcp:" + change.name];
  const target = await scanSource({ kind: "profile", profileId }, new Set(filter));
  const current = await latestCheckpoint(target.home);
  if (current?.interrupted) throw new Error("Restore the interrupted change first.");
  const proposed = await gather(request, target);
  const steps: Step[] = [];
  const writes: SkillWrite[] = [];
  const preview: ToolPreview = { id, profileId, items: [], packages: [] };
  const enabledServers = new Set(Object.entries(target.config.servers)
    .filter(([, value]) => record(value).enabled !== false).map(([name]) => name));
  for (const { entry } of proposed) {
    if (entry.kind === "mcp") {
      if (entry.enabled) enabledServers.add(entry.name);
      else enabledServers.delete(entry.name);
    }
  }
  for (const step of proposed) {
    const { entry, before, definition, tree } = step;
    if (change.kind !== "toggle" && before?.blockedReason) throw new Error(before.blockedReason);
    const replace = before?.digest !== entry.digest;
    if (!replace && entry.enabled === before?.enabled) continue;
    const key = entry.key;
    const item: ToolPreview["items"][number] = {
      key, action: !before ? "install" : replace ? "update" : entry.enabled ? "enable" : "disable",
      before: describe(before), after: describe(entry), previousMcp: before?.definition,
      nextMcp: definition ?? entry.definition, skillSource: tree?.directory,
      checks: entry.checks.map(check => check.label.startsWith("MCP · ") ?
        { ...check, status: enabledServers.has(check.label.slice(6)) ? "ok" : "missing" } : check)
    };
    if (replace && entry.kind === "skill") {
      if (!tree || !component.safeParse(key.slice(6)).success) throw new Error("Skill is not transferable.");
      const original = target.trees.get(key);
      if (before && !original) throw new Error("Cannot back up the destination Skill.");
      const folder = key.slice(6);
      if (!before) {
        const exists = await lstat(path.join(target.skills, folder)).then(() => true, error => {
          if (error.code === "ENOENT") return false;
          throw error;
        });
        if (exists) throw new Error("Another directory already occupies this Skill path.");
      }
      Object.assign(item, compareFiles(original, tree));
      writes.push({ folder, incoming: tree, original });
    }
    if (replace && entry.kind === "mcp") {
      if (!definition) throw new Error("Missing MCP settings.");
      if (definition.transport === "npm") preview.packages.push(`${definition.package}@${definition.version}`);
    }
    if (!replace) step.definition = undefined;
    steps.push(step);
    preview.items.push(item);
  }
  if (!steps.length) throw new Error("No changes. The selected entries are already identical.");
  const fingerprint = digest(JSON.stringify([target.home, target.content, current?.id, preview,
    steps.map(({ entry, before }) => [entry.digest, before?.digest, entry.name, entry.enabled])]));
  return { preview, fingerprint, target, steps, writes };
}

export async function previewToolChange(input: ToolChangeRequest): Promise<ToolPreview> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) throw new Error("Invalid settings. Use an exact npm version, public URL and environment variable names only. Do not include credentials.");
  const id = randomUUID();
  const { preview, fingerprint } = await plan(parsed.data, id);
  for (const [key, value] of pending) if (value.expires < Date.now() || pending.size >= 64) pending.delete(key);
  pending.set(id, { request: parsed.data, fingerprint, expires: Date.now() + 5 * 60_000, preview });
  return structuredClone(preview);
}

export async function applyToolChange(id: string, confirm: (p: ToolPreview) => Promise<void>): Promise<ToolCheckpoint> {
  const token = pending.get(id);
  pending.delete(id);
  if (!token || token.expires < Date.now()) throw expired();
  await confirm(structuredClone(token.preview));
  const { profileId } = token.request;
  return withConfigLock(profileId, async () => {
    const { target, fingerprint, steps, writes } = await plan(token.request, id);
    if (token.expires < Date.now() || token.fingerprint !== fingerprint) throw expired();
    let output = target.content ?? "";
    for (const { entry, definition } of steps) {
      if (entry.kind === "skill") {
        const file = path.join(target.skills, entry.key.slice(6), "SKILL.md");
        output = setSkillEnabled(output, file, entry.name, entry.enabled);
      } else {
        const def = definition?.transport === "npm" ? await installPackage(target.home, definition) : definition;
        output = setServer(output, entry.name, def ? serverValues(def, entry.enabled) : { enabled: entry.enabled });
      }
    }
    readToolConfig(output);
    if (Buffer.byteLength(output) > 2 * 1024 * 1024) throw new Error("config.toml exceeds 2 MiB.");
    await activeProfile(profileId);
    return commitTools(target.home, steps.map(step => step.entry.key), target.content, output, writes);
  });
}

export async function restoreToolChange(profileId: string, id: string, confirm: (checkpoint: ToolCheckpoint) => Promise<void>): Promise<void> {
  const { paths } = await activeProfile(profileId);
  const checkpoint = await latestCheckpoint(paths.codexHome);
  if (!checkpoint || checkpoint.id !== id) throw expired();
  await confirm(checkpoint);
  await withConfigLock(profileId, async () => undoCheckpoint((await activeProfile(profileId)).paths.codexHome, id));
}
