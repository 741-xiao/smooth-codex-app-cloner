import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs/promises";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { _electron as electron } from "playwright-core";
import { agentTestEnvironment } from "./agent-test-environment.mjs";

const execute = promisify(execFile);

class Workspace {
  constructor(app, page, root, shots) { Object.assign(this, { app, page, root, shots }); }
  button(name) { return this.page.getByRole("button", { name, exact: true }); }
  async answer(accept = true) {
    await this.app.evaluate(({ dialog }, value) => {
      const original = dialog.showMessageBox;
      dialog.showMessageBox = async (_window, options) => {
        dialog.showMessageBox = original;
        if (options.defaultId !== 0 || options.cancelId !== 0 || !options.detail) throw new Error("Unsafe dialog defaults.");
        return { response: value ? 1 : 0, checkboxChecked: false };
      };
    }, accept);
  }
  async pick(dir) {
    await this.app.evaluate(({ dialog }, directory) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = async () => {
        dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [directory] };
      };
    }, dir);
  }
  async capture(name) {
    const overflow = await this.page.evaluate(() => document.body.scrollHeight > window.innerHeight ||
      document.body.scrollWidth > window.innerWidth || [...document.querySelectorAll("main, section, dialog[open]")].some(element =>
        element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 2 && getComputedStyle(element).overflowX !== "hidden"));
    assert.equal(overflow, false, "Horizontal overflow: " + name);
    if (this.shots) await this.page.screenshot({ path: path.join(this.shots, name + ".png"), scale: "css", timeout: 8000 });
  }
  async confirm(preview = true) {
    if (preview) await this.button("预览变更").click();
    await this.answer();
    await this.button("确认并应用").click();
    await this.page.getByRole("dialog", { name: "预览变更" }).waitFor({ state: "hidden" });
    await this.button("恢复上次变更前的状态").waitFor();
  }
  async tools() {
    const page = this.page;
    await this.button("Skills & MCP").click();
    const destination = page.getByRole("combobox", { name: "目标配置" });
    await destination.selectOption("primary");
    await this.button("安装 MCP").click();
    await page.getByLabel("服务名称").fill("local-tools");
    await page.getByLabel("可执行程序或绝对路径").fill("node");
    await page.getByLabel("启动参数，每行一个").fill("tool.js");
    await page.getByText("超时与启动要求", { exact: true }).click();
    await page.getByLabel("启动超时（秒）").fill("15");
    await this.button("预览变更").click();
    await this.button("确认并应用").waitFor();
    await this.capture("preview");
    await this.answer(false);
    await this.button("确认并应用").click();
    await this.button("预览变更").waitFor();
    const configPath = path.join(this.root, ".codex-profiles", "primary", "codex-home", "config.toml");
    assert.equal(await fs.readFile(configPath, "utf8"), "# preserve\n");
    assert.equal(await page.getByLabel("服务名称").inputValue(), "local-tools");
    await this.confirm();
    const toggle = page.getByRole("switch", { name: "local-tools" });
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute("aria-checked"), "true");
    await toggle.click();
    await this.confirm(false);
    await page.getByRole("switch", { name: "local-tools", checked: false }).waitFor();
    await this.answer();
    await this.button("恢复上次变更前的状态").click();
    await page.getByRole("switch", { name: "local-tools", checked: true }).waitFor();
    await this.pick(path.join(this.root, "local-skill"));
    await this.button("安装 Skill").click();
    await this.confirm(false);
    await page.getByRole("switch", { name: "local-skill" }).waitFor();
    await page.getByRole("combobox", { name: "对比来源" }).selectOption("second");
    await page.getByRole("checkbox", { name: "同步 mcp:other" }).check();
    await page.getByRole("button", { name: /MCP other/ }).click();
    await this.capture("comparison");
    await this.button("预览同步 (1)").click();
    await this.confirm(false);
    await page.getByRole("switch", { name: "other" }).waitFor();
    assert.equal(await page.getByRole("switch", { name: "unselected" }).count(), 0);
    await page.getByRole("searchbox", { name: "搜索工具" }).fill("other");
    assert.equal(await toggle.count(), 0);
    await this.capture("search");
    const text = await fs.readFile(configPath, "utf8");
    assert.match(text, /other/);
    assert.match(text, /startup_timeout_sec = 15/);
    assert(!text.includes("unselected"));
  }
  async agents() {
    const page = this.page;
    await this.capture("editor");
    await page.getByLabel("编排名称").fill("协作验证");
    await this.pick(path.join(this.root, "repo"));
    await this.button("选择项目").click();
    await page.getByLabel("任务名称").fill("准备");
    await page.getByLabel("自定义角色").fill("tester");
    await page.getByLabel("任务指令").fill("job-a");
    await this.button("添加任务").click();
    await page.getByLabel("任务名称").fill("检查");
    await page.getByLabel("任务指令").fill("job-child");
    await page.getByRole("checkbox", { name: "准备" }).check();
    await page.getByRole("checkbox", { name: /把直接依赖/ }).check();
    await page.getByRole("checkbox", { name: "执行前审批" }).uncheck();
    await this.capture("dependencies");
    await this.button("保存编排").click();
    await this.button("启动").waitFor();
    await this.answer();
    await this.button("启动").click();
    await this.button("批准").waitFor();
    await this.capture("approval");
    await this.answer();
    await this.button("批准").click();
    await page.getByText(/2 \/ 2 成功/).waitFor();
    await page.getByRole("button", { name: /检查.*成功/ }).click();
    await page.getByText("result-child").waitFor();
    await this.capture("completed");
    await this.button("复用编排").click();
    assert.equal(await page.getByLabel("任务指令").inputValue(), "job-a");
  }
}

async function testWindow(name) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "codex-manager-ui-"));
  const userData = path.join(root, "electron");
  const shots = process.env.SMOOTH_UI_SCREENSHOTS;
  const issues = [];
  let app, page;
  try {
    await agentTestEnvironment(root);
    const { createProfileRecord } = await import("../dist-electron/main/registry.js");
    await fs.mkdir(userData);
    if (shots) await fs.mkdir(shots, { recursive: true });
    for (const profileName of ["Primary", "Second"]) {
      const profile = await createProfileRecord({
        name: profileName, authMode: "chatgpt_account", codexAppPath: path.join(root, "uninstalled.exe"),
        provider: { type: "official_openai", displayName: "Local", model: "local" }
      });
      await fs.writeFile(path.join(profile.paths.codexHome, "config.toml"), profileName === "Primary" ?
        "# preserve\n" : "[mcp_servers.other]\ncommand='node'\n[mcp_servers.unselected]\ncommand='node'\n");
    }
    const local = path.join(root, "local-skill");
    await fs.mkdir(local);
    await fs.writeFile(path.join(local, "SKILL.md"), "---\nname: local-skill\ndescription: Local test\n---\n");
    const repo = path.join(root, "repo");
    await execute("git", ["init", "-b", "main", repo]);
    await execute("git", ["-C", repo, "commit", "--allow-empty", "-m", "initial"]);
    const bootstrap = path.join(root, "test.cjs");
    const base = process.env.SMOOTH_TEST_ASAR ? pathToFileURL(path.resolve(process.env.SMOOTH_TEST_ASAR) + path.sep) :
      new URL("../", import.meta.url);
    const entry = new URL("dist-electron/main/index.js", base).href;
    await fs.writeFile(bootstrap, [
      'const { app } = require("electron");',
      'app.setPath("userData", ' + JSON.stringify(userData) + ');',
      'app.on("browser-window-created", (_, window) => { window.hide(); window.webContents.setBackgroundThrottling(false); });',
      'globalThis.fetch = async () => { throw new Error("Offline UI check"); };',
      'void import(' + JSON.stringify(entry) + ');'
    ].join("\n"));
    const env = { ...process.env, APPDATA: path.join(root, "AppData", "Roaming"), LOCALAPPDATA: path.join(root, "AppData", "Local") };
    for (const key of ["VITE_DEV_SERVER_URL", "ELECTRON_RUN_AS_NODE", "CODEX_PROFILE_MANAGER_UPDATE_URL"]) delete env[key];
    const executablePath = process.env.SMOOTH_TEST_ELECTRON || (await import("electron")).default;
    app = await electron.launch({
      executablePath, args: [bootstrap, "--lang=zh-CN", "--user-data-dir=" + userData], env, timeout: 30000
    });
    page = await app.firstWindow({ timeout: 20000 });
    page.setDefaultTimeout(15000);
    page.on("pageerror", error => issues.push(error.message));
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setSize(1040, 680); });
    await page.waitForURL(new URL("dist/index.html", base).href);
    await page.evaluate(() => localStorage.setItem("codex-profile-manager-language", "zh"));
    await page.reload();
    const workspace = new Workspace(app, page, root, shots);
    await page.getByRole("button", { name: /Primary/ }).waitFor();
    await workspace.button("协作与工具").click();
    await workspace.button("保存编排").waitFor();
    await workspace[name]();
    assert.deepEqual(issues, []);
    console.log("Electron UI passed: " + name);
  } catch (error) {
    if (page && shots) await page.screenshot({ path: path.join(shots, name + "-error.png"), scale: "css", timeout: 5000 }).catch(() => {});
    throw error;
  } finally {
    if (app) {
      await app.evaluate(({ BrowserWindow }) => { for (const win of BrowserWindow.getAllWindows()) win.destroy(); }).catch(() => {});
      await app.close().catch(() => {});
    }
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}

const scenario = process.argv[2];
if (!scenario) {
  const outcomes = await Promise.allSettled(["tools", "agents"].map(async name => {
    const { stdout } = await execute(process.execPath, [fileURLToPath(import.meta.url), name], { windowsHide: true });
    console.log(stdout.trim());
  }));
  for (const result of outcomes) if (result.status === "rejected") {
    process.exitCode = 1;
    console.error(result.reason.stderr || result.reason.message);
  }
} else {
  await testWindow(scenario);
}
