import { useId } from "react";
import { Icon } from "@/components/ui/icon";
import { CONTROL_HOVER_TRANSITION } from "@/components/ui/motion";
import { cn } from "@/lib/utils";
import { EVENT_SKIP_REASONS } from "./src/event-skip-reasons";
import type {
  AutomationRunResponse,
  AutomationRunStatus,
} from "./src/rpc-types";

type Language = "en" | "ru";

export const runLabels = {
  en: {
    runs: "Runs",
    unavailableRuns: "Runs unavailable.",
    refreshError: "Couldn’t refresh runs.",
    retry: "Retry",
    loading: "Loading runs",
    loadingMore: "Loading…",
    loadMore: "Load more",
    empty: "No runs yet.",
    runNow: "Run now",
    silent: "no output — silent gate, nothing surfaced",
    title: "Recent run timings",
    delay: "Delay",
    duration: "Execution",
    seconds: "Seconds",
    scheduled: "Scheduled for",
    manual: "Manual",
    event: "Event",
    running: "Running",
    skipped: "Skipped",
    failed: "Failed",
    succeeded: "Succeeded",
    unavailable: "Time unavailable",
    unknownSchedule: "Scheduled time unavailable",
    unknownFinish: "Finish time unavailable",
  },
  ru: {
    runs: "Запуски",
    unavailableRuns: "История запусков недоступна.",
    refreshError: "Не удалось обновить историю запусков.",
    retry: "Повторить",
    loading: "Загрузка запусков",
    loadingMore: "Загрузка…",
    loadMore: "Показать ещё",
    empty: "Запусков пока нет.",
    runNow: "Запустить сейчас",
    silent: "Скрипт ничего не вывел",
    title: "Время последних запусков",
    delay: "Задержка",
    duration: "Выполнение",
    seconds: "Секунды",
    scheduled: "По расписанию",
    manual: "Вручную",
    event: "Событие",
    running: "Выполняется",
    skipped: "Пропущен",
    failed: "Ошибка",
    succeeded: "Завершён",
    unavailable: "Время неизвестно",
    unknownSchedule: "Время по расписанию неизвестно",
    unknownFinish: "Время завершения неизвестно",
  },
};

const russianSkipReasons = new Map<string, string>([
  [EVENT_SKIP_REASONS.none, "новых событий нет"],
  [
    EVENT_SKIP_REASONS.remembered,
    "текущие события запомнены, агент запустится на новые",
  ],
  [EVENT_SKIP_REASONS.limit, "дневной лимит запусков исчерпан"],
  [EVENT_SKIP_REASONS.changed, "автоматизация изменилась во время проверки"],
]);

export function runSkipReason(
  run: AutomationRunResponse,
  language: Language,
): string | null {
  if (run.skipReason === null || language === "en") return run.skipReason;
  return russianSkipReasons.get(run.skipReason) ?? run.skipReason;
}

const visuals = {
  running: {
    icon: "Loading",
    className: "animate-spin motion-reduce:animate-none text-muted-foreground",
  },
  failed: { icon: "CircleX", className: "text-destructive-text" },
  skipped: { icon: "ArrowTurnForward", className: "text-subtle-foreground" },
  succeeded: { icon: "CircleCheck", className: "text-success-foreground" },
};

export function RunStatusIcon({
  status,
  language,
}: {
  status: AutomationRunStatus;
  language: Language;
}) {
  const visual = visuals[status];
  return (
    <span
      role="img"
      aria-label={runLabels[language][status]}
      className="inline-flex shrink-0"
    >
      <Icon
        name={visual.icon}
        className={cn(
          "size-3.5",
          visual.className,
          status === "running" && "animate-shine-icon",
        )}
        aria-hidden
      />
    </span>
  );
}

function timestamp(value: number | null) {
  return typeof value === "number" && Number.isFinite(new Date(value).getTime())
    ? value
    : null;
}

function formatters(language: Language) {
  const date = { month: "short", day: "numeric" } as const;
  const time = {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  } as const;
  const clock = { ...time, second: "2-digit" } as const;
  const seconds = new Intl.NumberFormat(language, { maximumFractionDigits: 3 });
  return {
    row: new Intl.DateTimeFormat(language, { ...date, ...time }),
    date: new Intl.DateTimeFormat(language, date),
    clock: new Intl.DateTimeFormat(language, clock),
    zoned: new Intl.DateTimeFormat(language, {
      ...clock,
      timeZoneName: "short",
    }),
    seconds: (ms: number) =>
      seconds.format(ms / 1000) + (language === "ru" ? " с" : "s"),
  };
}

const formats = { en: formatters("en"), ru: formatters("ru") };

export function runTiming(run: AutomationRunResponse, language: Language) {
  const t = runLabels[language];
  const format = formats[language];
  const manual = run.trigger === "manual";
  const skipped = run.status === "skipped";
  const scheduled = manual ? null : timestamp(run.scheduledFor);
  const started = timestamp(run.startedAt);
  const finished = timestamp(run.finishedAt);
  const delay =
    !skipped && scheduled !== null && started !== null
      ? Math.max(0, started - scheduled)
      : null;
  const duration =
    !skipped &&
    run.status !== "running" &&
    started !== null &&
    finished !== null &&
    finished >= started
      ? finished - started
      : null;
  const date = started ?? scheduled;
  return {
    run,
    scheduled,
    started,
    finished,
    delay,
    duration,
    delayText: delay === null ? null : "+" + format.seconds(delay),
    durationText: duration === null ? null : format.seconds(duration),
    rowTime: date === null ? t.unavailable : format.row.format(date),
    manualText: manual ? t.manual : null,
    status: t[run.status],
  };
}

function describeTiming(run: AutomationRunResponse, language: Language) {
  const timing = runTiming(run, language);
  const {
    scheduled,
    started,
    finished,
    duration,
    status,
    delayText,
    durationText,
  } = timing;
  const t = runLabels[language];
  const format = formats[language];
  const date = scheduled ?? started;
  const heading = [
    date === null ? null : format.date.format(date),
    timing.manualText,
    run.event === null ? null : `${t.event}: ${run.event.title}`,
    timing.manualText !== null || run.event !== null
      ? null
      : scheduled === null
        ? t.unknownSchedule
        : `${t.scheduled} ${format.clock.format(scheduled)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const clock = (at: number, reference: number | null, zone = true) => {
    const otherDay =
      reference !== null &&
      new Date(at).toDateString() !== new Date(reference).toDateString();
    const prefix = otherDay ? format.date.format(at) + " " : "";
    return prefix + (zone ? format.zoned : format.clock).format(at);
  };
  let detail: string;
  if (run.status === "skipped") {
    detail = runSkipReason(run, language) || status;
  } else if (started === null) {
    detail = t.unavailable;
  } else if (duration !== null && finished !== null) {
    detail = `${clock(started, scheduled, false)} – ${clock(finished, started)}`;
  } else {
    detail = `${clock(started, scheduled)} · ${run.status === "running" ? status : t.unknownFinish}`;
  }
  const label = [
    heading,
    (run.status === "running" && started !== null) || detail === status
      ? null
      : status,
    detail,
    delayText && `${t.delay} ${delayText}`,
    durationText && `${t.duration} ${durationText}`,
  ]
    .filter(Boolean)
    .join(", ");
  return {
    ...timing,
    heading,
    detail,
    label,
    day: date === null ? null : new Date(date).getDate(),
  };
}

export function RunTimingChart({
  runs,
  language,
  selectedId,
  onSelect,
}: {
  runs: readonly AutomationRunResponse[];
  language: Language;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const detailsId = useId();
  const t = runLabels[language];
  const bars = runs.map((run) => describeTiming(run, language)).reverse();
  const selected = bars.find((bar) => bar.run.id === selectedId);
  if (
    !selected ||
    !bars.some((bar) => bar.delay !== null || bar.duration !== null)
  ) {
    return null;
  }
  const max = Math.max(
    1,
    ...bars.map(({ delay, duration }) => (delay ?? 0) + (duration ?? 0)),
  );
  const showDays =
    new Set(bars.map((bar) => bar.day)).size === bars.length &&
    bars.every((bar) => bar.day !== null);

  return (
    <div
      role="group"
      aria-label={t.title}
      className="flex min-w-0 flex-col gap-2 p-3 text-xs text-muted-foreground"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {bars.some((bar) => bar.delay !== null) && (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-warning-text" />
            {t.delay}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-timeline-accent" />
          {t.duration}
        </span>
        {bars.some((bar) => bar.manualText) && (
          <span className="inline-flex items-center gap-1">
            <Icon name="Play" className="size-3" aria-hidden />
            {t.manual}
          </span>
        )}
        {bars.some((bar) => bar.run.status === "skipped") && (
          <span className="inline-flex items-center gap-1">
            <Icon name="ArrowTurnForward" className="size-3" aria-hidden />
            {t.skipped}
          </span>
        )}
        <span className="ml-auto">{t.seconds}</span>
      </div>
      <div className="relative flex min-w-0 overflow-x-auto">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-5 flex h-24 flex-col justify-evenly"
        >
          {[1, 2, 3].map((line) => (
            <span key={line} className="border-t border-border/60" />
          ))}
        </div>
        {bars.map(({ run, label, day, delay, duration, manualText }, index) => (
          <button
            key={run.id}
            type="button"
            aria-label={`${showDays ? day : `#${index + 1}`}, ${label}`}
            title={label}
            aria-pressed={run.id === selectedId}
            aria-controls={detailsId}
            onClick={() => onSelect(run.id)}
            className={cn(
              "relative flex min-w-6 flex-1 cursor-pointer flex-col items-center rounded-md pb-1 tabular-nums hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-surface-selected aria-pressed:text-foreground aria-pressed:underline underline-offset-2",
              CONTROL_HOVER_TRANSITION,
            )}
          >
            <span aria-hidden className="flex h-5 items-center">
              {manualText && <Icon name="Play" className="size-3" />}
              {run.status === "running" && (
                <Icon
                  name="Loading"
                  className="size-3 animate-spin motion-reduce:animate-none"
                />
              )}
            </span>
            <span
              aria-hidden
              className="flex h-24 w-1/2 max-w-7 flex-col items-center justify-end"
            >
              {run.status === "skipped" ? (
                <Icon name="ArrowTurnForward" className="size-3.5" />
              ) : (
                <>
                  {duration !== null && duration > 0 && (
                    <span
                      className="min-h-px w-full rounded-t-sm bg-timeline-accent"
                      style={{ height: `${(100 * duration) / max}%` }}
                    />
                  )}
                  {delay !== null && delay > 0 && (
                    <span
                      className={cn(
                        "min-h-px w-full bg-warning-text",
                        !duration && "rounded-t-sm",
                      )}
                      style={{ height: `${(100 * delay) / max}%` }}
                    />
                  )}
                  {!duration && !delay && (
                    <span className="h-px w-full bg-subtle-foreground" />
                  )}
                </>
              )}
            </span>
            <span className="pt-1">{showDays ? day : `#${index + 1}`}</span>
          </button>
        ))}
      </div>
      <div
        id={detailsId}
        aria-live="polite"
        className="flex flex-wrap items-center gap-2 border-t border-border pt-2"
      >
        <RunStatusIcon status={selected.run.status} language={language} />
        <div className="min-w-0 flex-auto [overflow-wrap:anywhere]">
          <div className="font-medium tabular-nums text-foreground">
            {selected.heading}
          </div>
          <div className="tabular-nums">{selected.detail}</div>
        </div>
        {selected.delayText && (
          <span className="rounded bg-warning/10 px-1.5 py-1 font-medium tabular-nums text-warning-text">
            <span>{t.delay} </span>
            {selected.delayText}
          </span>
        )}
        {selected.durationText && (
          <span className="rounded bg-timeline-accent/10 px-1.5 py-1 font-medium tabular-nums text-foreground">
            <span>{t.duration} </span>
            {selected.durationText}
          </span>
        )}
      </div>
    </div>
  );
}
