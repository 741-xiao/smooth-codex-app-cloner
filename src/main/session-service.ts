import fs from "node:fs/promises";
import path from "node:path";
import { listProfiles } from "./registry.js";
import type { ExportSessionInput, ListSessionsInput, SessionSummary } from "../shared/types.js";

export async function listSessions(input: ListSessionsInput = {}): Promise<SessionSummary[]> {
  const profiles = await listProfiles(true);
  const selected = input.profileId ? profiles.filter((profile) => profile.id === input.profileId) : profiles;
  const results: SessionSummary[] = [];
  for (const profile of selected) {
    const root = path.join(profile.paths.codexHome, "sessions");
    await collectSessionFiles(root, profile, results);
  }
  const query = input.query?.trim().toLowerCase();
  const filtered = query
    ? results.filter((item) => [item.id, item.title, item.cwd, item.profileName].some((value) => value?.toLowerCase().includes(query)))
    : results;
  filtered.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  return filtered.slice(0, Math.max(1, Math.min(input.limit ?? 500, 5000)));
}

export async function exportSession(input: ExportSessionInput): Promise<{ path: string }> {
  const source = path.resolve(input.sessionPath);
  const stat = await fs.stat(source).catch(() => null);
  if (!stat?.isFile() || path.extname(source).toLowerCase() !== ".jsonl") throw new Error("Session file was not found.");
  const raw = await fs.readFile(source, "utf8");
  const destination = path.resolve(input.destinationPath || `${source}.${input.format === "markdown" ? "md" : "jsonl"}`);
  if (input.format === "jsonl") {
    await fs.writeFile(destination, raw, { mode: 0o600 });
  } else {
    const lines = raw.split(/\r?\n/).filter(Boolean);
    const output = [`# Codex session`, ``, `Source: ${source}`, ``];
    for (const line of lines) {
      try {
        const event = JSON.parse(line) as { type?: string; payload?: Record<string, unknown> };
        const payload = event.payload ?? {};
        const message = typeof payload.message === "string" ? payload.message : typeof payload.text === "string" ? payload.text : null;
        if (message) output.push(`## ${event.type ?? "event"}`, ``, message, ``);
      } catch {
        // Keep malformed lines out of the Markdown export.
      }
    }
    await fs.writeFile(destination, `${output.join("\n")}\n`, { mode: 0o600 });
  }
  return { path: destination };
}

async function collectSessionFiles(root: string, profile: { id: string; name: string; paths: { codexHome: string }; provider: { id: string } }, output: SessionSummary[]): Promise<void> {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) {
      await collectSessionFiles(target, profile, output);
      continue;
    }
    if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== ".jsonl") continue;
    const summary = await parseSession(target, profile);
    if (summary) output.push(summary);
  }
}

async function parseSession(filePath: string, profile: { id: string; name: string; paths: { codexHome: string }; provider: { id: string } }): Promise<SessionSummary | null> {
  const stat = await fs.stat(filePath).catch(() => null);
  if (!stat) return null;
  const firstLine = (await fs.readFile(filePath, "utf8")).split(/\r?\n/).find(Boolean);
  if (!firstLine) return null;
  try {
    const event = JSON.parse(firstLine) as { payload?: { session_id?: string; id?: string; cwd?: string; thread_name?: string; model_provider?: string } };
    const payload = event.payload ?? {};
    const id = payload.session_id ?? payload.id ?? path.basename(filePath, ".jsonl");
    return {
      id,
      profileId: profile.id,
      profileName: profile.name,
      codexHome: profile.paths.codexHome,
      path: filePath,
      cwd: payload.cwd ?? null,
      title: payload.thread_name ?? null,
      updatedAt: stat.mtime.toISOString(),
      providerId: payload.model_provider ?? profile.provider.id
    };
  } catch {
    return {
      id: path.basename(filePath, ".jsonl"),
      profileId: profile.id,
      profileName: profile.name,
      codexHome: profile.paths.codexHome,
      path: filePath,
      cwd: null,
      title: null,
      updatedAt: stat.mtime.toISOString(),
      providerId: profile.provider.id
    };
  }
}
