import { ArrowRight, CheckCircle2, CircleHelp, TriangleAlert } from "lucide-react";
import type { McpDefinition, ToolCheck, ToolEntry, ToolPreview } from "../../shared/types";
import { Notice, WorkspaceDialog, problem, type Translate } from "./common";

export function Checks({ checks, t }: { checks: ToolCheck[]; t: Translate }) {
  return <div className="ws-checks">{checks.map(({ label, status }, index) => {
    const Icon = status === "ok" ? CheckCircle2 : status === "missing" ? TriangleAlert : CircleHelp;
    return <span key={label + index} className={status}><Icon size={13} />{label} · {status === "ok" ? t("已找到", "Found", "Есть") :
      status === "missing" ? t("缺少", "Missing", "Нет") : t("未验证", "Unverified", "Не проверено")}</span>;
  })}</div>;
}

function Definition({ def }: { def?: McpDefinition }) {
  if (!def) return null;
  const fields: Record<string, string> = def.transport === "http" ?
    { url: def.url, bearer_token_env_var: def.bearerTokenEnvVar || "" } :
    { ...(def.transport === "stdio" ? { command: def.command } : { npm: def.package + "@" + def.version }),
      args: def.args.length ? JSON.stringify(def.args) : "", env_vars: def.envVars.join(", ") };
  for (const [key, value] of Object.entries(def.options ?? {})) fields[key] = String(value);
  return <dl className="ws-fields">
    {Object.entries(fields).filter(([, value]) => value).map(([field, value]) =>
      <div key={field}><dt>{field}</dt><dd>{value}</dd></div>)}
  </dl>;
}

export function ToolDetails({ heading, entry, t }: { heading: string; entry?: ToolEntry; t: Translate }) {
  return <section className="ws-baseline">
    <strong>{heading}</strong>
    {entry ? <>
      <div className="ws-line"><span>{entry.enabled ? t("启用", "Enabled", "Включено") : t("禁用", "Disabled", "Отключено")}</span>
        <code>{entry.digest.slice(0, 12)}</code>{entry.version && <span>{entry.version}</span>}</div>
      {entry.path && <code>{entry.path}</code>}
      {entry.description && <p>{entry.description}</p>}
      <Definition def={entry.definition} />
      {!!entry.fields.length && <span className="ws-subtle">{entry.fields.join(" · ")}</span>}
      <Checks checks={entry.checks} t={t} />
      {entry.blockedReason && <p className="ws-attention">{problem(entry.blockedReason, t)}</p>}
    </> : <span className="ws-subtle">{t("未安装", "Not installed", "Не установлено")}</span>}
  </section>;
}

export function ToolPreviewDialog({ preview, targetName, t, busy, error, onClose, onApply }: {
  preview: ToolPreview; targetName: string; t: Translate; busy: boolean; error: string;
  onClose: () => void; onApply: () => void;
}) {
  const actions = {
    install: t("安装", "Install", "Установка"), update: t("更新", "Update", "Обновление"),
    enable: t("启用", "Enable", "Включение"), disable: t("禁用", "Disable", "Отключение")
  };
  return <WorkspaceDialog title={t("预览变更", "Review changes", "Проверка изменений")} onDismiss={onClose} busy={busy} t={t}>
    <div className="ws-stack">
      <div className="ws-line"><span className="ws-subtle">{t("写入配置", "Destination", "Профиль")}</span><strong>{targetName}</strong></div>
      <div className="ws-preview-list">
        {preview.items.map(item => <div key={item.key} className="ws-stack ws-preview-item">
          <div className="ws-line"><span className="ws-pill blue">{actions[item.action]}</span><strong>{item.key}</strong></div>
          <div className="ws-comparison">
            <div><code>{item.before}</code><Definition def={item.previousMcp} /></div>
            <ArrowRight size={15} />
            <div><code>{item.after}</code><Definition def={item.nextMcp} /></div>
          </div>
          {item.skillSource && <code>{item.skillSource}</code>}
          {item.files && <details className="ws-files" open={item.files.removed > 0}>
            <summary>
              {t("新增", "New", "Добавлено")} {item.files.added}　{t("修改", "Changed", "Изменено")} {item.files.changed}　{t("移出", "Removed", "Убрано")} {item.files.removed}
            </summary>
            {item.fileChanges?.map(file => <code key={file.path} className={file.action}>
              {file.action === "removed" ? "−" : file.action === "added" ? "+" : "~"} {file.path}
            </code>)}
            {item.files.added + item.files.changed + item.files.removed > 80 && <small>
              {t("仅展示前 80 项，优先列出移出的文件。", "First 80 changes, removals first.", "Первые 80 изменений. Сначала удалённые файлы.")}
            </small>}
          </details>}
          <Checks checks={item.checks} t={t} />
        </div>)}
      </div>
      {preview.packages.length > 0 && <Notice kind="info">npm · {preview.packages.join(", ")} · {t("将联网下载，关闭安装脚本。", "Download with scripts disabled.", "Загрузка без скриптов.")}</Notice>}
      <p className="ws-subtle">{t("应用前创建恢复点。请核实来源，工具可执行本地代码。缺少依赖时工具可能无法运行。",
        "A restore point will be created. Verify the source and dependencies before running code.",
        "Будет создана точка восстановления. Проверьте источник кода и зависимости.")}</p>
      <Notice>{error}</Notice>
      <div className="ws-end">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>{t("返回", "Back", "Назад")}</button>
        <button type="button" className="button primary" disabled={busy} onClick={onApply}>
          {busy ? t("正在应用…", "Applying…", "Применение…") : t("确认并应用", "Confirm and apply", "Применить")}
        </button>
      </div>
    </div>
  </WorkspaceDialog>;
}
