import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { agentTestEnvironment } from "./agent-test-environment.mjs";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "codex-manager-agents-"));
const test = await agentTestEnvironment(root);
process.env.SMOOTH_TEST_PRIVATE = "test-only";
const agents = await import("../dist-electron/main/agent-scheduler.js");
const { storeAgentRun, loadAgentRuns } = await import("../dist-electron/main/agent-store.js");
const { createProfileRecord, softDeleteProfile } = await import("../dist-electron/main/registry.js");
const { getAppPaths } = await import("../dist-electron/main/paths.js");
const { listWorktrees, removeWorktree } = await import("../dist-electron/main/worktree-service.js");
const git = (...args) => promisify(execFile)("git", args);
const repo = path.join(root, "测试 项目");
const profile = name => createProfileRecord({
  name, authMode: "chatgpt_account", codexAppPath: path.join(root, "uninstalled.exe"),
  provider: { type: "official_openai", displayName: "Local", model: "local" }
});
async function until(read, accept, hint, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const next = await read();
    if (accept(next)) return next;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error("Timed out: " + hint);
}
const wait = (id, state) => until(() => agents.getAgentRun(id), run => run.state === state, state);
const traced = tag => until(test.trace, events => events.some(item => item.tag === tag), tag);
const running = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

try {
  const a = await profile("Agent A");
  const b = await profile("Agent B");
  await git("init", "-b", "main", repo);
  await fs.writeFile(path.join(repo, ".gitignore"), "ignored.txt\n");
  await git("-C", repo, "add", ".");
  await git("-C", repo, "commit", "-m", "start");
  await fs.writeFile(path.join(repo, "uncommitted.txt"), "local");
  const legacyPath = path.join(getAppPaths().appDataDir, "agent-runs.json");
  const legacy = JSON.stringify([{ name: "older", createdAt: new Date().toISOString(), tasks: [], state: "RUNNING" }]);
  await fs.writeFile(legacyPath, legacy);
  assert((await agents.listAgentRuns())[0].legacy);
  const spec = (id, override = {}) => ({
    id, title: id, prompt: "job-" + id, profileId: a.id, role: "tester", requiresApproval: false, ...override
  });
  const create = (tasks, maxParallel = 2) => agents.createAgentRun({ name: "local-check", projectPath: repo, tasks, maxParallel });
  await assert.rejects(create([spec("a", { command: "unexpected" })]), /specification/);
  await assert.rejects(create([spec("a", { worktreePath: root })]), /specification/);
  await assert.rejects(create([spec("a", { dependsOn: ["b"] }), spec("b", { dependsOn: ["a"] })]), /cycle/);
  await assert.rejects(create([spec("a", { dependsOn: ["x"] })]), /Unknown/);
  await assert.rejects(create([spec("a"), spec("a")]), /unique/);
  await assert.rejects(create([spec("a")], 9), /specification/);
  const privateRepo = path.join(a.paths.codexHome, "private-test");
  await git("init", "-b", "main", privateRepo);
  await git("-C", privateRepo, "commit", "--allow-empty", "-m", "private");
  await assert.rejects(agents.createAgentRun({ name: "private", projectPath: privateRepo, tasks: [spec("a")] }), /data directories/);
  const config = path.join(a.paths.codexHome, "config.toml");
  await fs.writeFile(config, 'model_provider = "different"\n');
  const mismatch = await create([spec("mismatch", { isolated: false })]);
  await agents.startAgentRun(mismatch.id);
  assert.match((await wait(mismatch.id, "FAILED")).tasks[0].error, /disagree/);
  assert.equal((await test.trace()).length, 0);
  await fs.unlink(config);
  const run = await create([
    spec("a"), spec("slow", { profileId: b.id }),
    spec("child", { dependsOn: ["a"], shareResults: true, profileId: b.id }),
    spec("gate", { requiresApproval: true, isolated: false }),
    spec("dependent", { dependsOn: ["gate", "child"], isolated: false })
  ]);
  const launched = await agents.startAgentRun(run.id);
  assert.equal(launched.tasks.filter(t => t.state === "RUNNING").length, 2);
  assert.equal(launched.tasks[3].state, "WAITING_APPROVAL");
  const paused = await wait(run.id, "WAITING_APPROVAL");
  assert.deepEqual(paused.tasks.map(t => t.state), ["SUCCESS", "SUCCESS", "SUCCESS", "WAITING_APPROVAL", "PENDING"]);
  assert.equal(new Set(paused.tasks.slice(0, 3).map(task => task.worktreePath)).size, 3);
  assert.equal((await listWorktrees(repo)).length, 4);
  const events = await test.trace();
  assert.equal(events.length, 3);
  assert(events.every(event => !event.leaked && event.role && event.sandbox === "workspace-write"));
  assert.equal(events.find(event => event.tag === "child").shared, true);
  assert.equal(events.find(event => event.tag === "child").home, b.paths.codexHome);
  assert.equal(events.find(event => event.tag === "a").home, a.paths.codexHome);
  const tree = paused.tasks[0].worktreePath;
  await assert.rejects(removeWorktree({ repositoryPath: repo, worktreePath: tree, force: true }), /owning Agent/);
  await assert.rejects(fs.access(path.join(tree, "uncommitted.txt")));
  await agents.approveAgentTask(run.id, "gate");
  const done = await wait(run.id, "SUCCESS");
  assert.equal(done.tasks[0].output, "result-a");
  assert(!JSON.stringify(done).includes("diagnostic-must-stay-private"));
  assert.equal((await test.trace()).find(event => event.tag === "gate").sandbox, "read-only");
  await fs.writeFile(path.join(tree, "ignored.txt"), "preserve");
  await assert.rejects(agents.manageAgentWorktree(run.id, "a", "archive"), /uncommitted/);
  await fs.unlink(path.join(tree, "ignored.txt"));
  const archived = await agents.manageAgentWorktree(run.id, "a", "archive");
  assert.equal(archived.tasks[0].archived, true);
  await assert.rejects(fs.access(tree));
  const restored = await agents.manageAgentWorktree(run.id, "a", "restore");
  assert.equal(restored.tasks[0].archived, false);
  assert.equal(restored.tasks[0].worktreeBranch, paused.tasks[0].worktreeBranch);
  assert.equal((await listWorktrees(repo)).length, 4);

  const fail = await create([spec("grand", { dependsOn: ["next"] }), spec("next", { dependsOn: ["fail"] }),
    spec("fail", { requiresApproval: true }), spec("independent", { isolated: false })]);
  await agents.startAgentRun(fail.id);
  await agents.approveAgentTask(fail.id, "fail");
  const failed = await wait(fail.id, "FAILED");
  assert.deepEqual(failed.tasks.map(t => t.state), ["BLOCKED", "BLOCKED", "FAILED", "SUCCESS"]);
  await fs.writeFile(path.join(test.bin, "recovered"), "");
  const retry = await agents.retryAgentTask(fail.id, "fail");
  assert.equal(retry.tasks[2].state, "WAITING_APPROVAL");
  await agents.approveAgentTask(fail.id, "fail");
  const recovered = await wait(fail.id, "SUCCESS");
  assert.deepEqual(recovered.tasks.map(t => t.attempts), [1, 1, 2, 1]);
  assert.equal(recovered.tasks[2].worktreePath, failed.tasks[2].worktreePath);
  const drain = await create([spec("one", { isolated: false }), spec("two", { isolated: false })], 1);
  await agents.startAgentRun(drain.id);
  await agents.pauseAgentRun(drain.id);
  const held = await until(() => agents.getAgentRun(drain.id), current => current.tasks[0].state === "SUCCESS", "paused dispatch");
  assert.equal(held.state, "PAUSED");
  assert.equal(held.tasks[1].attempts, 0);
  await agents.startAgentRun(drain.id);
  await wait(drain.id, "SUCCESS");
  // A directory at the state destination makes atomic rename fail even for an administrator.
  const disk = await create([spec("slow", { isolated: false }), spec("afterdisk", { isolated: false })], 1);
  await agents.startAgentRun(disk.id);
  const saved = path.join(getAppPaths().appDataDir, "agent-runs", disk.id + ".enc");
  await fs.rename(saved, saved + ".held");
  await fs.mkdir(saved);
  try {
    const pending = await until(() => agents.getAgentRun(disk.id), item => item.savePending, "retained progress");
    assert.equal(pending.state, "PAUSED");
    assert.equal(pending.tasks[0].state, "SUCCESS");
    assert.equal(pending.tasks[1].attempts, 0);
    assert((await agents.listAgentRuns()).find(item => item.id === disk.id).savePending);
  } finally {
    await fs.rmdir(saved);
    await fs.rename(saved + ".held", saved);
  }
  assert.equal((await agents.listAgentRuns()).find(item => item.id === disk.id).savePending, false);
  await agents.startAgentRun(disk.id);
  assert.deepEqual((await wait(disk.id, "SUCCESS")).tasks.map(item => item.attempts), [1, 1]);
  const reject = await create([spec("no", { requiresApproval: true })]);
  await agents.startAgentRun(reject.id);
  assert.equal((await agents.rejectAgentTask(reject.id, "no")).state, "FAILED");
  assert.equal((await agents.retryAgentTask(reject.id, "no")).state, "WAITING_APPROVAL");
  await agents.cancelAgentRun(reject.id);
  const bad = await create([spec("bad", { isolated: false })]);
  await agents.startAgentRun(bad.id);
  assert.equal((await wait(bad.id, "FAILED")).tasks[0].exitCode, 0);

  const stop = await create([spec("hold1", { isolated: false }), spec("hold2", { isolated: false }), spec("hold3", { isolated: false })]);
  await agents.startAgentRun(stop.id);
  await traced("hold1");
  await traced("hold2");
  assert(!(await test.trace()).some(item => item.tag === "hold3"));
  await agents.controlAgentTask(stop.id, "hold1", "pause");
  await traced("hold3");
  assert.equal((await agents.getAgentRun(stop.id)).tasks[0].state, "PAUSED");
  await agents.controlAgentTask(stop.id, "hold1", "resume");
  await agents.controlAgentTask(stop.id, "hold3", "cancel");
  await until(test.trace, events => events.filter(e => e.tag === "hold1").length === 2, "resume");
  await agents.cancelAgentRun(stop.id);
  const stopped = await wait(stop.id, "CANCELED");
  assert(stopped.tasks.every(t => t.state === "CANCELED"));
  for (const event of (await test.trace()).filter(e => e.tag.startsWith("hold"))) assert(!running(event.pid));
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal((await agents.getAgentRun(stop.id)).state, "CANCELED");
  await softDeleteProfile(b.id);
  await assert.rejects(create([spec("b", { profileId: b.id })]), /active/);
  const history = path.join(getAppPaths().appDataDir, "agent-runs", run.id + ".enc");
  assert(!/job-a|result-a|tester/.test(await fs.readFile(history, "utf8")));
  assert.equal(await fs.readFile(legacyPath, "utf8"), legacy);
  await storeAgentRun(launched);
  const interrupted = (await loadAgentRuns()).find(item => item.id === launched.id);
  assert.equal(interrupted.state, "PAUSED");
  assert.equal(interrupted.tasks[0].state, "FAILED");
  assert.equal(await fs.readFile(path.join(repo, "uncommitted.txt"), "utf8"), "local");
  console.log("Agent scheduler checks passed with isolated CLI processes and Git worktrees.");
} finally {
  await agents.stopActiveAgents();
  await fs.rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
}
