import fs from "node:fs/promises";
import path from "node:path";
import { getDefaultCodexHome } from "../paths.js";
import { activeProfile, assertPlainPath, isMissing, readOptionalText } from "../managed-paths.js";
import { readToolConfig } from "./config.js";
import { inspectSkill, type SkillTree } from "./skill.js";
import { inspectServer } from "./mcp.js";
import { sourceSchema } from "./schema.js";
import type { ToolEntry, ToolSource } from "../../shared/types.js";

export async function scanSource(input: ToolSource, filter?: Set<string>) {
  const validated = sourceSchema.safeParse(input);
  if (!validated.success) throw new Error("Unknown tool source.");
  const source = validated.data;
  const home = source.kind === "profile" ? (await activeProfile(source.profileId)).paths.codexHome :
    source.kind === "shared" ? path.join(path.dirname(getDefaultCodexHome()), ".agents") : getDefaultCodexHome();
  const skills = path.join(home, "skills");
  const configPath = path.join(home, "config.toml");
  await assertPlainPath(home, skills);
  const content = source.kind === "shared" ? null : await readOptionalText(configPath);
  const config = readToolConfig(content ?? "");
  const entries = new Map<string, ToolEntry>();
  const trees = new Map<string, SkillTree>();
  const warnings: string[] = [];
  const folders = await fs.readdir(skills, { withFileTypes: true }).catch(error => {
    if (isMissing(error)) return [];
    throw error;
  });
  for (const folder of folders) {
    if (folder.name.startsWith(".") || filter && !filter.has("skill:" + folder.name)) continue;
    if (folder.isSymbolicLink()) {
      warnings.push(`${folder.name} · skipped linked directory`);
      continue;
    }
    if (!folder.isDirectory()) continue;
    try {
      const item = await inspectSkill(path.join(skills, folder.name), config);
      if (!item) continue;
      entries.set(item.entry.key, item.entry);
      if (item.tree) trees.set(item.entry.key, item.tree);
    } catch {
      warnings.push(`${folder.name} · could not read SKILL.md`);
    }
  }
  for (const name of Object.keys(config.servers)) {
    if (filter && !filter.has("mcp:" + name)) continue;
    const entry = await inspectServer(config, name, home);
    entries.set(entry.key, entry);
  }
  return { source, home, skills, config, configPath, content, entries, trees, warnings };
}
export type Scan = Awaited<ReturnType<typeof scanSource>>;
