import { loadRegistry } from "./registry.js";
import { scanSource } from "./tools/inventory.js";
import { latestCheckpoint } from "./tools/checkpoints.js";
import type { ListMcpServersInput, ListSkillsInput, McpServerInfo, SkillInfo, ToolInventory, ToolSource } from "../shared/types.js";

export { previewToolChange, applyToolChange, restoreToolChange } from "./tools/changes.js";

export async function inspectTools(source: ToolSource): Promise<ToolInventory> {
  const scan = await scanSource(source);
  return {
    source: scan.source, warnings: scan.warnings, entries: [...scan.entries.values()],
    checkpoint: scan.source.kind === "profile" ? await latestCheckpoint(scan.home) : undefined
  };
}

async function legacySources(profileId?: string): Promise<ToolSource[]> {
  const { profiles } = await loadRegistry();
  const sources = profiles.filter(profile => profile.status === "active" && (!profileId || profileId === profile.id))
    .map(profile => ({ kind: "profile" as const, profileId: profile.id }));
  return profileId ? sources : [{ kind: "default" }, ...sources];
}

export async function listSkills(input: ListSkillsInput = {}): Promise<SkillInfo[]> {
  const result: SkillInfo[] = [];
  for (const source of await legacySources(input.profileId)) {
    const scan = await scanSource(source);
    for (const item of scan.entries.values()) {
      if (item.kind === "skill" && item.path) result.push({
        name: item.name, path: item.path, description: item.description || null,
        scope: source.kind === "profile" ? "profile" : "default",
        profileId: source.kind === "profile" ? source.profileId : undefined
      });
    }
  }
  return result;
}

export async function listMcpServers(input: ListMcpServersInput = {}): Promise<McpServerInfo[]> {
  const result: McpServerInfo[] = [];
  for (const source of await legacySources(input.profileId)) {
    const scan = await scanSource(source);
    for (const item of scan.entries.values()) {
      if (item.kind !== "mcp") continue;
      const local = item.definition?.transport === "stdio" ? item.definition : null;
      result.push({
        name: item.name, profileId: source.kind === "profile" ? source.profileId : null, codexHome: scan.home,
        command: local?.command ?? null, args: local?.args ?? [], enabled: item.enabled
      });
    }
  }
  return result;
}
