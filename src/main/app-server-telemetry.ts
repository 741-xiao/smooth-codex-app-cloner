import fs from "node:fs/promises";
import path from "node:path";
import { findProfile, listProfiles } from "./registry.js";
import type { AppServerTelemetryEventInput, AppServerTelemetrySnapshot } from "../shared/types.js";

export async function ingestAppServerEvent(input: AppServerTelemetryEventInput): Promise<{ ok: true }> {
  const profile = await findProfile(input.profileId);
  if (!profile) throw new Error(`Profile not found: ${input.profileId}`);
  const event = sanitizeEvent(input.event);
  const file = path.join(profile.paths.codexHome, "logs", "app-server-events.jsonl");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, `${JSON.stringify(event)}\n`, "utf8");
  return { ok: true };
}

export async function getAppServerTelemetrySnapshot(): Promise<AppServerTelemetrySnapshot> {
  const profiles = await listProfiles(true);
  const rows: Array<{ profileId: string; failed: boolean; inputTokens: number; outputTokens: number; latencyMs: number | null }> = [];
  for (const profile of profiles) {
    const file = path.join(profile.paths.codexHome, "logs", "app-server-events.jsonl");
    const raw = await fs.readFile(file, "utf8").catch(() => "");
    for (const line of raw.split(/\r?\n/).filter(Boolean)) {
      try {
        const event = JSON.parse(line) as Record<string, unknown>;
        if (!isRequestEvent(event)) continue;
        const usage = asObject(event.usage) ?? asObject(asObject(event.response)?.usage);
        rows.push({
          profileId: profile.id,
          failed: isFailure(event),
          inputTokens: asNumber(usage?.input_tokens) ?? asNumber(usage?.prompt_tokens) ?? 0,
          outputTokens: asNumber(usage?.output_tokens) ?? asNumber(usage?.completion_tokens) ?? 0,
          latencyMs: asNumber(event.latency_ms) ?? asNumber(event.duration_ms) ?? null
        });
      } catch {
        // Ignore malformed telemetry lines and keep the rest of the report usable.
      }
    }
  }
  const latencies = rows.map((row) => row.latencyMs).filter((value): value is number => value !== null).sort((a, b) => a - b);
  return {
    generatedAt: new Date().toISOString(),
    requests: rows.length,
    successful: rows.filter((row) => !row.failed).length,
    failed: rows.filter((row) => row.failed).length,
    inputTokens: rows.reduce((sum, row) => sum + row.inputTokens, 0),
    outputTokens: rows.reduce((sum, row) => sum + row.outputTokens, 0),
    p50LatencyMs: percentile(latencies, 0.5),
    p95LatencyMs: percentile(latencies, 0.95),
    profiles: profiles.map((profile) => {
      const profileRows = rows.filter((row) => row.profileId === profile.id);
      return {
        profileId: profile.id,
        requests: profileRows.length,
        failed: profileRows.filter((row) => row.failed).length,
        inputTokens: profileRows.reduce((sum, row) => sum + row.inputTokens, 0),
        outputTokens: profileRows.reduce((sum, row) => sum + row.outputTokens, 0)
      };
    })
  };
}

function isRequestEvent(event: Record<string, unknown>): boolean {
  const type = String(event.type ?? event.event ?? "").toLowerCase();
  return type.includes("response") || type.includes("request") || type.includes("turn");
}

function isFailure(event: Record<string, unknown>): boolean {
  const status = String(event.status ?? event.state ?? "").toLowerCase();
  return Boolean(event.error) || status === "failed" || status === "error" || status === "cancelled" || status === "canceled";
}

function sanitizeEvent(event: Record<string, unknown>): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(event)) as Record<string, unknown>;
  for (const key of ["api_key", "apiKey", "authorization", "token", "access_token", "cookie"]) delete clone[key];
  return clone;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function percentile(values: number[], ratio: number): number | null {
  if (!values.length) return null;
  return values[Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * ratio) - 1))];
}
