import path from "node:path";
import fs from "node:fs/promises";
import { load, JSON_SCHEMA } from "js-yaml";
import type { ToolCheck, ToolEntry } from "../../shared/types.js";
import { assertPlainPath, readOptionalText } from "../managed-paths.js";
import { record, skillEnabled, type ToolConfig } from "./config.js";
import { component, digest, serverName } from "./schema.js";

export interface SkillTree {
  directory: string;
  files: Map<string, string>;
  hash: string;
}

export async function readSkillTree(directory: string): Promise<SkillTree> {
  const files = new Map<string, string>();
  let bytes = 0;
  let count = 0;
  await assertPlainPath(directory, directory);
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 24) throw new Error("Skill directory is too deep.");
    for (const name of (await fs.readdir(dir)).sort()) {
      if (++count > 2048) throw new Error("Skill exceeds 2,048 entries.");
      if (/^(?:\.git|node_modules|\.env(?:\..*)?|auth\.json|\.npmrc|\.pypirc|credentials(?:\.json)?|secrets?(?:\..*)?|id_(?:rsa|ed25519)|.*\.(?:pem|pfx|key))$/i.test(name)) {
        throw new Error("Skill contains local dependencies, repository metadata or private files.");
      }
      const file = path.join(dir, name);
      const stat = await fs.lstat(file);
      if (stat.isDirectory()) {
        await walk(file, depth + 1);
      } else {
        if (!stat.isFile() || stat.nlink > 1) throw new Error("Linked or non-regular files cannot be copied.");
        bytes += stat.size;
        if (bytes > 64 * 1024 * 1024) throw new Error("Skill exceeds 64 MiB.");
        const data = await fs.readFile(file);
        if (/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{30,}|gh[pousr]_[a-zA-Z0-9]{30,})\b/.test(data.toString("utf8"))) {
          throw new Error("Potential credential found in Skill. Remove it before copying.");
        }
        files.set(path.relative(directory, file), digest(data) + ":" + (stat.mode & 0o111));
      }
    }
  }
  await walk(directory, 0);
  return { directory, files, hash: digest(JSON.stringify([...files])) };
}

export async function stageSkill(tree: SkillTree, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true, mode: 0o700 });
  for (const name of tree.files.keys()) {
    const from = path.join(tree.directory, name);
    const to = path.join(dest, name);
    await assertPlainPath(tree.directory, from);
    await fs.mkdir(path.dirname(to), { recursive: true, mode: 0o700 });
    await fs.copyFile(from, to, fs.constants.COPYFILE_EXCL);
  }
  if ((await readSkillTree(dest)).hash !== tree.hash) throw new Error("Skill changed while being copied.");
}

function yaml(text: string) {
  return record(load(text, { schema: JSON_SCHEMA }));
}

function skillFields(text: string) {
  const header = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!header) return {};
  try { return yaml(header[1]); } catch { return {}; }
}

export async function inspectSkill(directory: string, config: ToolConfig, folder = path.basename(directory)):
Promise<{ entry: ToolEntry; tree?: SkillTree } | null> {
  await assertPlainPath(directory, directory);
  const file = path.join(directory, "SKILL.md");
  const content = await readOptionalText(file, 1024 * 1024);
  if (content === null) return null;
  const front = skillFields(content);
  const name = typeof front.name === "string" ? front.name.trim() : "";
  const description = typeof front.description === "string" ? front.description.trim() : "";
  const version = front.version ?? record(front.metadata).version;
  const valid = !!name && name.length <= 100 && !!description;
  const checks: ToolCheck[] = [{ label: "SKILL.md · name / description", status: valid ? "ok" : "missing" }];
  let blockedReason = !valid ? "SKILL.md needs YAML name and description." :
    !component.safeParse(folder).success ? "Unsupported Skill directory name." : undefined;
  let tree: SkillTree | undefined;
  try {
    tree = await readSkillTree(directory);
  } catch (error) {
    blockedReason = error instanceof Error && !("code" in error) ? error.message : "Unreadable Skill directory.";
  }
  try {
    const metadataFile = path.join(directory, "agents", "openai.yaml");
    await assertPlainPath(directory, metadataFile);
    const metadata = await readOptionalText(metadataFile, 256 * 1024);
    if (metadata) {
      const tools = record(yaml(metadata).dependencies).tools;
      if (Array.isArray(tools)) {
        for (const raw of tools.slice(0, 100)) {
          const tool = record(raw);
          if (tool.type !== "mcp" || !serverName.safeParse(tool.value).success) continue;
          const server = String(tool.value);
          checks.push({ label: `MCP · ${server}`, status: Object.hasOwn(config.servers, server) &&
            record(config.servers[server]).enabled !== false ? "ok" : "missing" });
        }
      }
    }
  } catch {
    checks.push({ label: "agents/openai.yaml", status: "unknown" });
  }
  return {
    tree,
    entry: {
      key: "skill:" + folder, kind: "skill", name: (name || folder).slice(0, 100),
      description: description.slice(0, 380), path: file, enabled: skillEnabled(config, file, name || folder),
      version: typeof version === "string" || typeof version === "number" ? String(version).slice(0, 60) : undefined,
      fields: tree ? [`${tree.files.size} files`] : [], checks, blockedReason,
      digest: tree?.hash ?? digest(content)
    }
  };
}
