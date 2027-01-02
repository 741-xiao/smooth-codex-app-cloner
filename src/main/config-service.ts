import fs from "node:fs/promises";
import path from "node:path";
import { findProfile } from "./registry.js";
import { withConfigLock } from "./fs-utils.js";
import type { ConfigDocument, WriteConfigInput } from "../shared/types.js";

export async function readConfig(profileId: string): Promise<ConfigDocument> {
  const profile = await requireProfile(profileId);
  const configPath = path.join(profile.paths.codexHome, "config.toml");
  const content = await fs.readFile(configPath, "utf8").catch(() => "");
  const stat = await fs.stat(configPath).catch(() => null);
  return { profileId, path: configPath, content, updatedAt: stat?.mtime.toISOString() ?? null };
}

export async function writeConfig(input: WriteConfigInput): Promise<ConfigDocument> {
  return withConfigLock(input.profileId, () => saveConfig(input));
}

async function saveConfig(input: WriteConfigInput): Promise<ConfigDocument> {
  const profile = await requireProfile(input.profileId);
  if (input.content.length > 1024 * 1024) throw new Error("config.toml is limited to 1 MB.");
  if (/\0/.test(input.content)) throw new Error("config.toml contains an invalid character.");
  validateConfigText(input.content);
  const configPath = path.join(profile.paths.codexHome, "config.toml");
  const existing = await fs.readFile(configPath, "utf8").catch(() => null);
  if (existing !== null) {
    const backupDir = path.join(profile.paths.codexHome, "config-backups");
    await fs.mkdir(backupDir, { recursive: true });
    const backupPath = path.join(backupDir, `manual-${Date.now()}.toml`);
    await fs.writeFile(backupPath, existing, { mode: 0o600 });
  }
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, input.content.endsWith("\n") ? input.content : `${input.content}\n`, { mode: 0o600 });
  return readConfig(input.profileId);
}

async function requireProfile(profileId: string) {
  const profile = await findProfile(profileId);
  if (!profile) throw new Error(`Profile not found: ${profileId}`);
  return profile;
}

function validateConfigText(content: string): void {
  const rootKeys = new Set<string>();
  let section = "";
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const sectionMatch = line.match(/^\[\[?([^\]]+)\]?\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim();
      continue;
    }
    if (/^(api_key|OPENAI_API_KEY|CODEX_PROFILE_.*_API_KEY)\s*=/.test(line)) {
      throw new Error("API keys must remain in the encrypted secret store, not config.toml.");
    }
    const keyMatch = line.match(/^([A-Za-z0-9_.-]+)\s*=/);
    if (!keyMatch) continue;
    if (!section) {
      if (rootKeys.has(keyMatch[1])) throw new Error(`Duplicate root TOML key: ${keyMatch[1]}`);
      rootKeys.add(keyMatch[1]);
    }
  }
}
