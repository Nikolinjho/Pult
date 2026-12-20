import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type Ref,
} from "react";
import { formatQueuedMessagePreview } from "@pult/client-core";
import {
  customScheduleAt,
  formatDateInputValue,
} from "@pult/shared-ui/lib/schedule-time";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { cn } from "@pult/shared-ui/lib/utils";
import { durationToCompactString } from "@pult/thread-view";
import { useLanguage, useTranslate } from "@/lib/i18n";
import { SEND_TIME_STEP, type GroupSchedule } from "./queued-message-schedule";

type Gesture =
  | { kind: "keyboard"; restore: () => void }
  | {
      kind: "pointer";
      id: number;
      x: number;
      at: number;
      msPerPixel: number;
      restore: () => void;
    };

export interface TimeScaleHandle {
  cancel: () => boolean;
}

interface ScaleProps {
  ref?: Ref<TimeScaleHandle>;
  schedule: GroupSchedule;
  disabled: boolean;
  onAdjust: (at: number) => void;
  onRestore: () => void;
  onAccept: () => void;
}

function position(at: number, { start, end }: GroupSchedule) {
  return ((at - start) / (end - start)) * 100;
}

function TimeHandle({
  ref,
  schedule,
  time,
  label,
  disabled,
  onAdjust,
  onRestore,
  onAccept,
}: ScaleProps & { time: number; label: string }) {
  const language = useLanguage();
  const t = useTranslate();
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const dragging = gesture?.kind === "pointer";
  const { start, end, min, max } = schedule;

  const cancel = useCallback(() => {
    if (!gesture) return false;
    gesture.restore();
    setGesture(null);
    return true;
  }, [gesture]);
  useImperativeHandle(ref, () => ({ cancel }), [cancel]);
  useEffect(() => {
    if (!dragging) return;
    window.addEventListener("blur", cancel);
    return () => window.removeEventListener("blur", cancel);
  }, [cancel, dragging]);

  function adjust(at: number) {
    const next = Math.max(min, Math.min(max, at));
    if (!disabled && next !== time) onAdjust(next);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    if (!dragging || event.pointerId !== gesture.id) return;
    const delta = (event.clientX - gesture.x) * gesture.msPerPixel;
    const snapped =
      Math.round((gesture.at + delta) / SEND_TIME_STEP) * SEND_TIME_STEP;
    adjust(Math.abs(event.clientX - gesture.x) < 2 ? gesture.at : snapped);
  }

  function interrupt(event: PointerEvent<HTMLButtonElement>) {
    if (dragging && event.pointerId === gesture.id) cancel();
  }

  return (
    <button
      type="button"
      role="slider"
      data-vaul-no-drag=""
      aria-label={t("Send time for {message}").replace(
        "{message}",
        () => label,
      )}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={time}
      aria-valuetext={new Date(time).toLocaleString(language, {
        dateStyle: "medium",
        timeStyle: "short",
        hourCycle: "h23",
      })}
      disabled={disabled}
      className={cn(
        "absolute top-1/2 z-10 flex h-8 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full border border-timeline-accent/70 bg-surface-raised-solid/95 font-medium text-timeline-accent shadow-sm backdrop-blur-sm select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 pointer-coarse:h-10 motion-safe:transition-[width] motion-safe:duration-150 motion-safe:ease-out",
        dragging ? "w-20" : "w-14",
      )}
      style={{ left: `${position(time, schedule)}%` }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary || dragging || disabled)
          return;
        const width =
          event.currentTarget.parentElement?.getBoundingClientRect().width;
        if (!width) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        setGesture({
          kind: "pointer",
          id: event.pointerId,
          x: event.clientX,
          at: time,
          msPerPixel: (end - start) / width,
          restore: onRestore,
        });
      }}
      onPointerMove={move}
      onPointerUp={(event) => {
        if (!dragging || event.pointerId !== gesture.id) return;
        move(event);
        setGesture(null);
      }}
      onPointerCancel={interrupt}
      onLostPointerCapture={interrupt}
      onBlur={() => {
        if (gesture?.kind === "keyboard") setGesture(null);
      }}
      onKeyDown={(event) => {
        if (dragging || disabled) return;
        if (isNonImeKey(event, "Enter")) {
          event.preventDefault();
          setGesture(null);
          onAccept();
          return;
        }
        const targets: Record<string, number> = {
          ArrowLeft: time - SEND_TIME_STEP,
          ArrowRight: time + SEND_TIME_STEP,
          ArrowDown: time - SEND_TIME_STEP,
          ArrowUp: time + SEND_TIME_STEP,
          Home: min,
          End: max,
        };
        if (!Object.hasOwn(targets, event.key)) return;
        event.preventDefault();
        if (!gesture) setGesture({ kind: "keyboard", restore: onRestore });
        adjust(targets[event.key]);
      }}
    >
      {customScheduleAt(time).time}
    </button>
  );
}

function waitLabel(ms: number, russian: boolean) {
  const duration = durationToCompactString(ms);
  if (!russian) return duration;
  const units: Record<string, string> = {
    ms: " мс",
    s: " с",
    m: " мин",
    h: " ч",
  };
  return duration.replace(/ms|h|m|s/g, (unit) => units[unit]);
}

export function QueuedMessageGroupScale(props: ScaleProps) {
  const { schedule } = props;
  const { rows, start, end, togetherAt } = schedule;
  const language = useLanguage();
  const t = useTranslate();
  const scroller = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLLIElement>(null);
  const selectedIndex = rows.findIndex((row) => row.selected);
  useLayoutEffect(() => {
    const list = scroller.current;
    const row = active.current;
    if (!list || !row) return;
    const offset =
      row.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
    if (offset > 0) list.scrollTop += offset;
  }, [selectedIndex]);

  const acrossDays = formatDateInputValue(start) !== formatDateInputValue(end);
  const date = new Intl.DateTimeFormat(language, {
    month: "short",
    day: "numeric",
  });
  const deadline = position(togetherAt, schedule);
  return (
    <div className="flex min-w-0 flex-col gap-1 text-xs tabular-nums">
      <div ref={scroller} className="relative max-h-64 overflow-y-auto">
        <div
          aria-hidden
          className="sticky top-0 z-20 flex justify-between bg-background px-10 py-1 text-center text-muted-foreground"
        >
          {[start, (start + end) / 2, end].map((at) => (
            <span
              key={at}
              className="flex w-0 flex-col items-center whitespace-nowrap"
            >
              {acrossDays && <span>{date.format(at)}</span>}
              {customScheduleAt(at).time}
            </span>
          ))}
        </div>
        <div className="relative">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 inset-x-10"
          >
            <span
              className="absolute inset-y-0 border-l border-dashed border-timeline-accent/70"
              style={{ left: `${deadline}%` }}
            />
          </div>
          <ol className="space-y-1">
            {rows.map(({ message, selected, time }) => {
              const label = message.systemNotice
                ? t("System notice")
                : formatQueuedMessagePreview(message.content);
              const left = time === null ? 0 : position(time, schedule);
              return (
                <li
                  key={message.id}
                  ref={selected ? active : undefined}
                  className="relative flex flex-col gap-1"
                >
                  <div className="flex items-center gap-2 bg-background">
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        selected && "font-medium text-timeline-accent",
                      )}
                      title={label}
                    >
                      {label}
                    </span>
                    {time === null ? (
                      <span className="text-muted-foreground">
                        {t("No send time")}
                      </span>
                    ) : (
                      <>
                        {acrossDays && (
                          <span className="text-muted-foreground">
                            {date.format(time)}
                          </span>
                        )}
                        {time < togetherAt && (
                          <span className="text-muted-foreground">
                            {t("Wait {duration}").replace(
                              "{duration}",
                              waitLabel(togetherAt - time, language === "ru"),
                            )}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  {time !== null && (
                    <div className="relative mx-10 flex h-10 items-center">
                      <div
                        aria-hidden
                        className="h-1.5 w-full rounded-full bg-muted"
                      >
                        <span
                          className="absolute h-1.5 rounded-full bg-timeline-accent/60"
                          style={{
                            left: `${left}%`,
                            width: `${deadline - left}%`,
                          }}
                        />
                      </div>
                      {selected ? (
                        <TimeHandle {...props} time={time} label={label} />
                      ) : (
                        <span
                          className="absolute -translate-x-1/2 rounded-full border bg-surface-raised-solid px-2 py-1 font-medium"
                          style={{ left: `${left}%` }}
                        >
                          {customScheduleAt(time).time}
                        </span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}
