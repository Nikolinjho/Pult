import { useEffect, useId, useState } from "react";
import { useRpc } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import type { providerUsageRpcContract } from "./server.js";
import type { UsageSample, UsageWindow } from "./usage-schema.js";
import {
  formatMeasurementTime,
  formatUsagePercent,
  usageLabel,
} from "./usage-format.js";
import { useRussian } from "./usage-language.js";

export function UsageHistory({
  quota,
  observedAt,
}: {
  quota: UsageWindow;
  observedAt: number | null;
}) {
  const ru = useRussian();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 gap-1 px-1.5 text-muted-foreground"
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        aria-label={
          (ru ? "История расхода · " : "Usage history · ") +
          usageLabel(quota, ru)
        }
        onClick={() => setExpanded(!expanded)}
      >
        <Icon name="ChartColumn" />
        {ru ? "История" : "History"}
      </Button>
      {expanded && (
        <div id={id} className="w-full min-w-0">
          <HistoryContent
            key={quota.historyId}
            historyId={quota.historyId}
            observedAt={observedAt}
          />
        </div>
      )}
    </>
  );
}

export function HistoryContent({
  historyId,
  observedAt,
}: {
  historyId: string;
  observedAt: number | null;
}) {
  const rpc = useRpc<typeof providerUsageRpcContract>();
  const ru = useRussian();
  const [samples, setSamples] = useState<UsageSample[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let disposed = false;
    void rpc.call("getUsageHistory", { historyId }).then(
      (result) => {
        if (!disposed) {
          setSamples(result.samples);
          setError(false);
        }
      },
      () => {
        if (!disposed) setError(true);
      },
    );
    return () => {
      disposed = true;
    };
  }, [rpc, historyId, observedAt, retry]);

  if (error)
    return (
      <div role="status" className="flex flex-wrap items-center gap-2 text-xs">
        {ru ? "Не удалось загрузить историю." : "Couldn’t load usage history."}
        <Button
          size="sm"
          variant="outline"
          type="button"
          onClick={() => {
            setSamples(null);
            setError(false);
            setRetry(retry + 1);
          }}
        >
          {ru ? "Повторить" : "Retry"}
        </Button>
      </div>
    );
  if (!samples?.length)
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {samples
          ? ru
            ? "Пока нет замеров."
            : "No measurements yet."
          : ru
            ? "Загружаем историю…"
            : "Loading history…"}
      </p>
    );
  return <UsageChart samples={samples} />;
}

export function UsageChart({ samples }: { samples: UsageSample[] }) {
  const ru = useRussian();
  const [selectedTime, setSelectedTime] = useState<number | null>(null);
  const last = samples.length - 1;
  const found = samples.findIndex(
    (sample) => sample.observedAt === selectedTime,
  );
  const index = found < 0 ? last : found;
  const current = samples[index]!;
  const previous = samples[index - 1];
  const start = samples[0]!.observedAt;
  const end = samples[last]!.observedAt;
  const ceiling = Math.max(100, ...samples.map((sample) => sample.usedPercent));
  const x = (time: number) =>
    end === start ? 50 : (100 * (time - start)) / (end - start);
  const y = (sample: UsageSample) => 100 - (100 * sample.usedPercent) / ceiling;
  const format = (time: number) => formatMeasurementTime(time, ru);
  const labels: string[] = [];
  if (current.gapBefore)
    labels.push(
      ru ? "Первый замер после перерыва" : "First measurement after a gap",
    );
  if (current.resetBefore && previous?.resetsAt != null)
    labels.push((ru ? "Сброс · " : "Reset · ") + format(previous.resetsAt));
  if (!previous) labels.push(ru ? "Первый замер" : "First measurement");
  else if (!labels.length) {
    const delta = current.usedPercent - previous.usedPercent;
    labels.push(
      delta.toLocaleString(ru ? "ru" : "en", {
        signDisplay: "exceptZero",
        maximumFractionDigits: 2,
      }) + (ru ? " п. п." : " pp"),
    );
  }
  const value =
    format(current.observedAt) +
    " · " +
    formatUsagePercent(current.usedPercent, ru);
  const move = (next: number) =>
    setSelectedTime(samples[Math.max(0, Math.min(last, next))]!.observedAt);
  const lines: string[] = [];
  const gaps: string[] = [];
  const resets: string[] = [];
  samples.forEach((point, i) => {
    const prev = samples[i - 1];
    if (!prev) return;
    if (point.gapBefore)
      gaps.push(
        `M${x(prev.observedAt)} 0 H${x(point.observedAt)} V100 H${x(prev.observedAt)} Z`,
      );
    if (point.resetBefore && prev.resetsAt !== null)
      resets.push(`M${x(prev.resetsAt)} 0 V100`);
    if (!point.gapBefore && !point.resetBefore)
      lines.push(
        `M${x(prev.observedAt)} ${y(prev)} H${x(point.observedAt)} V${y(point)}`,
      );
  });
  return (
    <div className="space-y-2 px-1 py-3 text-xs tabular-nums">
      <div
        className="flex flex-wrap items-center justify-between gap-1"
        aria-live="polite"
      >
        <span className="font-medium">{value}</span>
        <span className="text-muted-foreground">{labels.join(" · ")}</span>
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={ru ? "Замер расхода" : "Usage measurement"}
        aria-valuemin={1}
        aria-valuemax={samples.length}
        aria-valuenow={index + 1}
        aria-valuetext={[value, ...labels].join(" · ")}
        className="relative mx-1 h-32 cursor-crosshair rounded-sm border-y border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (!rect.width) return;
          const time =
            start + ((end - start) * (event.clientX - rect.left)) / rect.width;
          const nearest = samples.reduce((best, sample) =>
            Math.abs(time - sample.observedAt) <
            Math.abs(time - best.observedAt)
              ? sample
              : best,
          );
          setSelectedTime(nearest.observedAt);
        }}
        onKeyDown={(event) => {
          switch (event.key) {
            case "ArrowUp":
            case "ArrowRight":
              move(index + 1);
              break;
            case "ArrowDown":
            case "ArrowLeft":
              move(index - 1);
              break;
            case "Home":
              move(0);
              break;
            case "End":
              move(last);
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          <path d={gaps.join(" ")} className="fill-muted-foreground/15" />
          <path
            d="M0 50 H100"
            vectorEffect="non-scaling-stroke"
            className="stroke-border"
          />
          <path
            d={lines.join(" ")}
            className="fill-none stroke-primary"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={resets.join(" ")}
            className="fill-none stroke-warning"
            strokeDasharray="4 3"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {samples.map((sample, i) => (
          <span
            key={sample.observedAt}
            aria-hidden="true"
            className={cn(
              "absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full",
              sample.resetBefore ? "bg-warning" : "bg-primary",
              i === index && "z-10 size-2.5 ring-2 ring-background",
            )}
            style={{ left: x(sample.observedAt) + "%", top: y(sample) + "%" }}
          />
        ))}
      </div>
      <div className="flex flex-wrap justify-between gap-1 text-muted-foreground">
        <span>{format(start)}</span>
        {last > 0 && <span>{format(end)}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="h-0.5 w-3 bg-primary" />
          {ru ? "Расход" : "Usage"}
        </span>
        {gaps.length > 0 && (
          <span className="flex items-center gap-1">
            <span className="size-3 bg-muted-foreground/15" />
            {ru ? "Нет данных" : "No data"}
          </span>
        )}
        {resets.length > 0 && (
          <span className="flex items-center gap-1">
            <span className="w-3 border-t-2 border-dashed border-warning" />
            {ru ? "Сброс лимита" : "Quota reset"}
          </span>
        )}
        <div className="ml-auto flex items-center">
          <Button
            type="button"
            size="icon"
            className="size-7"
            variant="ghost"
            aria-label={ru ? "Предыдущий замер" : "Previous measurement"}
            disabled={!index}
            onClick={() => move(index - 1)}
          >
            <Icon name="ChevronLeft" />
          </Button>
          <Button
            type="button"
            size="icon"
            className="size-7"
            variant="ghost"
            aria-label={ru ? "Следующий замер" : "Next measurement"}
            disabled={index === last}
            onClick={() => move(index + 1)}
          >
            <Icon name="ChevronRight" />
          </Button>
        </div>
      </div>
    </div>
  );
}
