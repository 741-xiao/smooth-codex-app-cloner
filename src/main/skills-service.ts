import fs from "node:fs/promises";
import path from "node:path";
import { getDefaultCodexHome } from "./paths.js";
import { listProfiles } from "./registry.js";
import type { ListMcpServersInput, ListSkillsInput, McpServerInfo, SkillInfo } from "../shared/types.js";

export async function listSkills(input: ListSkillsInput = {}): Promise<SkillInfo[]> {
  const profiles = await listProfiles(true);
  const roots = input.profileId
    ? profiles.filter((profile) => profile.id === input.profileId).map((profile) => ({ root: path.join(profile.paths.codexHome, "skills"), scope: "profile" as const, profileId: profile.id }))
    : [
      { root: path.join(getDefaultCodexHome(), "skills"), scope: "default" as const, profileId: undefined },
      ...profiles.map((profile) => ({ root: path.join(profile.paths.codexHome, "skills"), scope: "profile" as const, profileId: profile.id }))
    ];
  const result: SkillInfo[] = [];
  for (const item of roots) {
    const entries = await fs.readdir(item.root, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillPath = path.join(item.root, entry.name, "SKILL.md");
      const content = await fs.readFile(skillPath, "utf8").catch(() => "");
      if (!content) continue;
      result.push({
        name: entry.name,
        path: skillPath,
        scope: item.scope,
        profileId: item.profileId,
        description: extractDescription(content)
      });
    }
  }
  return result;
}

export async function listMcpServers(input: ListMcpServersInput = {}): Promise<McpServerInfo[]> {
  const profiles = await listProfiles(true);
  const roots = input.profileId
    ? profiles.filter((profile) => profile.id === input.profileId).map((profile) => ({ profileId: profile.id, codexHome: profile.paths.codexHome }))
    : [{ profileId: null, codexHome: getDefaultCodexHome() }, ...profiles.map((profile) => ({ profileId: profile.id, codexHome: profile.paths.codexHome }))];
  const result: McpServerInfo[] = [];
  for (const root of roots) {
    const configPath = path.join(root.codexHome, "config.toml");
    const content = await fs.readFile(configPath, "utf8").catch(() => "");
    if (!content) continue;
    result.push(...parseMcpServers(content, root.profileId, root.codexHome));
  }
  return result;
}

function parseMcpServers(content: string, profileId: string | null, codexHome: string): McpServerInfo[] {
  const result: McpServerInfo[] = [];
  let current: McpServerInfo | null = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    const section = line.match(/^\[mcp_servers\.([^\]]+)\]/);
    if (section) {
      if (current) result.push(current);
      current = { name: section[1], profileId, codexHome, command: null, args: [], enabled: true };
      continue;
    }
    if (!current) continue;
    const command = line.match(/^command\s*=\s*["'](.*)["']$/);
    if (command) current.command = command[1];
    const args = line.match(/^args\s*=\s*\[(.*)\]$/);
    if (args) current.args = [...args[1].matchAll(/["']([^"']+)["']/g)].map((match) => match[1]);
    if (/^enabled\s*=\s*false$/i.test(line)) current.enabled = false;
  }
  if (current) result.push(current);
  return result;
}

function extractDescription(content: string): string | null {
  const heading = content.split(/\r?\n/).find((line) => line.trim() && !line.startsWith("#"));
  return heading?.trim().slice(0, 240) || null;
}
