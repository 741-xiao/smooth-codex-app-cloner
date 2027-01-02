import assert from "node:assert/strict";
import os from "node:os";
import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import spawn from "cross-spawn";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "smooth-codex-interop-"));
Object.assign(process.env, {
  CODEX_PROFILE_MANAGER_HOME_OVERRIDE: root, CODEX_HOME: path.join(root, ".codex"),
  HOME: root, USERPROFILE: root, XDG_CONFIG_HOME: path.join(root, ".config"),
  APPDATA: path.join(root, "AppData", "Roaming"), LOCALAPPDATA: path.join(root, "AppData", "Local")
});
const { locateExecutable } = await import("../dist-electron/main/executable-lookup.js");
const { createProfileRecord } = await import("../dist-electron/main/registry.js");
const { writeCodexConfig } = await import("../dist-electron/main/codex-config.js");
const { applyToolChange, previewToolChange, inspectTools, restoreToolChange } = await import("../dist-electron/main/skills-service.js");
const cli = await locateExecutable("codex");
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.env.GIT_CONFIG_GLOBAL = path.join(root, "gitconfig");
const env = {};
for (const key of ["SystemRoot", "windir", "ComSpec", "PATHEXT", "PATH", "LANG", "TEMP", "TMP", "USERPROFILE", "HOME",
  "APPDATA", "LOCALAPPDATA", "XDG_CONFIG_HOME", "CODEX_PROFILE_MANAGER_HOME_OVERRIDE"]) {
  if (process.env[key]) env[key] = process.env[key];
}

async function query(args, rpc = false) {
  assert(cli, "Install Codex CLI before running the optional interoperability test.");
  const child = spawn(cli, args, { cwd: root, env, windowsHide: true, stdio: "pipe" });
  const done = once(child, "close");
  let result;
  const timer = setTimeout(() => { child.stdin.end(); child.kill(); }, 20000);
  const send = message => child.stdin.write(JSON.stringify(message) + "\n");
  const output = [];
  child.stderr.resume();
  try {
    if (rpc) send({ id: 1, method: "initialize", params: { clientInfo: { name: "smooth-tests", version: "1" }, capabilities: {} } });
    else child.stdin.end();
    for await (const line of readline.createInterface({ input: child.stdout })) {
      if (!rpc) { output.push(line); continue; }
      const msg = JSON.parse(line);
      if (msg.id === 1) {
        assert(msg.result, "Initialization failed");
        send({ method: "initialized", params: {} });
        send({ id: 2, method: "skills/list", params: { cwds: [root], forceReload: true } });
      }
      if (msg.id === 2) {
        result = msg.result?.data?.[0]?.skills?.find(item => item.name === "smooth-tool-check");
        child.stdin.end();
      }
    }
    const [status] = await done;
    assert.equal(status, 0, "Codex failed to read the temporary configuration.");
    return rpc ? result : output.join("\n");
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

// Exercise the real CLI against a loopback-only protocol fixture. No paid inference,
// existing identity, stored prompt, project or remote model service is involved.
async function verifyExecution() {
  const { createAgentRun, startAgentRun, getAgentRun, stopActiveAgents } = await import("../dist-electron/main/agent-scheduler.js");
  const { upsertApiKey } = await import("../dist-electron/main/secrets.js");
  const git = promisify(execFile);
  const project = path.join(root, "empty-repository");
  await git("git", ["init", "-b", "main", project]);
  await git("git", ["-C", project, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-m", "initial"]);
  const role = randomUUID();
  const signal = randomUUID();
  const reply = randomUUID();
  const ephemeral = randomUUID();
  let inputVerified = false;
  const endpoint = createServer(async (request, response) => {
    if (request.method !== "POST" || !request.url?.startsWith("/v1/responses")) {
      response.writeHead(404).end();
      return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString("utf8");
    inputVerified = body.includes(role) && body.includes(signal) && request.headers.authorization === "Bearer " + ephemeral;
    response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    const item = { id: "msg_local", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: reply, annotations: [] }] };
    for (const event of [
      { type: "response.created", response: { id: "resp_local", status: "in_progress" } },
      { type: "response.output_item.done", output_index: 0, item },
      { type: "response.completed", response: { id: "resp_local", status: "completed", output: [item] } }
    ]) response.write("event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n");
    response.end();
  });
  endpoint.listen(0, "127.0.0.1");
  await once(endpoint, "listening");
  try {
    const profile = await createProfileRecord({
      name: "Loopback", authMode: "api_key", codexAppPath: path.join(root, "uninstalled.exe"),
      permissions: { sandboxMode: "read-only", approvalPolicy: "on-request", networkAccess: false },
      provider: { type: "third_party_responses", displayName: "Loopback", model: "gpt-5.2",
        baseUrl: "http://127.0.0.1:" + endpoint.address().port + "/v1" }
    });
    await upsertApiKey({ profileId: profile.id, providerId: profile.provider.id, envKeyName: profile.provider.envKeyName,
      secretType: "api_key", value: ephemeral });
    await writeCodexConfig(profile);
    const run = await createAgentRun({ name: "CLI protocol", projectPath: project,
      tasks: [{ id: "wire", title: "wire", role, prompt: signal, profileId: profile.id, isolated: true, requiresApproval: false }] });
    let current = await startAgentRun(run.id);
    const end = Date.now() + 30000;
    while (current.state === "RUNNING" && Date.now() < end) {
      await new Promise(resolve => setTimeout(resolve, 100));
      current = await getAgentRun(run.id);
    }
    assert.equal(current.state, "SUCCESS", "CLI protocol did not complete · " + current.tasks[0].error);
    assert(inputVerified, "The selected provider, role and task must reach the local endpoint.");
    assert(current.tasks[0].output === reply, "CLI final result was not parsed.");
    assert(!JSON.stringify(current).includes(ephemeral));
  } finally {
    await stopActiveAgents();
    endpoint.closeAllConnections();
    endpoint.close();
  }
}

try {
  const profile = await createProfileRecord({
    name: "Interoperability", authMode: "chatgpt_account", codexAppPath: path.join(root, "uninstalled.exe"),
    provider: { type: "official_openai", displayName: "Local", model: "gpt-5.2" }
  });
  env.CODEX_HOME = profile.paths.codexHome;
  const version = await query(["--version"]);
  const apply = async change => {
    const preview = await previewToolChange({ profileId: profile.id, change });
    return applyToolChange(preview.id, async () => {});
  };
  await writeCodexConfig(profile);
  const directory = path.join(root, "smooth-tool-check");
  await fs.mkdir(directory);
  await fs.writeFile(path.join(directory, "SKILL.md"), "---\nname: smooth-tool-check\ndescription: Check local discovery\n---\n");
  await apply({ kind: "skill", directory });
  const server = () => query(["app-server", "--listen", "stdio://"], true);
  const skill = await server();
  assert.equal(skill?.enabled, true, "Codex did not discover the installed Skill.");
  assert.equal(path.relative(skill.path, path.join(env.CODEX_HOME, "skills", "smooth-tool-check", "SKILL.md")), "");
  await apply({ kind: "toggle", key: "skill:smooth-tool-check", enabled: false });
  assert.equal((await server())?.enabled, false, "Codex ignored disabled Skill.");
  await apply({ kind: "toggle", key: "skill:smooth-tool-check", enabled: true });
  assert.equal((await server())?.enabled, true);
  await apply({ kind: "mcp", name: "smoothtest", replace: false,
    definition: { transport: "stdio", command: "node", args: ["--version"], envVars: [],
      options: { startup_timeout_sec: 15, tool_timeout_sec: 60, required: false } } });
  await apply({ kind: "mcp", name: "webtest", replace: false,
    definition: { transport: "http", url: "https://example.invalid/mcp", bearerTokenEnvVar: "SMOOTH_UNUSED_ENV" } });
  const servers = async () => JSON.parse(await query(["mcp", "list", "--json"]));
  assert.equal((await servers()).find(item => item.name === "smoothtest")?.enabled, true);
  const last = await apply({ kind: "toggle", key: "mcp:smoothtest", enabled: false });
  await writeCodexConfig(profile, { preserveExistingConfig: true });
  assert.equal((await servers()).find(item => item.name === "smoothtest")?.enabled, false);
  assert.equal((await servers()).find(item => item.name === "webtest")?.enabled, true);
  const scan = await inspectTools({ kind: "profile", profileId: profile.id });
  assert.equal(scan.entries.filter(entry => entry.kind === "mcp").length, 2);
  assert.deepEqual(scan.entries.find(entry => entry.name === "smoothtest").definition.options,
    { startup_timeout_sec: 15, tool_timeout_sec: 60, required: false });
  await query(["app-server", "--strict-config", "--print-startup-config"]);
  await restoreToolChange(profile.id, last.id, async () => {});
  assert.equal((await servers()).find(item => item.name === "smoothtest")?.enabled, true);
  await query(["app-server", "--strict-config", "--print-startup-config"]);
  await verifyExecution();
  console.log("Codex CLI interoperability passed · " + version + " · includes loopback execution");
} finally {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
