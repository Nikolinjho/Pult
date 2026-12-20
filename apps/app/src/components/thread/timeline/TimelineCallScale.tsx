import { createContext, useContext, useState, type ReactNode } from "react";
import type { InterfaceLanguage } from "@pult/domain";
import {
  durationToCompactString,
  largestCallOverlap,
  timelineCallName,
  type TimelineCallInterval,
  type TimelineCallTiming,
} from "@pult/thread-view";
import { cn } from "@pult/shared-ui/lib/utils";
import { CONTROL_HOVER_TRANSITION } from "@pult/shared-ui/motion";
import { useLanguage } from "@/lib/i18n";

const CallScaleContext = createContext<{
  timing: TimelineCallTiming;
  language: InterfaceLanguage;
  selected: TimelineCallInterval;
  active: TimelineCallInterval;
  select: (id: string) => void;
  hover: (id: string | null) => void;
  focus: (id: string | null) => void;
} | null>(null);

const russianUnits: Record<string, string> = {
  ms: " мс",
  s: " с",
  m: " мин",
  h: " ч",
};

function duration(ms: number, language: InterfaceLanguage) {
  if (ms === 0) return "0";
  const text = durationToCompactString(ms);
  return language === "ru"
    ? text.replace(/ms|h|m|s/g, (unit) => russianUnits[unit] ?? unit)
    : text;
}

function exactDuration(ms: number, language: InterfaceLanguage) {
  if (ms < 1000 || ms % 1000 === 0) return duration(ms, language);
  const seconds = String(ms / 1000);
  return language === "ru" ? `${seconds.replace(".", ",")} с` : `${seconds}s`;
}

export function TimelineCallSummary({
  timing,
}: {
  timing: TimelineCallTiming;
}) {
  const language = useLanguage();
  const { longest, elapsedMs, partial } = timing;
  const elapsed = duration(elapsedMs, language);
  const label = partial
    ? language === "ru"
      ? `По известным отметкам · ${elapsed}`
      : `Timed calls · ${elapsed}`
    : elapsed;
  const detail =
    longest &&
    `${language === "ru" ? "Дольше всего" : "Longest"} · ${timelineCallName(longest)} ${duration(longest.durationMs, language)}`;
  return (
    <span
      className="min-w-0 truncate text-xs text-muted-foreground tabular-nums"
      title={detail ? `${label} · ${detail}` : label}
    >
      {label}
      {detail && ` · ${detail}`}
    </span>
  );
}

function callRange(
  timing: TimelineCallTiming,
  call: TimelineCallInterval,
  language: InterfaceLanguage,
) {
  const start = exactDuration(call.start - timing.start, language);
  const end = exactDuration(call.end - timing.start, language);
  return `${timelineCallName(call)} · ${start}–${end} (${exactDuration(call.durationMs, language)})`;
}

const trackClass =
  "ml-auto flex w-1/2 items-center gap-2 pl-2 text-xs tabular-nums @sm/calls:w-3/5";
const durationClass =
  "w-12 shrink-0 truncate text-right text-muted-foreground @sm/calls:w-16";

const russianPlural = new Intl.PluralRules("ru");

function timingLabel(timing: TimelineCallTiming, language: InterfaceLanguage) {
  const count = timing.calls.size;
  const elapsed = duration(timing.elapsedMs, language);
  if (language === "ru") {
    const form = russianPlural.select(count);
    const noun =
      form === "one" ? "операция" : form === "few" ? "операции" : "операций";
    return `${count} ${noun} за ${elapsed}`;
  }
  return `${count} ${count === 1 ? "call" : "calls"} in ${elapsed}`;
}

export function TimelineCallScale({
  timing,
  children,
}: {
  timing: TimelineCallTiming | null;
  children: ReactNode;
}) {
  const language = useLanguage();
  const [selectedId, select] = useState<string | null>(null);
  const [hoveredId, hover] = useState<string | null>(null);
  const [focusedId, focus] = useState<string | null>(null);
  if (hoveredId !== null && !timing?.calls.has(hoveredId)) hover(null);
  if (focusedId !== null && !timing?.calls.has(focusedId)) focus(null);
  const selected =
    (selectedId && timing?.calls.get(selectedId)) ||
    timing?.longest ||
    timing?.calls.values().next().value;
  const active =
    (hoveredId && timing?.calls.get(hoveredId)) ||
    (focusedId && timing?.calls.get(focusedId)) ||
    selected;
  const scale =
    timing && selected && active
      ? { timing, selected, active, select, hover, focus, language }
      : null;
  const overlap = scale && largestCallOverlap(scale.timing, scale.active);
  const other = overlap && timelineCallName(overlap.other);
  const parallel = overlap && exactDuration(overlap.overlapMs, language);
  const total = overlap && exactDuration(overlap.elapsedMs, language);
  return (
    <CallScaleContext.Provider value={scale}>
      <div
        role={timing ? "group" : undefined}
        aria-label={
          timing
            ? language === "ru"
              ? "Время вызовов"
              : "Call timings"
            : undefined
        }
        className={
          timing ? "@container/calls flex min-w-0 flex-col gap-1" : undefined
        }
      >
        {timing && (
          <div className="flex items-center text-xs text-muted-foreground">
            <span className="w-1/2 truncate font-medium @sm/calls:w-2/5">
              {timingLabel(timing, language)}
            </span>
            <div
              aria-hidden
              className={cn(trackClass, "text-subtle-foreground")}
            >
              <div className="relative flex min-w-0 flex-1 justify-between whitespace-nowrap">
                <span>0</span>
                {timing.elapsedMs >= 3 &&
                  timing.elapsedMs < 3_600_000 &&
                  [1, 2].map((tick) => (
                    <span
                      key={tick}
                      className="absolute hidden -translate-x-1/2 @xl/calls:block"
                      style={{ left: `${(tick / 3) * 100}%` }}
                    >
                      {duration((timing.elapsedMs * tick) / 3, language)}
                    </span>
                  ))}
                <span className="truncate">
                  {duration(timing.elapsedMs, language)}
                </span>
              </div>
              <span className={durationClass} />
            </div>
          </div>
        )}
        {children}
        {scale && (
          <div
            role="status"
            className="rounded-md bg-surface-recessed px-2 py-1 text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere]"
          >
            <div
              key={scale.active.row.id}
              className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-200"
            >
              <span
                className={cn(
                  "font-medium",
                  scale.active.row.status === "error"
                    ? "text-destructive-text"
                    : "text-foreground",
                )}
              >
                {callRange(scale.timing, scale.active, language)}
              </span>
              {overlap &&
                (language === "ru"
                  ? ` · Параллельно с «${other}» ${parallel}. Вместе ${total}.`
                  : ` · Overlapped with “${other}” for ${parallel}. Together they took ${total}.`)}
            </div>
          </div>
        )}
      </div>
    </CallScaleContext.Provider>
  );
}

export function useTimelineCallBar(rowId: string | null) {
  const scale = useContext(CallScaleContext);
  if (!scale || rowId === null) return null;
  const call = scale.timing.calls.get(rowId);
  if (!call) return null;
  const { timing, selected, select, language, hover, focus } = scale;
  const range = callRange(timing, call, language);
  const active = scale.active === call;
  const failed = call.row.status === "error";
  const bar = (
    <button
      type="button"
      aria-label={range}
      aria-pressed={selected === call}
      className={cn(
        trackClass,
        "absolute top-0 right-0 h-5 rounded hover:bg-muted focus-visible:outline-1 focus-visible:outline-ring max-md:pointer-coarse:h-7",
        CONTROL_HOVER_TRANSITION,
        "motion-reduce:transition-none",
      )}
      onClick={() => select(rowId)}
    >
      <span className="relative h-2 min-w-0 flex-1 rounded-sm bg-foreground/5">
        <span
          className={cn(
            "absolute inset-y-0 min-w-px rounded-sm motion-safe:transition-[left,width,scale,opacity] motion-safe:duration-200 motion-safe:ease-out",
            failed
              ? "bg-destructive-text"
              : call.row.status === "interrupted"
                ? "bg-subtle-foreground"
                : "bg-timeline-accent",
            active ? "scale-y-150" : "opacity-60",
          )}
          style={{
            left: `${((call.start - timing.start) / timing.elapsedMs) * 100}%`,
            width: `${(call.durationMs / timing.elapsedMs) * 100}%`,
          }}
        />
      </span>
      <span
        className={cn(durationClass, active && "font-medium text-foreground")}
        title={range}
      >
        {duration(call.durationMs, language)}
      </span>
    </button>
  );
  return {
    bar,
    rowProps: {
      "data-call-active": active || undefined,
      className: cn(
        "relative isolate min-h-5 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-z-10 before:h-5 before:rounded before:opacity-0 data-[call-active]:before:opacity-100 motion-safe:before:transition-opacity motion-safe:before:duration-200 max-md:pointer-coarse:min-h-7 max-md:pointer-coarse:before:h-7",
        failed ? "before:bg-destructive/10" : "before:bg-timeline-accent/10",
      ),
      onMouseEnter: () => hover(rowId),
      onMouseLeave: () => hover(null),
      onFocus: () => {
        hover(null);
        focus(rowId);
      },
      onBlur: () => focus(null),
    },
  };
}
