import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import type { LimitNotification } from "./limit-notification.js";

import { useRussian } from "./usage-language.js";
import { formatUsagePercent } from "./usage-format.js";

function russianLimitLabel(label: string | null) {
  switch (label) {
    case null:
      return "лимит провайдера";
    case "Weekly limit":
      return "лимит за неделю";
    case "Five-hour limit":
      return "лимит за 5 часов";
    case "Daily limit":
      return "лимит за сутки";
    default:
      return "лимит «" + label + "»";
  }
}

const segments = [0, 20, 40, 60, 80];

export function LimitNotificationCard({
  limit,
  providerName,
  onDismiss,
  onViewUsage,
}: {
  limit: LimitNotification;
  providerName: string | undefined;
  onDismiss(): void;
  onViewUsage(): void;
}) {
  const ru = useRussian();
  const timestamp = new Intl.DateTimeFormat(ru ? "ru" : "en", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const warning = !limit.blocked && (limit.usedPercent ?? 0) >= 80;
  const label = ru
    ? russianLimitLabel(limit.windowLabel)
    : (limit.windowLabel ?? "Provider rate limit");
  const title = ru
    ? limit.blocked
      ? "Исчерпан " + label
      : warning
        ? "Почти исчерпан " + label
        : "Расход · " + label
    : limit.blocked
      ? `${label} reached`
      : warning
        ? `${label} nearing capacity`
        : `${label} usage`;
  const displayName =
    providerName ??
    (limit.providerId === "codex"
      ? "Codex"
      : limit.providerId === "claude-code"
        ? "Claude Code"
        : limit.providerId);
  const tone = limit.blocked
    ? "text-destructive-text"
    : warning
      ? "text-warning"
      : "text-foreground";
  const textTone = limit.blocked
    ? "text-destructive-text"
    : warning
      ? "text-warning-text"
      : "text-foreground";
  const fill = limit.blocked
    ? "bg-destructive"
    : warning
      ? "bg-warning"
      : "bg-primary";
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2.5 bg-popover px-3 py-3 text-popover-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:delay-150 motion-safe:fill-mode-both motion-safe:duration-200">
      <Icon
        name={
          limit.blocked ? "AlertCircle" : warning ? "AlertTriangle" : "Info"
        }
        className={cn("mt-0.5 size-4", tone)}
        aria-hidden
      />
      <div className="min-w-0">
        <div role="status">
          <div className="break-words text-xs font-medium text-muted-foreground">
            {displayName}
          </div>
          <div className="mt-0.5 break-words text-sm font-medium">{title}</div>
          {limit.usedPercent !== null ? (
            <div className="my-2.5 flex items-center gap-2">
              <meter
                className="sr-only"
                aria-label={ru ? "Использовано квоты" : "Limit used"}
                min={0}
                max={100}
                value={limit.usedPercent}
              />
              <div className="flex min-w-0 flex-1 gap-0.5" aria-hidden>
                {segments.map((start) => (
                  <span
                    key={start}
                    className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-border"
                  >
                    <span
                      className={cn("block h-full rounded-full", fill)}
                      style={{
                        width: `${Math.min(100, Math.max(0, ((limit.usedPercent ?? 0) - start) * 5))}%`,
                      }}
                    />
                  </span>
                ))}
              </div>
              <span
                className={cn("text-xs tabular-nums", textTone)}
                aria-hidden
              >
                {formatUsagePercent(limit.usedPercent, ru)}
              </span>
            </div>
          ) : null}
          {limit.resetsAt !== null || limit.retryAt !== null ? (
            <div className="mt-1 space-y-0.5 text-xs leading-5 text-muted-foreground">
              {limit.resetsAt === null ? null : (
                <div>
                  {ru ? "Сброс · " : "Resets "}
                  {timestamp.format(limit.resetsAt)}
                </div>
              )}
              {limit.retryAt === null ? null : (
                <div>
                  {ru ? "Автоповтор · " : "Automatic retry "}
                  {timestamp.format(limit.retryAt)}
                </div>
              )}
            </div>
          ) : null}
        </div>
        <Button
          type="button"
          size="sm"
          variant="link"
          className="mt-1 h-auto min-h-6 max-w-full whitespace-normal px-0 py-0 text-xs text-muted-foreground underline underline-offset-4"
          onClick={onViewUsage}
        >
          {ru ? "Посмотреть лимиты" : "View limits"}
        </Button>
      </div>
      <Button
        aria-label={
          ru ? "Закрыть уведомление о лимите" : "Dismiss limit notification"
        }
        type="button"
        variant="ghost"
        size="icon"
        className="-mt-1 size-6 text-muted-foreground"
        onClick={onDismiss}
      >
        <Icon name="X" className="size-3.5" aria-hidden />
      </Button>
    </div>
  );
}
