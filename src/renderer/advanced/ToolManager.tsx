import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, FolderPlus, Plus, RefreshCcw, RotateCcw, Search, TriangleAlert } from "lucide-react";
import type { ToolChange, ToolEntry, ToolInventory, ToolPreview, ToolSource } from "../../shared/types";
import { McpEditor } from "./McpEditor";
import { ToolDetails, ToolPreviewDialog } from "./ToolDetails";
import { Notice, problem, words, type ManagerProps } from "./common";

type Row = { key: string; current?: ToolEntry; incoming?: ToolEntry };
function sourceFor(value: string): ToolSource {
  if (value === "@shared" || value === "@default") return { kind: value === "@shared" ? "shared" : "default" };
  return { kind: "profile", profileId: value };
}
function different(row: Row): boolean {
  return row.current?.enabled !== row.incoming?.enabled || row.current?.digest !== row.incoming?.digest;
}

export function ToolManager({ profiles, selectedId, language }: ManagerProps) {
  const api = window.codexProfileManager;
  const t = words(language);
  const [targetId, setTargetId] = useState(() => profiles.find(p => p.id === selectedId)?.id ?? profiles[0]?.id ?? "");
  const target = profiles.find(p => p.id === targetId);
  const [compare, setCompare] = useState(targetId ? "" : "@default");
  const [targetData, setTargetData] = useState<ToolInventory>();
  const [sourceData, setSourceData] = useState<ToolInventory>();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [expanded, setExpanded] = useState("");
  const [editor, setEditor] = useState<ToolEntry | null>();
  const [preview, setPreview] = useState<ToolPreview>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [diffOnly, setDiffOnly] = useState(false);
  const checkpoint = targetData?.checkpoint;
  const disabled = loading || busy || !targetData || !target || !!checkpoint?.interrupted;
  const sources = [
    { id: "@default", name: t("默认 Codex（只读）", "Default Codex (read-only)", "Codex по умолчанию") },
    { id: "@shared", name: t("全局 Skills（只读）", "Global Skills (read-only)", "Общие Skills") },
    ...profiles.filter(p => p.id !== targetId)
  ];
  const sourceName = sources.find(item => item.id === compare)?.name ?? "";
  useEffect(() => {
    if (!target && profiles.length) {
      const next = profiles.find(profile => profile.id === selectedId)?.id ?? profiles[0].id;
      setTargetId(next);
      if (compare === next) setCompare("");
    }
  }, [profiles, selectedId, compare, target]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setTargetData(undefined);
    setSourceData(undefined);
    setExpanded("");
    setSelection([]);
    void Promise.allSettled([
      targetId ? api.inspectTools({ kind: "profile", profileId: targetId }) : undefined,
      compare ? api.inspectTools(sourceFor(compare)) : undefined
    ]).then(([current, incoming]) => {
      if (!live) return;
      if (current.status === "fulfilled") setTargetData(current.value);
      if (incoming.status === "fulfilled") setSourceData(incoming.value);
      if (current.status === "rejected") setError(problem(current.reason, words(language)));
      else if (incoming.status === "rejected") setError(problem(incoming.reason, words(language)));
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [api, targetId, compare, revision, language]);

  const rows = useMemo(() => {
    const map = new Map<string, Row>();
    for (const current of targetData?.entries ?? []) map.set(current.key, { key: current.key, current });
    for (const incoming of sourceData?.entries ?? []) map.set(incoming.key, { ...map.get(incoming.key), key: incoming.key, incoming });
    return [...map.values()];
  }, [targetData, sourceData]);
  const visible = rows.filter(row => {
    const entry = row.current ?? row.incoming!;
    if (filter !== "all" && entry.kind !== filter || diffOnly && compare && !different(row)) return false;
    const haystack = [row.key, row.current?.name, row.incoming?.name, row.current?.description, row.incoming?.description,
      ...entry.checks.map(check => check.label)].join(" ").toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });

  function reload() { setRevision(value => value + 1); }
  function reset() { setNotice(""); setError(""); setPreview(undefined); setEditor(undefined); }
  async function perform(job: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await job(); }
    catch (reason) { setError(problem(reason, t)); }
    finally { setBusy(false); }
  }
  async function review(change: ToolChange) {
    const data = await api.previewToolChange({ profileId: targetId, change });
    setPreview(data);
  }
  function pickSkill(replaceKey?: string) {
    void perform(async () => {
      const directory = await api.pickWorkspaceDirectory("skill");
      if (directory) await review({ kind: "skill", directory, replaceKey });
    });
  }
  function apply() {
    if (!preview) return;
    void perform(async () => {
      try {
        await api.applyToolChange(preview.id);
        setEditor(undefined);
        setNotice(t("已应用，重启对应的 Codex 窗口后生效。", "Applied. Restart this Codex window to reload.", "Применено. Перезапустите это окно Codex."));
      } finally {
        setPreview(undefined);
        reload();
      }
    });
  }
  function undo() {
    if (!checkpoint) return;
    void perform(async () => {
      await api.restoreToolChange(targetId, checkpoint.id);
      setNotice(t("已恢复，重启对应的 Codex 窗口后生效。", "Restored. Restart this Codex window.", "Восстановлено. Перезапустите окно Codex."));
      reload();
    });
  }
  const labels = {
    all: t("全部", "All", "Все"), skill: "Skills", mcp: "MCP"
  };
  const targetLabel = t("目标配置", "Destination", "Назначение");
  const sourceLabel = t("对比来源", "Compare with", "Сравнить с");
  const edit = (item: ToolEntry | null) => { reset(); setEditor(item); };
  return (
    <div className="workspace ws-stack" aria-busy={loading || busy}>
      <div className="ws-line">
        <h3 className="ws-grow">{t("工具管理", "Tools", "Инструменты")}</h3>
        <button type="button" className="button secondary" disabled={loading || busy} onClick={() => { reset(); reload(); }}>
          <RefreshCcw size={14} />{t("扫描", "Scan", "Сканировать")}
        </button>
        <button type="button" className="button secondary" disabled={disabled} onClick={() => pickSkill()}>
          <FolderPlus size={15} />{t("安装 Skill", "Install Skill", "Установить Skill")}
        </button>
        <button type="button" className="button primary" disabled={disabled} onClick={() => edit(null)}>
          <Plus size={15} />{t("安装 MCP", "Install MCP", "Установить MCP")}
        </button>
      </div>
      <div className="ws-pair ws-inset">
        <label>{targetLabel}
          <select value={targetId} disabled={busy || !profiles.length} onChange={event => {
            reset();
            const next = event.target.value;
            if (compare === next) setCompare(targetId);
            setTargetId(next);
          }}>
            {!profiles.length && <option value="">{t("暂无可用配置", "No profiles", "Нет профилей")}</option>}
            {profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>{sourceLabel}
          <select value={compare} disabled={busy} onChange={event => { reset(); setCompare(event.target.value); }}>
            {target && <option value="">{t("仅查看目标配置", "Destination only", "Только текущий профиль")}</option>}
            {sources.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>
      {!target && <Notice kind="info">{t("请先创建可用配置。当前可以查看只读来源。", "Create a profile to make changes. Read-only sources are available.", "Для изменений нужен профиль.")}</Notice>}
      {checkpoint && <div className="ws-line ws-recovery">
        <RotateCcw size={14} />
        <span className="ws-grow" title={checkpoint.keys.join("\n")}>
          {checkpoint.interrupted ? t("检测到中断的变更，请先恢复", "Interrupted change. Restore first", "Сначала восстановите изменения") :
            t("上次变更", "Last change", "Последнее изменение")} · {new Date(checkpoint.createdAt).toLocaleString()} · {checkpoint.keys.length}
        </span>
        <button type="button" className="ws-link" disabled={busy || loading} onClick={undo}>
          {t("恢复上次变更前的状态", "Undo last change", "Отменить изменение")}
        </button>
      </div>}
      <Notice kind="success">{notice}</Notice>
      {!preview && editor === undefined && <Notice>{error}</Notice>}
      {[...(targetData?.warnings ?? []), ...(sourceData?.warnings ?? [])].map((warning, i) => <Notice key={i} kind="info">{warning}</Notice>)}
      <div className="ws-line">
        <div className="ws-search ws-grow">
          <Search size={15} />
          <input type="search" aria-label={t("搜索工具", "Search tools", "Поиск инструментов")}
            value={query} placeholder={t("搜索名称、描述或依赖", "Search name, description or dependency", "Поиск по имени или зависимости")}
            onChange={event => setQuery(event.target.value)} />
        </div>
        <div className="ws-segments">
          {Object.entries(labels).map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {label} <span>{rows.filter(row => key === "all" || (row.current ?? row.incoming)?.kind === key).length}</span>
          </button>)}
        </div>
      </div>
      {sourceData && targetData && target && <div className="ws-line ws-selection">
        <label className="ws-check"><input type="checkbox" checked={diffOnly} onChange={event => setDiffOnly(event.target.checked)} />
          {t("只看差异", "Differences", "Различия")}
        </label>
        <span className="ws-grow ws-subtle">{sourceName} <ArrowRight size={12} /> {target.name}</span>
        {!!selection.length && <button type="button" className="ws-link" disabled={busy} onClick={() => setSelection([])}>{t("清空", "Clear", "Сбросить")}</button>}
        <button className="button primary compact" type="button" disabled={!selection.length || disabled}
          onClick={() => void perform(() => review({ kind: "sync", source: sourceFor(compare), keys: selection }))}>
          {t("预览同步", "Preview sync", "Синхронизация")} ({selection.length})
        </button>
      </div>}
      {loading ? <p role="status" className="ws-empty">{t("正在读取本地文件…", "Reading local files…", "Чтение файлов…")}</p> :
        !visible.length && !error ? <div className="ws-empty">
          <strong>{rows.length ? t("没有符合条件的工具", "No matches", "Совпадений нет") :
            t("未发现工具", "No tools found", "Инструменты не найдены")}</strong>
          <p>{t("可安装本地 Skill、注册 MCP，或从其他配置选择同步。", "Install a Skill, register MCP or sync from another profile.", "Установите Skill или MCP либо скопируйте из профиля.")}</p>
        </div> : <div className="ws-items">{visible.map(row => {
          const { current, incoming, key } = row;
          const entry = current ?? incoming!;
          const open = expanded === key;
          const issues = entry.checks.filter(check => check.status === "missing").length;
          const transferable = incoming && !incoming.blockedReason && !current?.blockedReason && different(row);
          const status = !current ? t("仅来源", "Source only", "Только источник") : !incoming ? t("仅目标", "Target only", "Только здесь") :
            current.digest !== incoming.digest ? t("内容不同", "Modified", "Отличается") : current.enabled !== incoming.enabled ?
              t("开关不同", "State differs", "Разный статус") : t("一致", "Identical", "Совпадает");
          return <article key={key} className="ws-tool">
            <div className="ws-line ws-tool-row">
              {sourceData && targetData && target && <input type="checkbox" aria-label={t("同步 ", "Sync ", "Синхронизировать ") + key}
                disabled={disabled || !transferable} checked={selection.includes(key)}
                onChange={event => setSelection(event.target.checked ? [...selection, key] : selection.filter(id => id !== key))} />}
              <button type="button" aria-expanded={open} className="ws-entry ws-grow" onClick={() => setExpanded(open ? "" : key)}>
                <ChevronDown size={15} />
                <span className="ws-pill">{entry.kind === "skill" ? "Skill" : "MCP"}</span>
                <span className="ws-grow">
                  <strong>{entry.name} {entry.version && <small>v{entry.version}</small>}</strong>
                  <span className="ws-clip">{entry.description || key}</span>
                </span>
              </button>
              {!!issues && <span className="ws-attention" title={t("缺少依赖", "Missing requirements", "Нет зависимостей")}><TriangleAlert size={13} /> {issues}</span>}
              {sourceData && targetData && target && <span className={`ws-pill ${different(row) ? "amber" : ""}`}>{status}</span>}
              {current && <>
                <button className="ws-link" type="button" disabled={disabled || !!current.blockedReason}
                  onClick={() => current.kind === "skill" ? pickSkill(key) : edit(current)}>{t("更新", "Update", "Обновить")}</button>
                <button type="button" role="switch" className="ws-switch" aria-label={entry.name} aria-checked={current.enabled}
                  disabled={disabled || current.toggleBlocked} onClick={() => void perform(() => review({ kind: "toggle", key, enabled: !current.enabled }))}>
                  <span />
                </button>
              </>}
            </div>
            {open && <div className={sourceData && targetData ? "ws-pair" : ""}>
              {target && targetData && <ToolDetails heading={targetLabel + " · " + target.name} entry={current} t={t} />}
              {sourceData && <ToolDetails heading={sourceLabel + " · " + sourceName} entry={incoming} t={t} />}
            </div>}
          </article>;
        })}</div>}
      <p className="ws-subtle">{t("展开条目查看配置与依赖。检查仅验证本地文件、命令、环境变量名和已启用的 MCP，不发起连接。",
        "Expand an item to check local files, commands, environment names and enabled MCP dependencies. No network probes.",
        "Откройте запись для проверки файлов, команд и переменных. Без сетевых запросов.")}</p>
      {editor !== undefined && <McpEditor item={editor} t={t} busy={busy} inactive={!!preview} error={preview ? "" : error} onClose={reset}
        onPreview={change => void perform(() => review(change))} />}
      {preview && <ToolPreviewDialog preview={preview} targetName={target?.name ?? ""} t={t} busy={busy} error={error}
        onClose={() => { setPreview(undefined); setError(""); }} onApply={apply} />}
    </div>
  );
}
