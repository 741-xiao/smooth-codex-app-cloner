import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "smooth-tool-manager-"));
Object.assign(process.env, {
  CODEX_PROFILE_MANAGER_HOME_OVERRIDE: root, CODEX_HOME: path.join(root, ".codex"),
  XDG_CONFIG_HOME: path.join(root, ".config"), USERPROFILE: root, HOME: root
});
const { createProfileRecord, softDeleteProfile } = await import("../dist-electron/main/registry.js");
const { inspectTools, previewToolChange, applyToolChange, restoreToolChange } = await import("../dist-electron/main/skills-service.js");
const { readToolConfig } = await import("../dist-electron/main/tools/config.js");
const { encryptLocal, decryptLocal } = await import("../dist-electron/main/secrets.js");
const { getAppPaths } = await import("../dist-electron/main/paths.js");
const profile = name => createProfileRecord({
  name, authMode: "chatgpt_account", codexAppPath: path.join(root, "uninstalled.exe"),
  provider: { type: "official_openai", displayName: "Local", model: "local" }
});
const confirmed = async () => {};
const refused = async () => { throw new Error("declined"); };
const read = file => fs.readFile(file, "utf8");
const skill = (version, name = "formatter") => `---\nname: ${name}\ndescription: Format source files\nmetadata:\n  version: "${version}"\n---\n# Local\n`;
try {
  const a = await profile("A");
  const b = await profile("B");
  const target = { kind: "profile", profileId: a.id };
  const source = { kind: "profile", profileId: b.id };
  const file = path.join(a.paths.codexHome, "config.toml");
  const marker = randomUUID();
  const original = [
    "# preserve formatting", "model = 'local'", "", "[mcp_servers.other] # exact heading",
    "command = 'node' # keep", "args = [", "  'server.js',", "]", "enabled = false # switch",
    "[mcp_servers.private]", "command = 'node'", "[mcp_servers.private.env]", `LOCAL = '${marker}'`,
    "[unrelated]", "command = 'different'", ""
  ].join("\r\n");
  await fs.writeFile(file, original);
  const src = path.join(root, "formatter");
  await fs.mkdir(path.join(src, "agents"), { recursive: true });
  await fs.writeFile(path.join(src, "SKILL.md"), skill("1"));
  await fs.writeFile(path.join(src, "agents", "openai.yaml"), "dependencies:\n  tools:\n    - type: mcp\n      value: other\n");
  const preview = change => previewToolChange({ profileId: a.id, change });
  const apply = async change => applyToolChange((await preview(change)).id, confirmed);
  const undo = async checkpoint => restoreToolChange(a.id, checkpoint.id, confirmed);
  const find = async key => (await inspectTools(target)).entries.find(entry => entry.key === key);
  const toggle = (key, enabled) => ({ kind: "toggle", key, enabled });

  assert.equal((await find("mcp:other")).definition.command, "node");
  assert.equal((await find("mcp:other")).checks[0].status, "ok");
  assert.equal((await find("mcp:other")).checks[1].status, "unknown");
  const script = path.join(root, "not-installed.js");
  const scriptCheck = await preview({ kind: "mcp", name: "scriptcheck", replace: false,
    definition: { transport: "stdio", command: "node", args: [script], envVars: [] } });
  assert.equal(scriptCheck.items[0].checks[1].status, "missing");
  assert(!JSON.stringify(await inspectTools(target)).includes(marker));
  assert((await find("mcp:private")).blockedReason);
  const rejected = await preview(toggle("mcp:private", false));
  await assert.rejects(applyToolChange(rejected.id, refused), /declined/);
  await assert.rejects(applyToolChange(rejected.id, confirmed), /expired/);
  assert.equal(await read(file), original);
  const stale = await preview(toggle("mcp:other", true));
  await fs.appendFile(file, "# external edit\r\n");
  await assert.rejects(applyToolChange(stale.id, confirmed), /expired/);
  assert((await read(file)).endsWith("# external edit\r\n"));
  await fs.writeFile(file, original);
  const other = await apply(toggle("mcp:other", true));
  const edited = original.replace("false # switch", "true # switch");
  assert.equal(await read(file), edited);
  await assert.rejects(restoreToolChange(a.id, other.id, refused), /declined/);
  await undo(other);
  assert.equal(await read(file), original);
  const install = await apply({ kind: "skill", directory: src });
  const installed = await find("skill:formatter");
  assert.equal(installed.version, "1");
  assert.equal(installed.checks.at(-1).status, "missing");
  const off = await apply(toggle(installed.key, false));
  assert.equal((await find(installed.key)).enabled, false);
  assert.equal(await read(installed.path), skill("1"));
  await fs.writeFile(path.join(src, "SKILL.md"), skill("2"));
  const update = { kind: "skill", directory: src, replaceKey: installed.key };
  assert.deepEqual((await preview(update)).items[0].files, { added: 0, changed: 1, removed: 0 });
  const extra = path.join(path.dirname(installed.path), "user-notes.txt");
  await fs.writeFile(extra, "local");
  const changed = await preview(update);
  assert.deepEqual(changed.items[0].fileChanges[0], { action: "removed", path: "user-notes.txt" });
  await fs.unlink(extra);
  await assert.rejects(applyToolChange(changed.id, confirmed), /expired/);
  const newer = await apply(update);
  assert.equal((await find(installed.key)).version, "2");
  assert.equal((await find(installed.key)).enabled, false);
  await fs.appendFile(installed.path, "# later edit");
  await assert.rejects(undo(newer), /changed/);
  await fs.writeFile(installed.path, skill("2"));
  // Emulate an interruption after the installed directory moved aside and before
  // its predecessor was put back. The next process must be able to finish undo.
  const changes = path.join(path.dirname(a.paths.codexHome), ".smooth-tools", "changes");
  const journal = path.join(changes, newer.id, "checkpoint.enc");
  const context = "smooth:tools:" + a.id + ":" + newer.id;
  const checkpoint = JSON.parse(await decryptLocal(JSON.parse(await read(journal)), context));
  checkpoint.state = "restoring";
  await fs.writeFile(journal, JSON.stringify(await encryptLocal(JSON.stringify(checkpoint), context)));
  await fs.rename(path.dirname(installed.path), path.join(changes, newer.id, "removed", "formatter"));
  assert.equal((await inspectTools(target)).checkpoint.interrupted, true);
  await assert.rejects(preview(toggle("mcp:other", true)), /interrupted/);
  await undo(newer);
  assert.equal(await read(installed.path), skill("1"));
  const on = await apply(toggle(installed.key, true));
  assert.equal(readToolConfig(await read(file)).skillRules.length, 1);
  await undo(on);
  await undo(off);
  await undo(install);
  assert.equal(await find(installed.key), undefined);
  assert.equal(await read(file), original);

  await fs.cp(src, path.join(b.paths.codexHome, "skills", "formatter"), { recursive: true });
  await fs.writeFile(path.join(b.paths.codexHome, "config.toml"), "[mcp_servers.other]\ncommand='node'\nargs=['new.js']\n[mcp_servers.unselected]\ncommand='node'\n");
  const selected = { kind: "sync", source, keys: ["skill:formatter", "mcp:other"] };
  const plan = await preview(selected);
  assert.equal(plan.items[0].checks.at(-1).status, "ok");
  const sync = await applyToolChange(plan.id, confirmed);
  assert(!(await read(path.join(changes, sync.id, "checkpoint.enc"))).includes(marker));
  assert.equal((await find("mcp:other")).definition.args[0], "new.js");
  assert.equal((await find("mcp:other")).enabled, true);
  assert.equal(await find("mcp:unselected"), undefined);
  await assert.rejects(preview(selected), /identical/);
  await fs.appendFile(file, "# later\r\n");
  await assert.rejects(undo(sync), /changed/);
  assert(await find("skill:formatter"));
  const merged = await read(file);
  await fs.writeFile(file, merged.slice(0, -9));
  await undo(sync);
  assert.equal(await read(file), original);
  const http = { kind: "mcp", name: "remote", replace: false, definition: {
    transport: "http", url: "https://example.invalid/mcp", bearerTokenEnvVar: "SMOOTH_UNUSED_ENV"
  } };
  await assert.rejects(preview({ ...http, definition: { ...http.definition, url: "https://example.invalid/mcp?x=hidden" } }));
  const addHttp = await apply(http);
  assert.equal((await find("mcp:remote")).checks.at(-1).status, "missing");
  const editHttp = await apply({ ...http, replace: true, definition: {
    transport: "stdio", command: "missing-smooth-program", args: [], envVars: []
  } });
  assert.equal((await find("mcp:remote")).checks[0].status, "missing");
  assert(!Object.hasOwn(readToolConfig(await read(file)).servers.remote, "url"));
  await undo(editHttp);
  await undo(addHttp);
  assert.equal(await read(file), original);

  for (const [kind, folder] of [["default", ".codex"], ["shared", ".agents"]]) {
    const dir = path.join(root, folder, "skills", "formatter");
    await fs.cp(src, dir, { recursive: true });
    assert.equal((await inspectTools({ kind })).entries[0].name, "formatter");
    const checkpoint = await apply({ kind: "sync", source: { kind }, keys: ["skill:formatter"] });
    await undo(checkpoint);
    assert.equal(await read(path.join(dir, "SKILL.md")), skill("2"));
  }
  await fs.writeFile(path.join(src, ".env"), "");
  await assert.rejects(preview({ kind: "skill", directory: src }), /private/);
  await fs.unlink(path.join(src, ".env"));
  await fs.symlink(src, path.join(src, "linked"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(preview({ kind: "skill", directory: src }), /Linked/);
  await fs.unlink(path.join(src, "linked"));
  await fs.writeFile(file, "[broken\n");
  await assert.rejects(preview(http), /config.toml/);
  assert.equal(await read(file), "[broken\n");
  await fs.writeFile(file, original);
  const missing = getAppPaths().masterKeyFile;
  const enabled = await apply(toggle("mcp:other", true));
  await fs.rename(missing, missing + ".held");
  try {
    await assert.rejects(undo(enabled), /cannot verify/i);
    await assert.rejects(fs.access(missing));
    assert.equal(await read(file), edited);
  } finally {
    await fs.rename(missing + ".held", missing);
  }
  await undo(enabled);
  const npm = { kind: "mcp", name: "filesystem", replace: false, definition: {
    transport: "npm", package: "@modelcontextprotocol/server-filesystem", version: "2025.8.21", args: [], envVars: []
  } };
  const originalPath = process.env.PATH;
  if (process.platform === "win32" || process.platform === "linux") {
    process.env.PATH = path.join(root, "empty");
    try { await assert.rejects(apply(npm), /must be on PATH/); }
    finally { process.env.PATH = originalPath; }
    assert.equal(await read(file), original);
    assert.equal(await find("mcp:filesystem"), undefined);
  }
  if (process.argv.includes("--network")) {
    const added = await apply(npm);
    assert.deepEqual((await find("mcp:filesystem")).definition, npm.definition);
    assert((await find("mcp:filesystem")).checks.every(c => c.status === "ok"));
    const previousBin = readToolConfig(await read(file)).servers.filesystem.args[0];
    const update = { ...npm, replace: true, definition: { ...npm.definition, version: "2025.12.18" } };
    const updated = await apply(update);
    assert.deepEqual((await find("mcp:filesystem")).definition, update.definition);
    assert.notEqual(readToolConfig(await read(file)).servers.filesystem.args[0], previousBin);
    await undo(updated);
    assert.equal(readToolConfig(await read(file)).servers.filesystem.args[0], previousBin);
    assert((await fs.stat(previousBin)).isFile());
    await undo(added);
    assert.equal(await read(file), original);
  }
  await softDeleteProfile(b.id);
  await assert.rejects(preview(selected), /active/);
  await assert.rejects(previewToolChange({ profileId: "../", change: http }));
  console.log("Tool manager checks passed" + (process.argv.includes("--network") ? " including npm." : "."));
} finally {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
}
