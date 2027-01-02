import { useEffect, useState } from "react";
import { Archive, Check, ChevronDown, Copy, FolderOpen, GitBranch, Pause, Play, Plus, RefreshCcw, RotateCcw, Square, X } from "lucide-react";
import type { AgentRun, AgentTaskRecord, AgentTaskState, CreateAgentRunInput } from "../../shared/types";
import { AgentEditor } from "./AgentEditor";
import { Notice, WorkspaceDialog, problem, words, type ManagerProps, type Translate } from "./common";

function statusLabel(state: AgentTaskState, t: Translate): string {
  const labels: Record<AgentTaskState, string> = {
    PENDING: t("待执行", "Pending", "Ожидает"), READY: t("就绪", "Ready", "Готово"),
    RUNNING: t("执行中", "Running", "В работе"), WAITING_APPROVAL: t("待审批", "Needs approval", "Ожидает одобрения"),
    PAUSED: t("已暂停", "Paused", "Пауза"), CANCELING: t("停止中", "Stopping", "Остановка"),
    SUCCESS: t("成功", "Succeeded", "Успех"), FAILED: t("失败", "Failed", "Ошибка"),
    CANCELED: t("已取消", "Canceled", "Отменено"), BLOCKED: t("依赖未通过", "Blocked", "Заблокировано")
  };
  return labels[state];
}

function State({ state, t }: { state: AgentTaskState; t: Translate }) {
  return <span className={`ws-pill state-${state}`}>{statusLabel(state, t)}</span>;
}

function draftFrom(run: AgentRun): CreateAgentRunInput {
  return {
    name: run.name, projectPath: run.projectPath, maxParallel: run.maxParallel,
    tasks: run.tasks.map(({ id, title, role, prompt, profileId, isolated, dependsOn, requiresApproval, shareResults }) =>
      ({ id, title, role, prompt, profileId, isolated, dependsOn, requiresApproval, shareResults }))
  };
}

const complete = (run: AgentRun) => ["SUCCESS", "FAILED", "CANCELED"].includes(run.state);
type Operate = (action: () => Promise<AgentRun>) => void;

function TaskView({ run, task, t, profileName, busy, operate, onError }: {
  run: AgentRun; task: AgentTaskRecord; t: Translate; profileName: string; busy: boolean;
  operate: Operate; onError: (error: unknown) => void;
}) {
  const api = window.codexProfileManager;
  const [expanded, setExpanded] = useState(false);
  const [diff, setDiff] = useState<string>();
  const waiting = task.state === "WAITING_APPROVAL";
  const stopped = task.state === "FAILED" || task.state === "CANCELED";
  const canControl = !!run.startedAt && !complete(run) && run.state !== "CANCELING";
  const dependencies = task.dependsOn?.map(id => run.tasks.find(item => item.id === id)?.title).join(", ");
  const open = expanded || waiting;
  const control = (action: "pause" | "resume" | "cancel") => operate(() => api.controlAgentTask(run.id, task.id, action));
  const treePath = task.worktreePath;
  async function showDiff(worktreePath: string) {
    try {
      const [unstaged, staged] = await Promise.all([api.getWorktreeDiff({ worktreePath }), api.getWorktreeDiff({ worktreePath, staged: true })]);
      setDiff([unstaged, staged && t("已暂存", "Staged", "В индексе") + "\n" + staged].filter(Boolean).join("\n") ||
        t("没有待提交的更改", "No pending changes", "Нет изменений"));
    } catch (reason) { onError(reason); }
  }
  return <section className={`ws-task ${waiting ? "waiting" : ""}`}>
    <div className="ws-line">
      <button type="button" className="ws-entry ws-grow" aria-expanded={open} onClick={() => setExpanded(!expanded)} disabled={waiting}>
        <ChevronDown size={15} /><strong>{task.title}</strong><State state={task.state} t={t} />
      </button>
      <span className="ws-subtle">{profileName} · {t("尝试", "Attempts", "Попытки")} {task.attempts}</span>
    </div>
    <div className="ws-line ws-task-meta">
      <span>{task.isolated ? t("独立工作树", "Isolated worktree", "Отдельное дерево") : t("共享目录只读", "Shared read-only", "Только чтение")}</span>
      {task.requiresApproval && <span>{task.approved ? t("已审批", "Approved", "Одобрено") : t("需要审批", "Approval required", "Нужно одобрение")}</span>}
      {dependencies && <span>{t("依赖", "Depends on", "Зависит от")} · {dependencies}</span>}
      {task.shareResults && !!dependencies && <span>{t("接收依赖结果", "Receives results", "Получает результаты")}</span>}
    </div>
    {open && <div className="ws-stack ws-task-body">
      {task.role && <div className="ws-copy"><strong>{t("角色", "Role", "Роль")}</strong><p>{task.role}</p></div>}
      <div className="ws-copy"><strong>{t("任务指令", "Instructions", "Инструкции")}</strong><p>{task.prompt}</p></div>
      {task.output && <div className="ws-copy ws-result"><strong>{t("执行结果", "Result", "Результат")}</strong><p>{task.output}</p></div>}
      {task.startedAt && <span className="ws-subtle">{new Date(task.startedAt).toLocaleString()}
        {task.finishedAt && ` → ${new Date(task.finishedAt).toLocaleString()}`}
        {task.exitCode !== null && ` · exit ${task.exitCode}`}</span>}
    </div>}
    {task.error && <Notice>{problem(task.error, t)}</Notice>}
    {treePath && <div className="ws-worktree ws-stack">
      <div className="ws-line">
        <GitBranch size={13} /><code className="ws-grow">{task.worktreeBranch}</code>
        {!task.archived && <>
          <button className="ws-link" type="button" onClick={() => void api.revealPath(treePath).catch(onError)}>
            <FolderOpen size={14} />{t("定位", "Reveal", "Открыть")}
          </button>
          <button type="button" className="ws-link" onClick={() => void showDiff(treePath)}>{t("查看差异", "View diff", "Изменения")}</button>
        </>}
        {(stopped || task.state === "SUCCESS") && <button type="button" className="ws-link" disabled={busy}
          onClick={() => operate(() => api.manageAgentWorktree(run.id, task.id, task.archived ? "restore" : "archive"))}>
          {task.archived ? <RotateCcw size={13} /> : <Archive size={13} />}{task.archived ?
            t("恢复工作树", "Restore worktree", "Восстановить") : t("归档", "Archive", "В архив")}
        </button>}
      </div>
      {open && !task.archived && <code>{treePath}</code>}
    </div>}
    <div className="ws-line ws-task-actions">
      {canControl && waiting && <>
        <button type="button" className="button primary compact" disabled={busy} onClick={() => operate(() => api.approveAgentTask(run.id, task.id))}>
          <Check size={14} />{t("批准", "Approve", "Одобрить")}
        </button>
        <button type="button" className="button danger compact" disabled={busy} onClick={() => operate(() => api.rejectAgentTask(run.id, task.id))}>
          <X size={14} />{t("拒绝", "Reject", "Отклонить")}
        </button>
      </>}
      {canControl && ["PENDING", "RUNNING", "PAUSED"].includes(task.state) && <>
        <button type="button" className="button secondary compact" disabled={busy} onClick={() => control(task.state === "PAUSED" ? "resume" : "pause")}>
          {task.state === "PAUSED" ? t("恢复任务", "Resume task", "Продолжить") : t("暂停任务", "Pause task", "Приостановить")}
        </button>
        <button type="button" className="button danger compact" disabled={busy} onClick={() => control("cancel")}>{t("取消任务", "Cancel task", "Отменить")}</button>
      </>}
      {stopped && run.state !== "CANCELING" && <button type="button" className="button secondary compact" disabled={busy || task.archived}
        onClick={() => operate(() => api.retryAgentTask(run.id, task.id))}>
        <RotateCcw size={14} />{t("重试", "Retry", "Повторить")}
      </button>}
    </div>
    {diff !== undefined && <WorkspaceDialog title={task.title + " · Git diff"} busy={false} onDismiss={() => setDiff(undefined)} t={t}>
      <pre className="ws-diff">{diff}</pre>
    </WorkspaceDialog>}
  </section>;
}

export function AgentManager({ active, ...context }: ManagerProps & { active: boolean }) {
  const api = window.codexProfileManager;
  const { language, profiles } = context;
  const t = words(language);
  const [runs, setRuns] = useState<AgentRun[]>();
  const [chosen, setChosen] = useState("");
  const [editor, setEditor] = useState<CreateAgentRunInput | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const run = runs?.find(item => item.id === chosen) ?? runs?.[0];
  const editing = editor !== undefined || runs?.length === 0;

  useEffect(() => {
    if (!active || busy) return;
    let live = true;
    let timer: number | undefined;
    async function read() {
      try {
        const items = await api.listAgentRuns();
        if (!live) return;
        setRuns(items);
        if (items.some(item => !item.legacy && item.tasks.some(task => ["RUNNING", "CANCELING"].includes(task.state)))) {
          timer = window.setTimeout(read, 1100);
        }
      } catch (reason) {
        if (live) setError(problem(reason, words(language)));
      }
    }
    void read();
    return () => { live = false; window.clearTimeout(timer); };
  }, [active, api, busy, language, refresh]);

  const onError = (reason: unknown) => setError(problem(reason, t));
  const operate: Operate = action => {
    setBusy(true);
    setError("");
    void action().then(updated => {
      setRuns(items => [updated, ...(items ?? []).filter(item => item.id !== updated.id)]);
      setChosen(updated.id);
      setEditor(undefined);
    }).catch(onError).finally(() => setBusy(false));
  };
  const edit = (data: CreateAgentRunInput | null) => { setError(""); setEditor(data); };
  const pending = run?.tasks.filter(task => task.state === "WAITING_APPROVAL").length ?? 0;
  const successes = run?.tasks.filter(task => task.state === "SUCCESS").length ?? 0;
  return <div className="workspace ws-stack" aria-busy={busy}>
    {!profiles.length && <Notice kind="info">{t("需要先创建一个可用配置才能运行 Agent。", "Create a profile to run agents.", "Для работы агентов нужен профиль.")}</Notice>}
    <Notice>{error}</Notice>
    {!runs && !error && <p className="ws-subtle">{t("正在读取运行记录…", "Reading history…", "Загрузка…")}</p>}
    {editing && <AgentEditor {...context} initial={editor ?? undefined} busy={busy} onError={onError}
      onCancel={runs?.length ? () => { setEditor(undefined); setError(""); } : undefined}
      onSave={input => operate(() => api.createAgentRun(input))} />}
    {!editing && run && <>
      <div className="ws-line">
        <h3>{t("运行记录", "Runs", "Запуски")}</h3>
        <select className="ws-grow ws-run-select" aria-label={t("选择编排", "Select run", "Выбрать запуск")} disabled={busy}
          value={run.id} onChange={event => { setChosen(event.target.value); setError(""); }}>
          {runs?.map(item => <option key={item.id} value={item.id}>
            {item.name} · {statusLabel(item.state, t)} · {new Date(item.createdAt).toLocaleString()}
          </option>)}
        </select>
        <button type="button" disabled={busy} className="ws-icon" aria-label={t("刷新", "Refresh", "Обновить")} onClick={() => setRefresh(value => value + 1)}><RefreshCcw size={15} /></button>
        <button type="button" disabled={busy} className="button primary" onClick={() => edit(null)}><Plus size={14} />{t("新建协作", "New run", "Новый запуск")}</button>
      </div>
      <div className="ws-stack ws-inset">
        <div className="ws-line">
          <strong className="ws-grow">{run.name}</strong>
          <State state={run.state} t={t} />
          {!run.legacy && <button className="ws-link" type="button" disabled={busy} onClick={() => edit(draftFrom(run))}>
            <Copy size={13} />{t("复用编排", "Duplicate", "Копировать")}</button>}
        </div>
        <code>{run.projectPath} {run.baseCommit && ` · ${run.baseCommit.slice(0, 9)}`}</code>
        {run.legacy ? <Notice kind="info">{t("旧版只读摘要，原始记录保留在本机。", "Legacy summary. Original history remains on disk.", "Старая запись сохранена на диске.")}</Notice> : <>
          <progress value={successes} max={run.tasks.length} aria-label={t("成功任务数", "Succeeded tasks", "Выполнено")} />
          <div className="ws-line">
            <span className="ws-grow ws-subtle">{successes} / {run.tasks.length} {t("成功", "succeeded", "готово")} · {t("并发上限", "parallel limit", "лимит")} {run.maxParallel}
              {pending > 0 && ` · ${pending} ${t("待审批", "awaiting approval", "на согласовании")}`}</span>
            {(run.state === "PENDING" || run.dispatchPaused) &&
              <button className="button primary compact" type="button" disabled={busy} onClick={() => operate(() => api.startAgentRun(run.id))}>
                <Play size={13} />{run.dispatchPaused ? t("恢复派发", "Resume queue", "Продолжить очередь") : t("启动", "Start", "Запустить")}
              </button>}
            {run.startedAt && !complete(run) && !run.dispatchPaused && run.state !== "CANCELING" &&
              <button className="button secondary compact" type="button" disabled={busy} onClick={() => operate(() => api.pauseAgentRun(run.id))}>
                <Pause size={13} />{t("暂停派发", "Pause queue", "Пауза очереди")}
              </button>}
            {!complete(run) && run.state !== "CANCELING" &&
              <button className="button danger compact" type="button" disabled={busy} onClick={() => operate(() => api.cancelAgentRun(run.id))}>
                <Square size={12} />{t("取消整组", "Cancel run", "Остановить всё")}
              </button>}
          </div>
        </>}
      </div>
      {run.savePending && <Notice>{t("进度暂存在内存中。请检查磁盘空间和写入权限，刷新后再退出。", "Progress is only in memory. Check disk access and refresh before closing.", "Прогресс только в памяти. Проверьте диск и обновите данные.")}</Notice>}
      {run.dispatchPaused && <Notice kind="info">{t("暂停派发中。已运行的任务将继续，待执行任务会等到恢复派发。", "Queue paused. Active tasks continue.", "Очередь остановлена. Активные задачи продолжаются.")}</Notice>}
      {run.tasks.map(task => <TaskView key={run.id + task.id} run={run} task={task} t={t} busy={busy} operate={operate} onError={onError}
        profileName={profiles.find(profile => profile.id === task.profileId)?.name ?? task.profileId} />)}
      {!run.legacy && <p className="ws-subtle">{t("单独暂停会结束本次执行，恢复时在原工作树从头执行。归档仅移除干净工作树，保留分支。",
        "Pausing one task stops its process. Resume restarts it in the existing worktree. Archiving keeps the branch.",
        "Пауза останавливает процесс задачи. Повтор использует то же дерево. Архивирование сохраняет ветку.")}</p>}
    </>}
  </div>;
}
