import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { AnnouncementLocale, ManagedProfile } from "../../shared/types";

export interface ManagerProps {
  profiles: ManagedProfile[];
  selectedId?: string;
  language: AnnouncementLocale;
}

export function words(language: AnnouncementLocale) {
  return (zh: string, en: string, ru: string) => language === "zh" ? zh : language === "ru" ? ru : en;
}

export type Translate = ReturnType<typeof words>;

export function problem(error: unknown, t: Translate): string {
  const raw = (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
  if (raw.includes("ACTION_CANCELED")) return "";
  const messages: [RegExp, string][] = [
    [/expired|state changed/i, t("预览或状态已变化，请刷新后重新确认。", "Refresh and review the changes again.", "Обновите данные и проверьте изменения.")],
    [/Files changed/, t("文件已被修改，恢复已停止。当前文件与备份均已保留。", "Files changed. Restore stopped and backups were kept.", "Файлы изменены. Копии сохранены.")],
    [/No changes/, t("所选项目已一致，无需更改。", "Already identical.", "Изменений нет.")],
    [/needs YAML/, t("SKILL.md 的 YAML 头部需要 name 和 description。", raw, "Укажите name и description в SKILL.md.")],
    [/Invalid settings/, t("请检查服务名、版本、参数或网址。凭据只填写环境变量名，网址不可带查询参数。", raw, "Проверьте параметры. Используйте имена переменных вместо ключей.")],
    [/uncommitted/, t("工作树中有未提交、未跟踪或被忽略的文件，已停止归档。", raw, "Сначала проверьте файлы в рабочем дереве.")],
    [/contains a cycle/, t("任务之间存在循环依赖，请调整后重试。", raw, "Обнаружен цикл зависимостей.")],
    [/repository root|Git repository/, t("请选择至少有一次提交的 Git 仓库根目录。", raw, "Выберите корень Git-репозитория с коммитом.")],
    [/outside the Codex/, t("项目目录不能与 Codex 或助手的数据目录重叠。", raw, "Проект не должен пересекаться с данными Codex.")],
    [/Advanced fields|Protected or advanced/i, t("含受保护字段或高级设置，只能切换本地开关。", raw, "Защищённые настройки. Доступен только переключатель.")],
    [/already installed/, t("已安装同名工具，请从列表选择更新。", raw, "Уже установлено. Выберите обновление.")],
    [/npm installation failed/, t("npm 安装失败，请检查精确版本和网络连接。", raw, "Ошибка npm. Проверьте сеть и версию.")],
    [/Codex CLI was not/, t("找不到 Codex CLI，请检查系统 PATH。", raw, "Codex CLI не найден в PATH.")],
    [/provider and config.toml/, t("当前配置与 config.toml 中的服务商不一致，请先核对配置。", raw, "Провайдер не соответствует config.toml.")],
    [/needs authorization/, t("请先为当前配置重新授权。", raw, "Обновите авторизацию профиля.")],
    [/Codex did not complete/, t("Codex 未正常完成，请检查 CLI、登录状态和配置。", raw, "Проверьте CLI, авторизацию и профиль.")],
    [/Rejected by the user/, t("用户已拒绝。", raw, "Отклонено пользователем.")],
    [/Interrupted\. Inspect/, t("任务曾中断。重试前请检查工作树和仍在运行的进程。", raw, "Задача прервана. Проверьте файлы и процессы.")],
    [/select the directory containing/i, t("请选择直接包含 SKILL.md 的目录。", raw, "Выберите папку с SKILL.md.")]
  ];
  return messages.find(([pattern]) => pattern.test(raw))?.[1] ?? raw;
}

export function WorkspaceDialog({ title, busy, onDismiss, children, t, inactive }: {
  title: string; busy: boolean; onDismiss: () => void; children: ReactNode; t: Translate; inactive?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!inactive) node?.showModal();
    return () => node?.close();
  }, [inactive]);
  return (
    <dialog ref={dialog} className="ws-dialog" aria-label={title} onCancel={event => {
      event.preventDefault();
      if (!busy) onDismiss();
    }}>
      <header className="ws-line">
        <h3 className="ws-grow">{title}</h3>
        <button type="button" className="ws-icon" aria-label={t("关闭", "Close", "Закрыть")} disabled={busy} onClick={onDismiss}><X size={17} /></button>
      </header>
      {children}
    </dialog>
  );
}

export function Notice({ children, kind = "error" }: { children: ReactNode; kind?: "error" | "info" | "success" }) {
  return children ? <div role={kind === "error" ? "alert" : "status"} className={`ws-notice ${kind}`}>{children}</div> : null;
}
