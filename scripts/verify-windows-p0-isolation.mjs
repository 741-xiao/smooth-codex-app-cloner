import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const testRoot = await fs.mkdtemp(path.join(os.tmpdir(), "codex-profile-manager-win-p0-"));
process.env.CODEX_PROFILE_MANAGER_HOME_OVERRIDE = testRoot;

const { findWindowsCodexAppxDesktopApp } = await import("../dist-electron/main/paths.js");
const { createProfile, getRuntimeStatus, openProfile, permanentlyDeleteProfile, restartProfile, stopProfile } = await import("../dist-electron/main/profile-service.js");

const appx = findWindowsCodexAppxDesktopApp();
if (!appx) {
  await fs.rm(testRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  console.log("Windows P0 isolation verification skipped: no Codex AppX package detected.");
  process.exit(0);
}

const profiles = [];
const profileInput = (name) => ({
  name,
  codexAppPath: appx.executablePath,
  inheritDefaultConfig: false,
  provider: {
    type: "third_party_responses",
    displayName: "P0 Isolation Provider",
    baseUrl: "https://proxy.example.invalid/v1",
    model: "gpt-5.2",
    apiKey: "sk-test-windows-p0-isolation",
    reasoningEffort: "medium"
  }
});

try {
  for (const name of ["P0 Isolation A", "P0 Isolation B"]) {
    profiles.push((await createProfile(profileInput(name))).profile);
  }

  const launches = [];
  for (const profile of profiles) {
    launches.push(await openProfile(profile.id));
  }

  await new Promise((resolve) => setTimeout(resolve, 5000));
  const runtime = await getRuntimeStatus();
  const matched = profiles.map((profile) => runtime.find((item) => item.profileId === profile.id));
  assert(matched.every((item) => item?.status === "running" && typeof item.pid === "number"), "both profiles should be running");
  const pids = matched.map((item) => item.pid);
  assert(new Set(pids).size === pids.length, "profiles should have distinct process IDs");
  assert(launches.every((launch) => typeof launch.pid === "number"), "both launches should return process IDs");
  await stopProfile(profiles[0].id);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const afterStop = await getRuntimeStatus();
  assert(afterStop.find((item) => item.profileId === profiles[0].id)?.status === "not_running", "stopping one profile should stop only that profile");
  assert(afterStop.find((item) => item.profileId === profiles[1].id)?.status === "running", "stopping one profile should not stop the other");
  await restartProfile(profiles[0].id);
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const afterRestart = await getRuntimeStatus();
  assert(afterRestart.find((item) => item.profileId === profiles[0].id)?.status === "running", "restarted profile should be running");
  console.log(JSON.stringify({
    profileIds: profiles.map((profile) => profile.id),
    launchPids: launches.map((launch) => launch.pid),
    runtimePids: pids,
    userDataDirs: profiles.map((profile) => profile.paths.userDataDir)
  }, null, 2));

  const finalPids = afterRestart.map((item) => item.pid).filter((pid) => typeof pid === "number");
  for (const pid of finalPids) {
    try {
      await execFileAsync("taskkill.exe", ["/PID", String(pid), "/T", "/F"]);
    } catch {
      // The app may have exited while the test was collecting status.
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 3000));
  console.log("Windows P0 isolation verification passed.");
} finally {
  for (const profile of profiles) {
    await deleteProfileWithRetry(profile.id, permanentlyDeleteProfile);
  }
  await fs.rm(testRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

async function deleteProfileWithRetry(profileId, deleteProfile) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      await deleteProfile(profileId);
      return;
    } catch (error) {
      if (!(error instanceof Error) || !/EBUSY|resource busy|locked/i.test(error.message) || attempt === 9) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
