import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import type { UsageMachine, UsageProvider } from "./usage-schema.js";

export function usageFeedbackMessages(ru: boolean) {
  return ru
    ? {
        loading: "Загружаем квоту…",
        noSources: "Нет источников данных о квотах.",
        loadFailed: "Не удалось загрузить квоту.",
        refreshFailed: "Не удалось обновить квоту. Показаны последние данные.",
        unavailable: "Квота недоступна.",
      }
    : {
        loading: "Loading usage…",
        noSources: "No usage sources available.",
        loadFailed: "Couldn’t load usage.",
        refreshFailed: "Couldn’t refresh. Showing last update.",
        unavailable: "Usage unavailable.",
      };
}

export function hasReportedUsage(providers: readonly UsageProvider[]): boolean {
  return providers.some(
    ({ usage }) => usage?.status === "ok" && usage.windows.length > 0,
  );
}

export function usageErrorMessage(message: string, ru: boolean): string {
  const generic =
    message === "Usage could not be collected." ||
    message === "Usage could not be refreshed." ||
    message === "Usage resources could not be listed.";
  if (generic)
    return ru
      ? "Не удалось получить данные. Обнови квоты."
      : "Usage unavailable. Refresh to try again.";
  return message;
}

export function emptyUsageMessage(machine: UsageMachine, ru: boolean): string {
  if (ru)
    return machine.id.startsWith("source:")
      ? "Нет данных о квотах. Добавь аккаунты в настройках плагина-источника."
      : "На этой машине нет данных о квотах провайдеров.";
  return machine.id.startsWith("source:")
    ? "No accounts report usage yet. Configure accounts in the source plugin’s settings."
    : "No providers report usage limits on this machine.";
}

export function offlineUsageMessage(
  machine: UsageMachine,
  hasUsage: boolean,
  ru = false,
): string {
  if (ru)
    return hasUsage
      ? `${machine.displayName} не в сети. Показаны последние данные.`
      : `${machine.displayName} не в сети. Квоты обновятся после подключения.`;
  return hasUsage
    ? `${machine.displayName} is offline. Showing last update.`
    : `${machine.displayName} is offline. Usage will refresh when it reconnects.`;
}

export function UsageFeedback({
  message,
  loading = false,
  className,
}: {
  message: string;
  loading?: boolean;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex min-w-0 items-start text-xs text-muted-foreground",
        !loading && "gap-2 rounded-md bg-muted/60 px-2.5 py-2",
        className,
      )}
    >
      {loading ? null : (
        <Icon
          name="Info"
          aria-hidden="true"
          className="mt-0.5 size-3.5 shrink-0"
        />
      )}
      <span className="min-w-0 flex-1 wrap-anywhere">{message}</span>
    </div>
  );
}
