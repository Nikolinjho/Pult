import { createContext, useContext, useState, type ReactNode } from "react";
import type { InterfaceLanguage } from "@pult/domain";
import {
  largestCallOverlap,
  timelineCallName,
  type TimelineCallInterval,
  type TimelineCallTiming,
  type TimelineTitle,
} from "@pult/thread-view";
import { cn } from "@pult/shared-ui/lib/utils";
import { CONTROL_HOVER_TRANSITION } from "@pult/shared-ui/motion";
import { durationText } from "@/lib/duration-text";
import { pluralLabel, useLanguage } from "@/lib/i18n";
import { useLocalizedTimelineTitle } from "./timeline-title-language.js";

const CallScaleContext = createContext<{
  timing: TimelineCallTiming;
  language: InterfaceLanguage;
  selected: TimelineCallInterval;
  active: TimelineCallInterval;
  select: (id: string) => void;
  hover: (id: string | null) => void;
  focus: (id: string | null) => void;
} | null>(null);

function duration(ms: number, language: InterfaceLanguage) {
  return ms === 0 ? "0" : durationText(ms, language);
}

function exactDuration(ms: number, language: InterfaceLanguage) {
  if (ms < 1000 || ms % 1000 === 0) return duration(ms, language);
  const seconds = String(ms / 1000);
  return language === "ru"
    ? `${seconds.replace(".", ",")}\u00a0с`
    : `${seconds}s`;
}

export const TIMELINE_CALL_ROW_HEIGHT_CLASS =
  "min-h-6 max-md:pointer-coarse:min-h-7";

export function TimelineCallSummary({
  timing,
  title,
  children,
}: {
  timing: TimelineCallTiming;
  title: TimelineTitle;
  children: ReactNode;
}) {
  const language = useLanguage();
  const localizedTitle = useLocalizedTimelineTitle(title);
  const { longest, elapsedMs, partial } = timing;
  const elapsed = duration(elapsedMs, language);
  const note =
    language === "ru" ? "· по известным отметкам" : "· timed calls only";
  const detail = `${language === "ru" ? "Дольше всего" : "Longest"} · ${timelineCallName(longest)} ${duration(longest.durationMs, language)}`;
  const titleText = localizedTitle.segments
    .map((segment) => segment.text)
    .join(" ");
  return (
    <span
      className="relative inline-flex min-w-0 max-w-full items-baseline gap-1.5"
      title={`${titleText}\n${elapsed}${partial ? ` ${note}` : ""}\n${detail}`}
    >
      {children}{" "}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {elapsed}
      </span>{" "}
      {partial && (
        <span className="max-w-max min-w-0 grow basis-0 truncate text-xs text-muted-foreground">
          {note}
        </span>
      )}{" "}
      <span className="sr-only">· {detail}</span>
    </span>
  );
}

function callTime(
  timing: TimelineCallTiming,
  call: TimelineCallInterval,
  language: InterfaceLanguage,
) {
  const start = exactDuration(call.start - timing.start, language);
  const end = exactDuration(call.end - timing.start, language);
  return ` · ${start}–${end}\u00a0(${exactDuration(call.durationMs, language)})`;
}

function hasParallelCalls(timing: TimelineCallTiming) {
  const calls = [...timing.calls.values()].sort(
    (left, right) => left.start - right.start,
  );
  let end = -Infinity;
  for (const call of calls) {
    if (call.start < end) return true;
    end = call.end;
  }
  return false;
}

function CallDetailLine({
  before,
  name,
  after,
  extra,
  className,
}: {
  before?: string;
  name: string;
  after: string;
  extra?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("relative flex overflow-hidden whitespace-pre", className)}
    >
      {before && <span className="shrink-0">{before}</span>}
      <span className="min-w-0 overflow-hidden text-ellipsis">{name}</span>
      <span className="shrink-0">{after}</span>
      {extra && <span className="shrink-0 @max-sm/calls:sr-only">{extra}</span>}
    </div>
  );
}

const trackClass =
  "ml-auto flex w-1/2 items-center gap-2 pl-2 text-xs tabular-nums @sm/calls:w-3/5";
const durationClass =
  "w-12 shrink-0 truncate text-right text-muted-foreground @sm/calls:w-16";

function timingLabel(timing: TimelineCallTiming, language: InterfaceLanguage) {
  const calls = pluralLabel(language, timing.calls.size, {
    en: ["{count} call", "{count} calls"],
    ru: ["{count} операция", "{count} операции", "{count} операций"],
  });
  const elapsed = duration(timing.elapsedMs, language);
  return `${calls} ${language === "ru" ? "за" : "in"} ${elapsed}`;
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
    (selectedId && timing?.calls.get(selectedId)) || timing?.longest;
  const active =
    (hoveredId && timing?.calls.get(hoveredId)) ||
    (focusedId && timing?.calls.get(focusedId)) ||
    selected;
  const scale =
    timing && selected && active
      ? { timing, selected, active, select, hover, focus, language }
      : null;
  const overlap = scale && largestCallOverlap(scale.timing, scale.active);
  const activeLine = scale && {
    name: timelineCallName(scale.active),
    after: callTime(scale.timing, scale.active, language),
  };
  const parallel = overlap && exactDuration(overlap.overlapMs, language);
  const total = overlap && exactDuration(overlap.elapsedMs, language);
  const overlapLine = overlap && {
    before: language === "ru" ? "Параллельно с «" : "Overlapped with “",
    name: timelineCallName(overlap.other),
    after: language === "ru" ? `» ${parallel}.` : `” for ${parallel}.`,
    extra:
      language === "ru" ? ` Вместе ${total}.` : ` Together they took ${total}.`,
  };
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
              <div className="relative flex min-w-0 flex-1 justify-between gap-2 whitespace-nowrap">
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
        {scale && activeLine && (
          <div
            role="status"
            className="rounded-md bg-surface-recessed px-2 py-1 text-xs text-muted-foreground tabular-nums"
            title={[
              `${activeLine.name}${activeLine.after}`,
              ...(overlapLine
                ? [
                    `${overlapLine.before}${overlapLine.name}${overlapLine.after}${overlapLine.extra}`,
                  ]
                : []),
            ].join("\n")}
          >
            <div
              key={scale.active.row.id}
              className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-200"
            >
              <CallDetailLine
                {...activeLine}
                className={cn(
                  "font-medium",
                  scale.active.row.status === "error"
                    ? "text-destructive-text"
                    : "text-foreground",
                )}
              />
              {hasParallelCalls(scale.timing) && (
                <div className="h-[1lh]" data-call-overlap="">
                  {overlapLine && <CallDetailLine {...overlapLine} />}
                </div>
              )}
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
  const range = `${timelineCallName(call)}${callTime(timing, call, language)}`;
  const active = scale.active === call;
  const failed = call.row.status === "error";
  const bar = (
    <button
      type="button"
      aria-label={range}
      aria-pressed={selected === call}
      className={cn(
        trackClass,
        "absolute top-0 right-0 h-6 rounded hover:bg-muted focus-visible:outline-1 focus-visible:outline-ring max-md:pointer-coarse:h-7",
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
        TIMELINE_CALL_ROW_HEIGHT_CLASS,
        "relative isolate before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-z-10 before:h-6 before:rounded before:opacity-0 data-[call-active]:before:opacity-100 motion-safe:before:transition-opacity motion-safe:before:duration-200 max-md:pointer-coarse:before:h-7",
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
