import path from "node:path";
import fs from "node:fs/promises";
import os from "node:os";

/** A test-only CLI exercises pipes, exit codes and process-tree cancellation without a model request. */
export async function agentTestEnvironment(root) {
  if (path.dirname(root) !== os.tmpdir() || !path.basename(root).startsWith("codex-manager-")) {
    throw new Error("Expected a dedicated temporary test root.");
  }
  const bin = path.join(root, "test-bin");
  await fs.mkdir(bin);
  Object.assign(process.env, {
    CODEX_PROFILE_MANAGER_HOME_OVERRIDE: root, CODEX_HOME: path.join(root, ".codex"),
    XDG_CONFIG_HOME: path.join(root, ".config"), USERPROFILE: root, HOME: root,
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(root, "gitconfig"),
    GIT_AUTHOR_NAME: "Local Test", GIT_COMMITTER_NAME: "Local Test",
    GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_EMAIL: "test@example.invalid",
    PATH: bin + path.delimiter + process.env.PATH
  });
  const executable = path.join(bin, process.platform === "win32" ? "codex.cmd" : "codex");
  await fs.writeFile(executable, process.platform === "win32" ?
    `@echo off\r\n"${process.execPath}" "%~dp0worker.cjs" %*\r\n` :
    `#!/bin/sh\nexec "${process.execPath}" "${bin}/worker.cjs" "$@"\n`, { mode: 0o700 });
  await fs.writeFile(path.join(bin, "worker.cjs"), String.raw`
    const fs = require("node:fs"), path = require("node:path");
    const args = process.argv.slice(2);
    if (args[0] !== "exec" || !args.includes("--ephemeral") || !args.includes("--json") || args.at(-1) !== "-") process.exit(11);
    const input = fs.readFileSync(0, "utf8");
    const tag = /job-(\w+)/.exec(input)?.[1] || "smoke";
    const file = path.join(__dirname, "trace.jsonl");
    const info = {
      tag, pid: process.pid, sandbox: args[args.indexOf("--sandbox") + 1],
      cwd: process.cwd(), home: process.env.CODEX_HOME,
      leaked: !!process.env.SMOOTH_TEST_PRIVATE, role: input.includes("Role: tester"), shared: input.includes("result-a")
    };
    fs.appendFileSync(file, JSON.stringify(info) + "\n");
    if (tag === "fail" && !fs.existsSync(path.join(__dirname, "recovered"))) process.exit(5);
    if (tag === "bad") process.exit(0);
    const ms = tag.startsWith("hold") ? 45000 : tag === "slow" ? 1200 : 100;
    setTimeout(() => {
      console.error("diagnostic-must-stay-private");
      console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "result-" + tag } }));
      console.log(JSON.stringify({ type: "turn.completed" }));
    }, ms);
  `);
  const { locateExecutable } = await import("../dist-electron/main/executable-lookup.js");
  if (await locateExecutable("codex") !== executable) throw new Error("Test CLI was not isolated.");
  return {
    bin,
    trace: async () => (await fs.readFile(path.join(bin, "trace.jsonl"), "utf8").catch(() => ""))
      .split("\n").filter(Boolean).map(line => JSON.parse(line))
  };
}
