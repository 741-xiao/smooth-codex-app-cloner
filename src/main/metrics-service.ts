import fs from "node:fs/promises";
import path from "node:path";
import { listProfiles } from "./registry.js";
import { getRuntimeStatus } from "./profile-service.js";
import { listSessions } from "./session-service.js";
import type { MetricsSnapshot } from "../shared/types.js";

export async function getMetricsSnapshot(): Promise<MetricsSnapshot> {
  const profiles = await listProfiles();
  const runtime = new Map((await getRuntimeStatus()).map((item) => [item.profileId, item]));
  const sessions = await listSessions({ limit: 5000 });
  const profileMetrics = await Promise.all(profiles.map(async (profile) => {
    const logPath = path.join(profile.paths.codexHome, "logs", "desktop-launch.log");
    const raw = await fs.readFile(logPath, "utf8").catch(() => "");
    const launches = raw.split(/\r?\n/).filter((line) => line.includes("openProfile started")).length;
    const lastLaunchAt = raw.split(/\r?\n/).filter(Boolean).at(-1)?.slice(1, 25) || null;
    return {
      profileId: profile.id,
      profileName: profile.name,
      launches,
      lastLaunchAt,
      running: runtime.get(profile.id)?.status === "running",
      sessions: sessions.filter((session) => session.profileId === profile.id).length
    };
  }));
  return {
    generatedAt: new Date().toISOString(),
    profiles: profileMetrics,
    totals: {
      launches: profileMetrics.reduce((sum, item) => sum + item.launches, 0),
      sessions: profileMetrics.reduce((sum, item) => sum + item.sessions, 0),
      runningProfiles: profileMetrics.filter((item) => item.running).length
    }
  };
}
