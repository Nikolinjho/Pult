import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import { isImeComposing, isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { cn } from "@pult/shared-ui/lib/utils";
import { useTranslate } from "@/lib/i18n";

interface Reply {
  id: string;
  text: string;
}

interface Drag {
  pointerId: number;
  startX: number;
  lastY: number;
  height: number;
  id: string;
  fraction: number;
}

interface Preview {
  id: string;
  zoom: number;
  fraction: number | null;
}

interface DelegationReplyRulerProps {
  replies: readonly Reply[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function clamp(value: number, max: number) {
  return Math.min(max, Math.max(0, value));
}

function tickIndexes(last: number, current: number) {
  const ticks = new Set<number>();
  const slots = Math.min(last, 120);
  for (let i = 0; i <= slots; i++) ticks.add(Math.round((i * last) / slots));
  for (
    let i = Math.max(0, current - 6);
    i <= Math.min(last, current + 6);
    i++
  ) {
    ticks.add(i);
  }
  return [...ticks];
}

export function DelegationReplyRuler({
  replies,
  selectedId,
  onSelect,
}: DelegationReplyRulerProps) {
  const t = useTranslate();
  const track = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const last = replies.length - 1;
  const index = replies.findIndex(
    (reply) => reply.id === (preview?.id ?? selectedId),
  );

  if (preview && (index < 0 || last < 1)) setPreview(null);

  const releasePointer = useCallback(() => {
    const active = drag.current;
    drag.current = null;
    if (active && handle.current?.hasPointerCapture(active.pointerId)) {
      handle.current.releasePointerCapture(active.pointerId);
    }
  }, []);
  const cancel = useCallback(() => {
    releasePointer();
    setPreview(null);
  }, [releasePointer]);

  const choosing = preview !== null;
  useLayoutEffect(() => {
    if (!choosing) return;
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      releasePointer();
    };
  }, [cancel, choosing, releasePointer]);

  const current = Math.max(0, index);
  const reply = replies[current];
  if (!reply || last < 1) return null;

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || drag.current) return;
    const height = track.current?.getBoundingClientRect().height;
    if (!height || !reply) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      return;
    }
    event.currentTarget.focus({ preventScroll: true });
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      lastY: event.clientY,
      height,
      id: reply.id,
      fraction: 0,
    };
    setPreview({ id: reply.id, zoom: 1, fraction: 0 });
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const previous = replies.findIndex((item) => item.id === active.id);
    if (previous < 0) return cancel();
    const zoom = 1 + 3 * clamp((event.clientX - active.startX) / 100, 1);
    const delta =
      ((event.clientY - active.lastY) * last) / active.height / zoom;
    const position = clamp(previous + active.fraction + delta, last);
    const next = Math.round(position);
    const item = replies[next];
    if (!item) return cancel();
    active.lastY = event.clientY;
    active.fraction = position - next;
    active.id = item.id;
    if (event.type === "pointerup") {
      cancel();
      onSelect(item.id);
    } else {
      setPreview({ id: item.id, zoom, fraction: active.fraction });
    }
  }

  function interrupt(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) cancel();
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isImeComposing(event) || event.altKey || event.metaKey || event.ctrlKey)
      return;
    if (isNonImeKey(event, "Escape") && preview) {
      event.preventDefault();
      event.stopPropagation();
      return cancel();
    }
    const commit = isNonImeKey(event, "Enter");
    let next = current;
    switch (event.key) {
      case "ArrowUp":
      case "ArrowLeft":
        next--;
        break;
      case "ArrowDown":
      case "ArrowRight":
        next++;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = last;
        break;
      default:
        if (!commit && event.key !== " ") return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (drag.current) return;
    const item = replies[clamp(next, last)];
    if (!item) return;
    if (commit) {
      cancel();
      onSelect(item.id);
    } else {
      setPreview({ id: item.id, zoom: 1, fraction: null });
    }
  }

  const focus = clamp(current + (preview?.fraction ?? 0), last);
  const percent = (100 * focus) / last;
  const zoom = preview?.zoom ?? 1;
  const label = t("Reply {index} of {total}")
    .replace("{index}", String(current + 1))
    .replace("{total}", String(replies.length));
  const excerpt =
    reply.text.trimStart().slice(0, 160).replace(/\s+/g, " ") || t("Message");
  const hint = t(
    "Drag up or down. Move right for finer control. Use the arrow keys to choose, Enter to jump, or Esc to cancel.",
  );

  return (
    <div
      ref={track}
      className="pointer-events-none absolute inset-x-0 inset-y-5 z-20 select-none"
    >
      <div
        aria-hidden
        className="absolute inset-y-0 left-0 w-14 overflow-hidden"
      >
        {tickIndexes(last, current).map((tick) => {
          const distance = Math.abs(tick - focus);
          const spread = preview ? 12 * zoom : 0;
          const offset =
            Math.sign(tick - focus) * (1 - Math.exp(-distance / 3)) * spread;
          return (
            <span
              key={tick}
              className={cn(
                "absolute left-2 h-0.5 rounded-full",
                distance < 4 ? "bg-timeline-accent" : "bg-subtle-foreground/75",
              )}
              style={{
                top:
                  tick === 0
                    ? 0
                    : tick === last
                      ? "calc(100% - 2px)"
                      : `calc(${(100 * tick) / last}% + ${offset}px)`,
                width:
                  (tick % 5 === 0 ? 16 : 8) +
                  Math.max(0, 1 - distance / 6) * 16,
              }}
            />
          );
        })}
      </div>
      <TooltipProvider delayDuration={350}>
        <Tooltip>
          <TooltipTrigger asChild>
            <div
              ref={handle}
              role="slider"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={t("Choose a subagent reply")}
              aria-description={hint}
              aria-valuemin={1}
              aria-valuemax={replies.length}
              aria-valuenow={current + 1}
              aria-valuetext={`${label} · ${excerpt}`}
              className={cn(
                "pointer-events-auto absolute left-7 flex -translate-x-1/2 -translate-y-1/2 cursor-ns-resize touch-none items-center justify-center rounded-full bg-timeline-accent text-xs font-medium text-background tabular-nums hover:ring-2 hover:ring-timeline-accent/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-[width] motion-safe:duration-150 motion-reduce:transition-none",
                COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS,
                preview?.fraction != null ? "w-14" : "w-10",
              )}
              style={{ top: `${percent}%` }}
              onPointerDown={start}
              onPointerMove={move}
              onPointerUp={move}
              onPointerCancel={interrupt}
              onLostPointerCapture={interrupt}
              onKeyDown={keyDown}
              onBlur={cancel}
            >
              {String(current + 1).padStart(2, "0")}
            </div>
          </TooltipTrigger>
          {!preview && (
            <TooltipContent side="right" className="motion-reduce:animate-none">
              {hint}
            </TooltipContent>
          )}
        </Tooltip>
      </TooltipProvider>
      {preview && (
        <div
          aria-hidden
          className="absolute right-2 left-16 flex max-w-sm flex-col gap-1 rounded-lg border border-border bg-popover px-3 py-2 text-sm text-foreground shadow-sm"
          style={{ top: `${percent}%`, transform: `translateY(-${percent}%)` }}
        >
          <span className="text-xs font-medium text-timeline-accent tabular-nums">
            {label} ·{" "}
            {t("Precision ×{zoom}").replace(
              "{zoom}",
              zoom.toFixed(1).replace(/\.0$/, ""),
            )}
          </span>
          <span className="line-clamp-2 wrap-anywhere">{excerpt}</span>
        </div>
      )}
    </div>
  );
}
