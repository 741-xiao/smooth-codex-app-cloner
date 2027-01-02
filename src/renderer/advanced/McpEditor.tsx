import { useState } from "react";
import type { McpDefinition, McpOptions, ToolChange, ToolEntry } from "../../shared/types";
import { Notice, WorkspaceDialog, type Translate } from "./common";

type Transport = McpDefinition["transport"];
function fields(def?: McpDefinition) {
  return {
    transport: def?.transport ?? "stdio",
    url: def?.transport === "http" ? def.url : "",
    bearer: def?.transport === "http" ? def.bearerTokenEnvVar ?? "" : "",
    command: def?.transport === "stdio" ? def.command : "",
    args: def && def.transport !== "http" ? def.args.join("\n") : "",
    env: def && def.transport !== "http" ? def.envVars.join(", ") : "",
    pkg: def?.transport === "npm" ? def.package : "",
    version: def?.transport === "npm" ? def.version : "",
    startup: String(def?.options?.startup_timeout_sec ?? ""),
    timeout: String(def?.options?.tool_timeout_sec ?? ""),
    required: String(def?.options?.required ?? "")
  };
}

export function McpEditor({ item, t, busy, error, onClose, onPreview, inactive }: {
  item: ToolEntry | null; t: Translate; busy: boolean; error: string; inactive: boolean;
  onClose: () => void; onPreview: (change: ToolChange) => void;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [form, setForm] = useState(() => fields(item?.definition));
  const title = item ? t("更新 MCP 服务", "Update MCP server", "Обновить MCP") :
    t("安装 MCP 服务", "Install MCP server", "Установить MCP");
  function preview() {
    const args = form.args.split(/\r?\n/).filter(Boolean);
    const envVars = [...new Set(form.env.split(/[\s,，]+/).filter(Boolean))];
    const definition: McpDefinition = form.transport === "http" ?
      { transport: "http", url: form.url.trim(), bearerTokenEnvVar: form.bearer.trim() || undefined } :
      form.transport === "npm" ? { transport: "npm", package: form.pkg.trim(), version: form.version.trim(), args, envVars } :
        { transport: "stdio", command: form.command.trim(), args, envVars };
    const options: McpOptions = {};
    if (form.startup) options.startup_timeout_sec = Number(form.startup);
    if (form.timeout) options.tool_timeout_sec = Number(form.timeout);
    if (form.required) options.required = form.required === "true";
    if (Object.keys(options).length) definition.options = options;
    onPreview({ kind: "mcp", name: name.trim(), definition, replace: !!item });
  }
  return (
    <WorkspaceDialog title={title} onDismiss={onClose} busy={busy} t={t} inactive={inactive}>
      <form className="ws-stack" onSubmit={event => { event.preventDefault(); preview(); }}>
        <div className="ws-pair">
          <label>{t("服务名称", "Server name", "Имя сервера")}
            <input required maxLength={100} pattern={"[A-Za-z0-9_\\-]+"} readOnly={!!item} value={name} placeholder="local-tools"
              onChange={event => setName(event.target.value)} />
          </label>
          <label>{t("安装方式", "Method", "Способ")}
            <select value={form.transport} onChange={event => setForm({ ...form, transport: event.target.value as Transport })}>
              <option value="stdio">{t("本地命令", "Local command", "Локальная команда")} · STDIO</option>
              <option value="http">Streamable HTTP</option>
              <option value="npm">{t("安装 npm 包", "Install npm package", "Пакет npm")}</option>
            </select>
          </label>
        </div>
        {form.transport === "http" ? <>
          <label>{t("服务地址", "Server URL", "Адрес сервера")}
            <input type="url" required placeholder="https://…/mcp" value={form.url} onChange={event => setForm({ ...form, url: event.target.value })} />
          </label>
          <label>{t("Bearer 令牌环境变量名（可选）", "Bearer environment variable (optional)", "Переменная окружения Bearer")}
            <input value={form.bearer} placeholder="MCP_ACCESS_TOKEN" onChange={event => setForm({ ...form, bearer: event.target.value })} />
          </label>
        </> : <>
          {form.transport === "npm" ? <div className="ws-pair">
            <label>{t("公共 npm 包名", "Public npm package", "Публичный пакет npm")}
              <input required placeholder="@scope/package" value={form.pkg} onChange={event => setForm({ ...form, pkg: event.target.value })} />
            </label>
            <label>{t("精确版本", "Exact version", "Точная версия")}
              <input required placeholder="1.2.3" value={form.version} onChange={event => setForm({ ...form, version: event.target.value })} />
            </label>
          </div> : <label>{t("可执行程序或绝对路径", "Executable or absolute path", "Программа или полный путь")}
            <input required value={form.command} placeholder="node" onChange={event => setForm({ ...form, command: event.target.value })} />
          </label>}
          <label>{t("启动参数，每行一个", "Arguments, one per line", "Аргументы по одному в строке")}
            <textarea value={form.args} rows={3} spellCheck={false} onChange={event => setForm({ ...form, args: event.target.value })} />
          </label>
          <label>{t("传递的环境变量名，用逗号分隔", "Environment variable names, comma separated", "Переменные окружения через запятую")}
            <input value={form.env} onChange={event => setForm({ ...form, env: event.target.value })} />
          </label>
        </>}
        <details className="ws-files">
          <summary>{t("超时与启动要求", "Timeouts and startup policy", "Таймауты и запуск")}</summary>
          <div className="ws-stack ws-task-body">
            <div className="ws-pair">
              <label>{t("启动超时（秒）", "Startup timeout (s)", "Таймаут запуска (с)")}
                <input type="number" min="0.001" max="86400" step="any" value={form.startup}
                  onChange={event => setForm({ ...form, startup: event.target.value })} />
              </label>
              <label>{t("调用超时（秒）", "Tool timeout (s)", "Таймаут вызова (с)")}
                <input type="number" min="0.001" max="86400" step="any" value={form.timeout}
                  onChange={event => setForm({ ...form, timeout: event.target.value })} />
              </label>
            </div>
            <label>{t("服务启动失败时", "When startup fails", "При ошибке запуска")}
              <select value={form.required} onChange={event => setForm({ ...form, required: event.target.value })}>
                <option value="">{t("使用 Codex 默认值", "Use Codex defaults", "Настройки Codex")}</option>
                <option value="true">{t("必需服务，阻止会话启动", "Required, block session start", "Не запускать сессию")}</option>
                <option value="false">{t("允许继续启动会话", "Allow session to start", "Продолжить сеанс")}</option>
              </select>
            </label>
          </div>
        </details>
        <p className="ws-subtle">{form.transport === "npm" ?
          t("确认后下载到此配置的独立目录。关闭安装脚本，仅支持带 Node.js 命令入口的包。", "Installs a Node.js CLI privately with lifecycle scripts off.", "Установка Node.js CLI в отдельную папку без скриптов.") :
          t("仅注册服务，检查时不会启动命令或请求网址。", "Registers the server without launching or probing it.", "Регистрация без запуска или запроса к серверу.")}
          {" "}{t("不要粘贴密钥、Cookie 或令牌。", "Never paste credentials.", "Не вставляйте секреты.")}</p>
        <Notice>{error}</Notice>
        <div className="ws-end">
          <button className="button secondary" type="button" disabled={busy} onClick={onClose}>{t("取消", "Cancel", "Отмена")}</button>
          <button className="button primary" disabled={busy} type="submit">{t("预览变更", "Preview", "Предпросмотр")}</button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}
