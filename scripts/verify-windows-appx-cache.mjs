import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const testRoot = await fs.mkdtemp(path.join(os.tmpdir(), "codex-profile-manager-win-appx-"));
process.env.CODEX_PROFILE_MANAGER_HOME_OVERRIDE = testRoot;

const { createProfile, getRuntimeStatus, openProfile, permanentlyDeleteProfile } = await import("../dist-electron/main/profile-service.js");
const { ensureWindowsAppxDesktopCache } = await import("../dist-electron/main/windows-appx-cache.js");

const cachedAppx = await ensureWindowsAppxDesktopCache();
assert(cachedAppx, "expected a Microsoft Store/AppX Codex package to be detected and cached");
console.log(JSON.stringify({
  packageFullName: cachedAppx.packageFullName,
  cachedExecutablePath: cachedAppx.cachedExecutablePath
}, null, 2));

const profileName = `Win AppX Cache ${Date.now()}`;
let result;

try {
  result = await createProfile({
    name: profileName,
    codexAppPath: cachedAppx.executablePath,
    inheritDefaultConfig: false,
    provider: {
      type: "third_party_responses",
      displayName: "AppX Proxy",
      baseUrl: "https://proxy.example.com/v1",
      model: "gpt-5.2",
      apiKey: "sk-test-windows-appx-cache",
      reasoningEffort: "medium"
    }
  });
  const launchResult = await openProfile(result.profile.id);
  assert(typeof launchResult.pid === "number" || launchResult.pid === null, "openProfile should return a launch result");
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const runtime = await getRuntimeStatus();
  const running = runtime.find((item) => item.profileId === result.profile.id);
  assert(running?.status === "running" && typeof running.pid === "number", "AppX profile should be running with a matched user-data-dir");
  try {
    await execFileAsync("taskkill.exe", ["/PID", String(running.pid), "/T", "/F"]);
  } catch {
    // The process may have exited while the test was collecting its status.
  }
  await new Promise((resolve) => setTimeout(resolve, 3000));
  console.log("Windows AppX cache launch verification passed.");
} finally {
  if (result) {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        await permanentlyDeleteProfile(result.profile.id);
        break;
      } catch (error) {
        if (!(error instanceof Error) || !/EBUSY|resource busy|locked/i.test(error.message) || attempt === 9) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }
  await fs.rm(testRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
