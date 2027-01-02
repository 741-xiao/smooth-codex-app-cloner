import { dialog, ipcMain, type BrowserWindow } from "electron";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  approveAgentTask, cancelAgentRun, controlAgentTask, createAgentRun, getAgentRun, hasActiveAgents,
  listAgentRuns, manageAgentWorktree, pauseAgentRun, rejectAgentTask, retryAgentTask, startAgentRun, stopActiveAgents
} from "./agent-scheduler.js";
import {
  applyToolChange, inspectTools, listMcpServers, listSkills, previewToolChange, restoreToolChange
} from "./skills-service.js";
import type { AnnouncementLocale, CreateAgentRunInput, ToolChangeRequest } from "../shared/types.js";

let mutations = 0;
let closing = false;
let language: AnnouncementLocale = "zh";
export function setWorkspaceLanguage(locale: AnnouncementLocale): void { language = locale; }
const t = (zh: string, en: string, ru: string) => language === "zh" ? zh : language === "ru" ? ru : en;
const canceled = () => new Error("ACTION_CANCELED");

async function confirm(window: BrowserWindow, message: string, detail: string): Promise<void> {
  const { response } = await dialog.showMessageBox(window, {
    type: "warning", title: "smooth", message, detail, defaultId: 0, cancelId: 0,
    buttons: [t("返回", "Back", "Назад"), t("确认继续", "Confirm", "Подтвердить")], noLink: true
  });
  if (response !== 1 || window.isDestroyed()) throw canceled();
}

export function guardWorkspaceClose(window: BrowserWindow): void {
  window.on("close", event => {
    if (closing) { event.preventDefault(); return; }
    if (mutations) {
      event.preventDefault();
      void dialog.showMessageBox(window, { message: t("操作正在保存，请稍后再关闭。", "Saving changes. Close again shortly.", "Идёт сохранение. Повторите позже.") });
      return;
    }
    if (!hasActiveAgents()) return;
    event.preventDefault();
    closing = true;
    void (async () => {
      try {
        await confirm(window, t("停止所有活动任务并退出？", "Stop all active tasks and exit?", "Остановить задачи и выйти?"),
          t("将取消队列并结束运行中的进程。保留工作树和记录，之后可重试。",
            "The queue and active processes will stop. Worktrees and history remain available for retry.",
            "Очередь и процессы будут остановлены. Рабочие деревья и история сохранятся."));
        await stopActiveAgents();
        closing = false;
        window.close();
      } catch (error) {
        if (error instanceof Error && error.message !== "ACTION_CANCELED") {
          await dialog.showMessageBox(window, { type: "error", message: error.message });
        }
      } finally { closing = false; }
    })();
  });
}

export function registerWorkspaceIpc(getWindow: () => BrowserWindow | null, entryFile: string): void {
  const chosenSkills = new Set<string>();
  function bind<A extends unknown[], R>(channel: string, action: (window: BrowserWindow, ...args: A) => Promise<R>, writing = false) {
    ipcMain.handle(channel, async (event, ...args: A) => {
      const window = getWindow();
      const frame = event.senderFrame;
      if (!window || !frame || window.webContents !== event.sender || frame !== event.sender.mainFrame) throw canceled();
      const url = new URL(frame.url);
      const dev = process.env.VITE_DEV_SERVER_URL;
      const allowed = dev ? url.origin === new URL(dev).origin :
        url.protocol === "file:" && !path.relative(fileURLToPath(url), entryFile);
      if (!allowed || closing) throw canceled();
      if (writing) mutations++;
      try { return await action(window, ...args); }
      finally { if (writing) mutations--; }
    });
  }

  bind("workspace:pick", async (window, kind: "skill" | "project") => {
    const result = await dialog.showOpenDialog(window, {
      title: kind === "skill" ? t("选择包含 SKILL.md 的目录", "Choose a folder containing SKILL.md", "Папка с SKILL.md") :
        t("选择 Git 项目根目录", "Choose Git repository root", "Корень Git-репозитория"),
      properties: ["openDirectory"]
    });
    if (result.canceled || !result.filePaths[0]) return null;
    if (kind === "skill") chosenSkills.add(result.filePaths[0]);
    return result.filePaths[0];
  });
  bind("skills:list", (_window, ...args: Parameters<typeof listSkills>) => listSkills(...args));
  bind("mcp:list", (_window, ...args: Parameters<typeof listMcpServers>) => listMcpServers(...args));
  bind("tools:inspect", (_window, ...args: Parameters<typeof inspectTools>) => inspectTools(...args));
  bind("tools:preview", (_window, request: ToolChangeRequest) => {
    if (request.change.kind === "skill" && !chosenSkills.has(request.change.directory)) throw canceled();
    return previewToolChange(request);
  });
  bind("tools:apply", (window, id: string) => applyToolChange(id, async preview => {
    await confirm(window, t("应用工具变更？", "Apply tool changes?", "Применить изменения?"), [
      preview.profileId, ...preview.items.map(item => `${item.key}  ·  ${item.action}`),
      ...preview.packages.map(pkg => "npm · " + pkg),
      t("将写入此配置并保留恢复点。工具可执行代码，只安装可信来源。",
        "This writes the selected profile and creates a restore point. Only install trusted code.",
        "Будет создана точка восстановления. Устанавливайте только доверенный код.")
    ].join("\n"));
  }), true);
  bind("tools:restore", (window, profileId: string, id: string) => restoreToolChange(profileId, id, checkpoint =>
    confirm(window, t("撤销上次工具变更？", "Undo the last change?", "Отменить последнее изменение?"),
      [profileId, ...checkpoint.keys, t("如有后续修改将停止恢复。", "Stops if files have changed.", "Остановка при конфликте.")].join("\n"))), true);

  bind("agents:list", () => listAgentRuns());
  bind("agents:get", (_window, id: string) => getAgentRun(id));
  bind("agents:create", (_window, input: CreateAgentRunInput) => createAgentRun(input), true);
  const taskActions = {
    approve: approveAgentTask,
    reject: rejectAgentTask,
    retry: retryAgentTask,
    pause: (id: string, key: string) => controlAgentTask(id, key, "pause"),
    resume: (id: string, key: string) => controlAgentTask(id, key, "resume"),
    cancel: (id: string, key: string) => controlAgentTask(id, key, "cancel"),
    archive: (id: string, key: string) => manageAgentWorktree(id, key, "archive"),
    restore: (id: string, key: string) => manageAgentWorktree(id, key, "restore")
  };
  const runActions = { start: startAgentRun, pause: pauseAgentRun, cancel: cancelAgentRun };
  async function agentAction(window: BrowserWindow, id: string, action: keyof typeof taskActions | "start", key?: string) {
    const run = await getAgentRun(id);
    const task = run?.tasks.find(item => item.id === key);
    if (!run || run.legacy || key !== undefined && !task) throw canceled();
    const actions = {
      start: t("开始或继续调度", "Start or resume", "Начать или продолжить"),
      approve: t("批准任务", "Approve task", "Одобрить задачу"),
      reject: t("拒绝任务", "Reject task", "Отклонить задачу"),
      retry: t("重试任务", "Retry task", "Повторить задачу"),
      resume: t("重新执行暂停的任务", "Resume task", "Возобновить задачу"),
      pause: task ? t("暂停任务", "Pause task", "Приостановить задачу") : t("暂停派发", "Pause scheduling", "Приостановить очередь"),
      cancel: t("取消执行", "Cancel execution", "Отменить выполнение"),
      archive: t("归档工作树", "Archive worktree", "Архивировать дерево"),
      restore: t("恢复工作树", "Restore worktree", "Восстановить дерево")
    };
    const effect = action === "archive" || action === "restore" ?
      t("只移除干净的工作树，保留 Git 分支，可从分支恢复。", "Only clean worktrees can be archived. The Git branch is kept for restore.", "Ветка сохраняется для восстановления чистого дерева.") :
      action === "pause" && !task ?
        t("已运行的任务继续执行，可随时恢复派发。", "Running tasks will finish. Resume dispatch at any time.", "Текущие задачи завершатся. Очередь можно возобновить.") :
      ["cancel", "pause", "reject"].includes(action) ?
        t("已派发的目标进程会结束，保留工作树。恢复或重试时从头执行。",
          "Targeted processes will stop. Worktrees remain. Resume or retry starts the task over.",
          "Процессы остановятся. Деревья сохранятся. Повтор начнётся с начала.") :
        t("调用所选配置的 Codex 可能产生费用。独立任务使用 Git 工作树。可取消任务，已发生的请求无法撤回。",
          "Codex calls may incur costs. Isolated tasks use Git worktrees. You can cancel future work, not requests already sent.",
          "Вызовы Codex могут быть платными. Задачи используют рабочие деревья. Отмена не отзывает отправленные запросы.");
    const profiles = [...new Set((task ? [task] : run.tasks).map(item => item.profileId))].join(", ");
    const shared = (task ? [task] : run.tasks).some(item => item.shareResults && item.dependsOn?.length);
    await confirm(window, actions[action] + "?", [
      run.name, task?.title, profiles, task?.worktreePath ?? run.projectPath, effect, shared &&
        t("已允许将直接依赖的结果传给选定配置。", "Direct results will be shared with selected profiles.", "Результаты зависимостей будут переданы профилям.")
    ].filter(Boolean).join("\n"));
    if (task && action !== "start") return taskActions[action](id, task.id);
    if (action === "start" || action === "pause" || action === "cancel") return runActions[action](id);
    throw canceled();
  }
  for (const verb of ["start", "pause", "cancel"] as const) {
    bind("agents:" + verb, (window, id: string) => agentAction(window, id, verb), true);
  }
  for (const verb of ["approve", "reject", "retry"] as const) {
    bind(`agents:${verb}-task`, (window, id: string, key: string) => agentAction(window, id, verb, key), true);
  }
  bind("agents:control-task", (window, id: string, key: string, action: "pause" | "resume" | "cancel") => {
    if (!key || !["pause", "resume", "cancel"].includes(action)) throw canceled();
    return agentAction(window, id, action, key);
  }, true);
  bind("agents:worktree", (window, id: string, key: string, action: "archive" | "restore") => {
    if (!key || !["archive", "restore"].includes(action)) throw canceled();
    return agentAction(window, id, action, key);
  }, true);
}
