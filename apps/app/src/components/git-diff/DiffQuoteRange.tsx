import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type {
  ExperimentalDiffLineCommentAnchor,
  ExperimentalDiffLineSide,
  ExperimentalDiffQuotedLine,
} from "@pult/plugin-sdk";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import { isImeComposing, isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { useLanguage } from "@/lib/i18n";

export interface DiffQuoteRow {
  number: number;
  top: number;
  height: number;
  line: ExperimentalDiffQuotedLine;
}

type DiffQuoteRangeProps = NonNullable<
  ExperimentalDiffLineCommentAnchor["experimental_quote"]
> & {
  rows: readonly DiffQuoteRow[];
  side: ExperimentalDiffLineSide;
};

function middle(row: DiffQuoteRow) {
  return row.top + row.height / 2;
}

export function DiffQuoteRange({
  rows,
  side,
  startLine,
  disabled,
  onChange,
}: DiffQuoteRangeProps) {
  const ru = useLanguage() === "ru";
  const reducedMotion = usePrefersReducedMotion();
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: number;
    offset: number;
    handle: HTMLButtonElement;
  } | null>(null);
  const [preview, setPreview] = useState<{
    index: number;
    bend: number;
  } | null>(null);
  const minimum = rows[0];
  const last = rows.at(-1);
  const savedIndex = startLine - (minimum?.number ?? 0);
  const index = preview?.index ?? savedIndex;
  const first = rows[index];

  const release = useCallback(() => {
    const active = drag.current;
    drag.current = null;
    if (active?.handle.hasPointerCapture?.(active.id)) {
      active.handle.releasePointerCapture(active.id);
    }
  }, []);

  const cancel = useCallback(() => {
    release();
    setPreview(null);
  }, [release]);

  const active = preview !== null;
  useLayoutEffect(() => {
    if (!active) return;
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      release();
    };
  }, [active, cancel, release]);

  if (active && (disabled || !first || !rows[savedIndex])) setPreview(null);

  if (!minimum || !last || !first || !rows[savedIndex]) return null;

  function commit(next: number) {
    cancel();
    const start = rows[next];
    const end = rows.at(-1);
    if (!start || !end || disabled || start.number === startLine) return;
    onChange({
      side,
      startLine: start.number,
      endLine: end.number,
      lines: rows.slice(next).map((row) => row.line),
    });
  }

  function pointerPreview(event: PointerEvent<HTMLButtonElement>) {
    if (!drag.current || drag.current.id !== event.pointerId || !layer.current)
      return null;
    const y =
      event.clientY -
      layer.current.getBoundingClientRect().top -
      drag.current.offset;
    let low = 0;
    let high = rows.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (y < (middle(rows[mid]!) + middle(rows[mid + 1]!)) / 2) high = mid;
      else low = mid + 1;
    }
    const row = rows[low]!;
    const offset = (y - middle(row)) / row.height;
    return {
      index: low,
      bend: reducedMotion ? 0 : Math.max(-6, Math.min(6, offset * 12)),
    };
  }

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled || isImeComposing(event)) return;
    const bounds = rows.length - 1;
    if (isNonImeKey(event, "Enter") || event.key === " ") {
      commit(index);
    } else if (isNonImeKey(event, "Escape")) {
      cancel();
    } else {
      const next = new Map([
        ["ArrowUp", index - 1],
        ["ArrowLeft", index - 1],
        ["ArrowDown", index + 1],
        ["ArrowRight", index + 1],
        ["Home", 0],
        ["End", bounds],
      ]).get(event.key);
      if (next === undefined) return;
      setPreview({ index: Math.max(0, Math.min(bounds, next)), bend: 0 });
    }
    event.preventDefault();
    event.stopPropagation();
  }

  const count = rows.length - index;
  const label =
    count === 1 ? (ru ? "Строка" : "Line") : ru ? "Строки" : "Lines";
  const numbers =
    count === 1 ? String(last.number) : `${first.number}–${last.number}`;
  const total = count === 1 ? "" : ` · ${count}`;
  const range = `${label} ${numbers}${total}`;
  const start = middle(first);
  const end = middle(last);
  const bend = preview?.bend ?? 0;

  return (
    <div
      ref={layer}
      className="@container pointer-events-none absolute inset-0 text-file-accent focus-within:z-10"
    >
      {rows.slice(index).map((row) => (
        <div
          key={row.number}
          data-quoted-line={row.number}
          className={
            preview
              ? "absolute inset-x-0 bg-file-accent/20"
              : "absolute inset-x-0 bg-file-accent/10"
          }
          style={{ top: row.top, height: row.height }}
        />
      ))}
      <svg className="absolute inset-0 size-full" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          d={`M 24 ${start} H 15 Q ${2 + bend} ${(start + end) / 2} 15 ${end} H 24`}
        />
      </svg>
      <button
        type="button"
        role="slider"
        aria-orientation="vertical"
        aria-valuemin={minimum.number}
        aria-valuemax={last.number}
        aria-valuenow={first.number}
        aria-valuetext={range}
        aria-label={ru ? "Начало цитаты" : "Quote start"}
        aria-description={
          ru
            ? "Стрелки меняют первую строку. Enter сохраняет, Escape отменяет."
            : "Use the arrow keys to change the first line. Enter saves, Escape cancels."
        }
        disabled={disabled}
        style={{ top: start }}
        className="peer pointer-events-auto absolute left-0 flex size-5 -translate-y-1/2 cursor-ns-resize touch-none items-center justify-center rounded-sm bg-file-accent text-background select-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:size-7"
        onKeyDown={keyDown}
        onBlur={cancel}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0 || drag.current || !layer.current)
            return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            handle: event.currentTarget,
            id: event.pointerId,
            offset:
              event.clientY - layer.current.getBoundingClientRect().top - start,
          };
          setPreview({ index, bend: 0 });
        }}
        onPointerMove={(event) => {
          const next = pointerPreview(event);
          if (next) setPreview(next);
        }}
        onPointerUp={(event) => {
          const next = pointerPreview(event);
          if (next) commit(next.index);
        }}
        onPointerCancel={(event) => {
          if (event.pointerId === drag.current?.id) cancel();
        }}
        onLostPointerCapture={(event) => {
          if (event.pointerId === drag.current?.id) cancel();
        }}
      >
        <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
          <path
            d="M4 6h8M4 10h8"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <div
        data-quote-label=""
        aria-hidden="true"
        style={{ top: start }}
        className={`absolute right-1 left-16 -translate-y-1/2 justify-end ${preview ? "flex" : "hidden peer-hover:flex peer-focus-visible:flex"}`}
      >
        <span className="flex min-w-0 items-center whitespace-pre rounded bg-background px-1.5 py-0.5 font-sans text-xs font-medium tabular-nums shadow-sm">
          <span className="truncate">
            <span className="hidden @3xs:inline">{label} </span>
            {numbers}
          </span>
          {total && <span className="shrink-0">{total}</span>}
        </span>
      </div>
    </div>
  );
}
