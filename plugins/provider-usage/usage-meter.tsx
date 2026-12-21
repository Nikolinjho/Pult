import { cn } from "@/lib/utils";
import { formatMeasurementTime, usageBarColorClass } from "./usage-format.js";
import { useRussian } from "./usage-language.js";

export function UsageMeter({
  usedPercent,
  stale,
  compact = false,
}: {
  usedPercent: number;
  stale: boolean;
  compact?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block min-w-0 flex-1 overflow-hidden rounded-full",
        compact ? "h-1 bg-sidebar-border" : "h-1.5 bg-muted",
      )}
    >
      <span
        className={cn(
          "block h-full rounded-full",
          stale ? "bg-warning" : usageBarColorClass(usedPercent),
        )}
        style={{
          width: Math.min(100, Math.max(0, usedPercent)) + "%",
          backgroundImage: stale
            ? "repeating-linear-gradient(120deg, transparent 0 3px, color-mix(in oklab, var(--canvas) 55%, transparent) 3px 6px)"
            : undefined,
        }}
      />
    </span>
  );
}

export function StaleUsage({
  observedAt,
  error,
}: {
  observedAt: number | null;
  error?: string;
}) {
  const ru = useRussian();
  const time =
    observedAt === null
      ? ru
        ? "Время замера неизвестно"
        : "Measurement time unknown"
      : (ru ? "Последний замер · " : "Last measured · ") +
        formatMeasurementTime(observedAt, ru);
  return (
    <span
      role="status"
      className="block wrap-anywhere text-xs leading-normal text-muted-foreground"
    >
      <span className="font-medium text-warning-text">
        {ru ? "Устаревший замер" : "Stale measurement"}
      </span>
      {error && (
        <span className="block">
          {ru ? "Не удалось обновить квоту." : error}
        </span>
      )}
      <span className="block tabular-nums">{time}</span>
    </span>
  );
}
