import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const testRoot = await fs.mkdtemp(path.join(os.tmpdir(), "codex-profile-permissions-"));
process.env.CODEX_PROFILE_MANAGER_HOME_OVERRIDE = testRoot;
await fs.mkdir(path.join(testRoot, ".codex"), { recursive: true });
await fs.writeFile(
  path.join(testRoot, ".codex", "config.toml"),
  [
    'model = "gpt-5.2"',
    'approval_policy = "never"',
    'sandbox_mode = "danger-full-access"',
    "",
    "[sandbox_workspace_write]",
    'writable_roots = ["/tmp/profile-workspace"]',
    "network_access = true",
    "",
    "[features]",
    "multi_agent = true",
    ""
  ].join("\n"),
  { mode: 0o600 }
);

const { createProfile, permanentlyDeleteProfile, updateProfile } = await import("../dist-electron/main/profile-service.js");

const baseInput = {
  provider: {
    type: "third_party_responses",
    displayName: "Permission Test Provider",
    baseUrl: "https://proxy.example.invalid/v1",
    model: "gpt-5.2",
    apiKey: "permission-test-key"
  },
  inheritDefaultConfig: true
};

const profiles = [];

try {
  const readOnly = await createProfile({
    ...baseInput,
    name: "Read Only Permissions",
    permissions: {
      sandboxMode: "read-only",
      approvalPolicy: "on-request",
      networkAccess: false
    }
  });
  const danger = await createProfile({
    ...baseInput,
    name: "Danger Permissions",
    permissions: {
      sandboxMode: "danger-full-access",
      approvalPolicy: "never",
      networkAccess: true
    }
  });
  profiles.push(readOnly.profile, danger.profile);

  const readOnlyConfig = await fs.readFile(path.join(readOnly.profile.paths.codexHome, "config.toml"), "utf8");
  const dangerConfig = await fs.readFile(path.join(danger.profile.paths.codexHome, "config.toml"), "utf8");
  assert(readOnlyConfig.includes('approval_policy = "on-request"'), "read-only profile should own its approval policy");
  assert(readOnlyConfig.includes('sandbox_mode = "read-only"'), "read-only profile should own its sandbox mode");
  assert(readOnlyConfig.includes('writable_roots = ["/tmp/profile-workspace"]'), "read-only profile should preserve unrelated sandbox settings");
  assert(!readOnlyConfig.includes("network_access = true"), "read-only profile should not inherit network access");
  assert(readOnlyConfig.includes("[features]"), "profile should preserve unrelated inherited settings");
  assert(dangerConfig.includes('approval_policy = "never"'), "danger profile should own its approval policy");
  assert(dangerConfig.includes('sandbox_mode = "danger-full-access"'), "danger profile should own its sandbox mode");
  assert(dangerConfig.includes('writable_roots = ["/tmp/profile-workspace"]'), "danger profile should preserve unrelated sandbox settings");
  assert(!dangerConfig.includes("network_access = true"), "danger profile should not inherit network access");

  const updated = await updateProfile({
    profileId: readOnly.profile.id,
    permissions: {
      sandboxMode: "workspace-write",
      approvalPolicy: "never",
      networkAccess: true
    },
    provider: {
      displayName: readOnly.profile.provider.displayName,
      baseUrl: readOnly.profile.provider.baseUrl,
      model: readOnly.profile.provider.model
    }
  });
  const updatedConfig = await fs.readFile(path.join(readOnly.profile.paths.codexHome, "config.toml"), "utf8");
  assert(updated.profile.permissions.sandboxMode === "workspace-write", "registry should persist the updated sandbox mode");
  assert(updatedConfig.includes('approval_policy = "never"'), "updated profile should rewrite approval policy");
  assert(updatedConfig.includes('sandbox_mode = "workspace-write"'), "updated profile should rewrite sandbox mode");
  assert(updatedConfig.includes("[sandbox_workspace_write]"), "workspace-write profile should contain its sandbox settings");
  assert(updatedConfig.includes("network_access = true"), "workspace-write profile should contain its network setting");
  assert(updatedConfig.includes('writable_roots = ["/tmp/profile-workspace"]'), "workspace-write profile should preserve unrelated sandbox settings");
  assert((updatedConfig.match(/approval_policy\s*=/g) ?? []).length === 1, "approval policy should not be duplicated");
  assert((updatedConfig.match(/sandbox_mode\s*=/g) ?? []).length === 1, "sandbox mode should not be duplicated");

  const corruptedConfigPath = path.join(readOnly.profile.paths.codexHome, "config.toml");
  await fs.writeFile(corruptedConfigPath, [
    'network_access = "enabled"',
    "# --- Codex Profile Manager managed settings ---",
    "network_access = false",
    "# --- End Codex Profile Manager managed settings ---",
    "# --- End Codex Profile Manager managed settings ---",
    "",
    "[tui]",
    "screen_reader_detection_done = true",
    ""
  ].join("\n"));
  await updateProfile({
    profileId: readOnly.profile.id,
    permissions: {
      sandboxMode: "danger-full-access",
      approvalPolicy: "on-request",
      networkAccess: false
    },
    provider: {
      displayName: readOnly.profile.provider.displayName,
      baseUrl: readOnly.profile.provider.baseUrl,
      model: readOnly.profile.provider.model
    }
  });
  const repairedConfig = await fs.readFile(corruptedConfigPath, "utf8");
  assert((repairedConfig.match(/# --- Codex Profile Manager managed settings ---/g) ?? []).length === 1, "repair should leave one managed settings block");
  assert((repairedConfig.match(/# --- End Codex Profile Manager managed settings ---/g) ?? []).length === 1, "repair should remove orphan managed markers");
  assert(!/^network_access\s*=/m.test(repairedConfig), "repair should remove duplicate root network access");

  console.log("Profile permission isolation verification passed.");
} finally {
  for (const profile of profiles) {
    await permanentlyDeleteProfile(profile.id).catch(() => undefined);
  }
  await fs.rm(testRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
