import assert from "node:assert/strict";
import { getSkydiveIntegrationStatus, resolveDualChannelRoutes, resolveProviderRoute } from "../dist-electron/main/provider-router.js";

const baseProfile = {
  id: "proxy-profile",
  name: "Proxy",
  status: "active",
  paths: {
    codexAppPath: "ChatGPT.exe",
    codexHome: "C:\\temp\\proxy-codex",
    userDataDir: "C:\\temp\\proxy-user-data",
    launcherPath: "C:\\temp\\proxy.cmd"
  },
  provider: {
    type: "third_party_responses",
    id: "proxy-provider",
    displayName: "Local proxy",
    baseUrl: "https://proxy.invalid/v1",
    wireApi: "responses",
    envKeyName: "PROXY_API_KEY",
    model: "gpt-5-codex",
    reasoningEffort: "medium"
  },
  auth: { mode: "api_key" },
  permissions: { sandboxMode: "workspace-write", approvalPolicy: "on-request", networkAccess: true },
  appearance: { iconBackgroundColor: "#000000" },
  launch: { lastLaunchedAt: null, lastKnownPid: null, lastKnownUserDataDir: "C:\\temp\\proxy-user-data" },
  timestamps: { createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
};

const officialProfile = {
  ...baseProfile,
  id: "official-profile",
  provider: {
    ...baseProfile.provider,
    type: "official_openai",
    id: "official-openai",
    displayName: "ChatGPT Account",
    baseUrl: undefined,
    envKeyName: "OPENAI_API_KEY"
  },
  auth: { mode: "chatgpt_account" }
};

const programmingPlan = resolveProviderRoute(baseProfile, "programming");
assert.equal(programmingPlan.transport, "responses");
assert.equal(programmingPlan.credential.kind, "profile_api_key");
assert.equal("apiKey" in programmingPlan, false);
assert.equal("accessToken" in programmingPlan, false);

const skydivePlan = resolveProviderRoute(officialProfile, "skydive");
assert.equal(skydivePlan.transport, "official_skydive_desktop");
assert.equal(skydivePlan.canDispatch, false);
assert.equal(skydivePlan.credential.kind, "chatgpt_desktop_login");
assert.equal("apiKey" in skydivePlan, false);
assert.equal("accessToken" in skydivePlan, false);

const dualChannelPlan = resolveDualChannelRoutes(baseProfile, officialProfile);
assert.equal(dualChannelPlan.programming.transport, "responses");
assert.equal(dualChannelPlan.skydive.transport, "official_skydive_desktop");
assert.notEqual(dualChannelPlan.programming.profileId, dualChannelPlan.skydive.profileId);

assert.throws(
  () => resolveProviderRoute(officialProfile, "programming"),
  /cannot be routed to a third-party provider/
);
assert.throws(
  () => resolveProviderRoute(baseProfile, "skydive"),
  /requires a profile using the official ChatGPT account login mode/
);

const status = getSkydiveIntegrationStatus();
assert.equal(status.taskSubmission, "unsupported");
assert.equal(status.taskStatusQuery, "unsupported");
assert.equal(status.credentialIsolation, "enforced");

console.log(JSON.stringify({
  programmingTransport: programmingPlan.transport,
  skydiveTransport: skydivePlan.transport,
  dualChannelProfiles: [dualChannelPlan.programming.profileId, dualChannelPlan.skydive.profileId],
  officialClientDetected: status.officialClientDetected,
  taskSubmission: status.taskSubmission,
  taskStatusQuery: status.taskStatusQuery,
  credentialIsolation: status.credentialIsolation
}, null, 2));
