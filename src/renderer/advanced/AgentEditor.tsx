import { useState } from "react";
import { ChevronDown, Copy, FolderOpen, Plus, Save, Trash2 } from "lucide-react";
import type { AgentTaskSpec, CreateAgentRunInput } from "../../shared/types";
import { Notice, words, type ManagerProps } from "./common";

function emptyTask(profileId: string): AgentTaskSpec {
  return {
    id: crypto.randomUUID(), title: "", role: "", prompt: "", profileId, dependsOn: [],
    isolated: true, requiresApproval: true, shareResults: false
  };
}

export function AgentEditor({ profiles, selectedId, language, initial, busy, onSave, onError, onCancel }: ManagerProps & {
  initial?: CreateAgentRunInput; busy: boolean; onSave: (data: CreateAgentRunInput) => void;
  onError: (error: unknown) => void; onCancel?: () => void;
}) {
  const t = words(language);
  const defaultId = profiles.find(p => p.id === selectedId)?.id ?? profiles[0]?.id ?? "";
  const [name, setName] = useState(initial?.name ?? "");
  const [projectPath, setProjectPath] = useState(initial?.projectPath ?? "");
  const [limit, setLimit] = useState(initial?.maxParallel ?? 2);
  const [tasks, setTasks] = useState<AgentTaskSpec[]>(() => initial?.tasks ?? [emptyTask(defaultId)]);
  const [expanded, setExpanded] = useState(tasks[0].id);
  const [warning, setWarning] = useState("");
  const [removed, setRemoved] = useState<{ previous: AgentTaskSpec[]; id: string }>();
  const taskLabel = (task: AgentTaskSpec) => task.title.trim() || t("任务 ", "Task ", "Задача ") + (tasks.indexOf(task) + 1);

  function patch(id: string, next: Partial<AgentTaskSpec>) {
    setRemoved(undefined);
    setTasks(items => items.map(item => item.id === id ? { ...item, ...next } : item));
    setWarning("");
  }
  function add(from?: AgentTaskSpec) {
    setRemoved(undefined);
    const next = emptyTask(from?.profileId ?? defaultId);
    if (from) Object.assign(next, { role: from.role, isolated: from.isolated, requiresApproval: from.requiresApproval });
    setTasks(items => [...items, next]);
    setExpanded(next.id);
  }
  function remove(id: string) {
    if (!window.confirm(t("从草稿中移除此任务及其依赖关系？可在下一次编辑前撤销。",
      "Remove this task and its dependency links from the draft? Undo is available until the next edit.",
      "Удалить задачу и связи? Отменить можно до следующей правки."))) return;
    setRemoved({ previous: tasks, id });
    const rest = tasks.filter(item => item.id !== id).map(item => {
      const dependsOn = item.dependsOn?.filter(key => key !== id);
      return { ...item, dependsOn, shareResults: !!dependsOn?.length && item.shareResults };
    });
    setTasks(rest);
    setExpanded(rest[0].id);
  }
  function save() {
    const invalid = tasks.find(task => !task.title.trim() || !task.prompt.trim() || !profiles.some(p => p.id === task.profileId));
    if (invalid) {
      setExpanded(invalid.id);
      setWarning(t("请为每个任务填写名称与指令，并选择可用配置。", "Each task needs a title, instructions and an active profile.",
        "Для каждой задачи нужны название, инструкция и профиль."));
      return;
    }
    if (!name.trim() || !projectPath.trim()) {
      setWarning(t("请填写编排名称并选择 Git 项目。", "Name this run and choose a Git repository.", "Укажите имя и репозиторий."));
      return;
    }
    setWarning("");
    onSave({ name, projectPath: projectPath.trim(), tasks, maxParallel: limit });
  }

  return <form className="ws-stack" onSubmit={event => { event.preventDefault(); save(); }}>
    <div className="ws-line">
      <h3 className="ws-grow">{t("新建协作", "New run", "Новый запуск")}</h3>
      {onCancel && <button type="button" className="button secondary compact" disabled={busy} onClick={onCancel}>{t("返回运行记录", "View history", "К истории")}</button>}
    </div>
    <div className="ws-agent-basics">
      <label>{t("编排名称", "Run name", "Название")}
        <input maxLength={120} placeholder={t("输入本次工作的名称", "Name your run", "Имя запуска")} value={name}
          onChange={event => setName(event.target.value)} />
      </label>
      <label>{t("并发上限", "Parallel limit", "Параллельно")}
        <select value={limit} onChange={event => setLimit(Number(event.target.value))}>
          {[1, 2, 3, 4, 5, 6, 7, 8].map(n => <option key={n}>{n}</option>)}
        </select>
      </label>
      <label>{t("项目目录", "Project folder", "Папка проекта")}
        <span className="ws-path">
          <input value={projectPath} placeholder={t("Git 仓库根目录", "Git repository root", "Корень репозитория")}
            onChange={event => setProjectPath(event.target.value)} />
          <button type="button" className="ws-icon" aria-label={t("选择项目", "Choose project", "Выбрать проект")}
            onClick={() => void window.codexProfileManager.pickWorkspaceDirectory("project")
              .then(dir => { if (dir) setProjectPath(dir); }).catch(onError)}><FolderOpen size={16} /></button>
        </span>
      </label>
    </div>
    <div className="ws-stack ws-task-list">
      {tasks.map((task, index) => {
        const open = expanded === task.id;
        const profile = profiles.find(item => item.id === task.profileId);
        const deps = task.dependsOn ?? [];
        return <section className={`ws-task ${open ? "open" : ""}`} key={task.id}>
          <div className="ws-line">
            <button className="ws-entry ws-grow" type="button" aria-expanded={open} onClick={() => setExpanded(open ? "" : task.id)}>
              <span className="ws-number">{String(index + 1).padStart(2, "0")}</span>
              <strong className="ws-clip">{taskLabel(task)}</strong>
              {deps.length > 0 && <span className="ws-pill">{t("依赖", "Needs", "Связи")} {deps.length}</span>}
              {!open && <small className="ws-clip">{profile?.name}</small>}
              <ChevronDown size={15} />
            </button>
            <button type="button" className="ws-link" disabled={tasks.length >= 64} onClick={() => add(task)}><Copy size={13} />{t("复用角色", "Reuse role", "Повторить роль")}</button>
            <button type="button" className="ws-icon" aria-label={t("移除 ", "Remove ", "Убрать ") + taskLabel(task)} disabled={tasks.length < 2}
              onClick={() => remove(task.id)}><Trash2 size={14} /></button>
          </div>
          {open && <div className="ws-stack ws-task-body">
            <div className="ws-pair">
              <label>{t("任务名称", "Task name", "Задача")}
                <input maxLength={160} value={task.title} onChange={event => patch(task.id, { title: event.target.value })} />
              </label>
              <label>{t("执行配置", "Profile", "Профиль")}
                <select value={task.profileId} onChange={event => patch(task.id, { profileId: event.target.value })}>
                  {!profile && <option value={task.profileId}>{t("请选择可用配置", "Select profile", "Выберите профиль")}</option>}
                  {profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            </div>
            <label>{t("自定义角色", "Custom role", "Своя роль")}
              <textarea rows={2} maxLength={2000} value={task.role ?? ""}
                placeholder={t("描述职责、关注点与输出要求", "Responsibilities, focus and output requirements", "Обязанности и формат результата")}
                onChange={event => patch(task.id, { role: event.target.value })} />
            </label>
            <label>{t("任务指令", "Task instructions", "Инструкции")}
              <textarea rows={3} maxLength={24000} value={task.prompt}
                placeholder={t("写明具体工作与验收标准，请勿填写凭据", "Describe the work and acceptance criteria. Omit secrets.", "Опишите задачу без секретов")}
                onChange={event => patch(task.id, { prompt: event.target.value })} />
            </label>
            {tasks.length > 1 && <div className="ws-dependencies">
              <span>{t("等待以下任务成功", "Wait for successful tasks", "Ожидать завершения")}</span>
              <div className="ws-line">
                {tasks.filter(other => other.id !== task.id).map(other => <label key={other.id} className="ws-check">
                  <input type="checkbox" checked={deps.includes(other.id)} onChange={event => {
                    const next = event.target.checked ? [...deps, other.id] : deps.filter(id => id !== other.id);
                    patch(task.id, { dependsOn: next, shareResults: !!next.length && task.shareResults });
                  }} />{taskLabel(other)}
                </label>)}
              </div>
              {!!deps.length && <label className="ws-check">
                <input type="checkbox" checked={!!task.shareResults} onChange={event => patch(task.id, { shareResults: event.target.checked })} />
                {t("把直接依赖的文本结果传给此配置（可跨配置）", "Send direct text results to this profile, including across profiles", "Передавать результаты зависимостей, в том числе между профилями")}
              </label>}
            </div>}
            <div className="ws-line ws-options">
              <label className="ws-check"><input type="checkbox" checked={!!task.isolated} onChange={event => patch(task.id, { isolated: event.target.checked })} />
                {t("独立 Git 工作树", "Isolated Git worktree", "Отдельное рабочее дерево")}</label>
              <label className="ws-check"><input type="checkbox" checked={!!task.requiresApproval} onChange={event => patch(task.id, { requiresApproval: event.target.checked })} />
                {t("执行前审批", "Approval required", "Требуется одобрение")}</label>
              <span className="ws-pill">{!task.isolated || !profile || profile.permissions?.sandboxMode === "read-only" ?
                t("只读", "Read-only", "Только чтение") : t("工作区可写", "Workspace write", "Запись в рабочей папке")}</span>
            </div>
          </div>}
        </section>;
      })}
    </div>
    {removed && <button type="button" className="ws-link" onClick={() => {
      setTasks(removed.previous);
      setExpanded(removed.id);
      setRemoved(undefined);
    }}>{t("撤销移除并恢复依赖", "Undo removal and restore dependencies", "Вернуть задачу и связи")}</button>}
    <p className="ws-subtle">{t("独立工作树从保存时的 HEAD 创建，不含未提交文件。任务依赖控制顺序，不自动合并分支。关闭工作树后仅允许只读执行。",
      "Worktrees start at the saved HEAD and exclude uncommitted files. Dependencies order tasks without merging branches. Shared directories are read-only.",
      "Деревья создаются от сохранённого HEAD. Зависимости задают порядок без слияния. Общая папка доступна только для чтения.")}</p>
    <Notice>{warning}</Notice>
    <div className="ws-line ws-editor-end">
      <button type="button" className="button secondary" disabled={busy || tasks.length >= 64} onClick={() => add()}><Plus size={15} />{t("添加任务", "Add task", "Добавить")}</button>
      <span className="ws-grow ws-subtle">{t("仅加密保存，启动时另行确认", "Encrypted save. Start separately.", "Шифрование. Запуск отдельно.")}</span>
      <button type="submit" className="button primary" disabled={busy || !profiles.length}><Save size={14} />{t("保存编排", "Save run", "Сохранить")}</button>
    </div>
  </form>;
}
