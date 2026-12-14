import { useRef } from "react";
import { cn } from "../../lib/utils";

export type PaneResizeAxis = "x" | "y";
export type PaneResizeSide = "before" | "after";

export interface PaneSizeLimits {
  min: number;
  max: number;
}

const DEFAULT_KEYBOARD_STEP_PX = 16;

export function clampPaneSize(size: number, limits: PaneSizeLimits): number {
  return Math.round(
    Math.max(limits.min, Math.min(Math.max(limits.min, limits.max), size)),
  );
}

export function paneSizeFromDrag(input: {
  startSize: number;
  startPointer: number;
  pointer: number;
  pane: PaneResizeSide;
  limits: PaneSizeLimits;
}): number {
  const delta = input.pointer - input.startPointer;
  return clampPaneSize(
    input.pane === "before" ? input.startSize + delta : input.startSize - delta,
    input.limits,
  );
}

export function paneSizeFromKey(input: {
  key: string;
  axis: PaneResizeAxis;
  size: number;
  pane: PaneResizeSide;
  limits: PaneSizeLimits;
  step?: number;
}): number | null {
  const [backward, forward] =
    input.axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
  const direction =
    input.key === forward ? 1 : input.key === backward ? -1 : null;
  if (direction === null) return null;
  const step = input.step ?? DEFAULT_KEYBOARD_STEP_PX;
  const sign = input.pane === "before" ? direction : -direction;
  return clampPaneSize(input.size + sign * step, input.limits);
}

export interface PaneResizeHandleProps {
  label: string;
  axis: PaneResizeAxis;
  pane: PaneResizeSide;
  size: number;
  limits: PaneSizeLimits;
  dragLimits?: (container: DOMRect) => PaneSizeLimits;
  step?: number;
  className?: string;
  onPreview: (size: number | null) => void;
  onCommit: (size: number | null) => void;
}

export function PaneResizeHandle({
  label,
  axis,
  pane,
  size,
  limits,
  dragLimits,
  step,
  className,
  onPreview,
  onCommit,
}: PaneResizeHandleProps) {
  const drag = useRef<{
    startPointer: number;
    startSize: number;
    limits: PaneSizeLimits;
    last: number;
  } | null>(null);
  const pointerOf = (event: { clientX: number; clientY: number }) =>
    axis === "x" ? event.clientX : event.clientY;
  function endDrag(element: HTMLElement) {
    drag.current = null;
    delete element.dataset.dragging;
    onPreview(null);
  }
  return (
    <div
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuemin={limits.min}
      aria-valuemax={Math.max(limits.min, limits.max)}
      aria-valuenow={size}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      className={cn(
        "group relative z-10 shrink-0 touch-none bg-border outline-none select-none after:absolute focus-visible:bg-ring data-[dragging=true]:bg-ring",
        axis === "x"
          ? "w-px cursor-col-resize after:inset-y-0 after:-left-1 after:w-2"
          : "h-px cursor-row-resize after:inset-x-0 after:-top-1 after:h-2",
        className,
      )}
      onDoubleClick={() => onCommit(null)}
      onKeyDown={(event) => {
        const next = paneSizeFromKey({
          key: event.key,
          axis,
          size,
          pane,
          limits,
          step,
        });
        if (next === null) return;
        event.preventDefault();
        if (next !== size) onCommit(next);
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const container = event.currentTarget.parentElement;
        drag.current = {
          startPointer: pointerOf(event),
          startSize: size,
          limits:
            dragLimits !== undefined && container !== null
              ? dragLimits(container.getBoundingClientRect())
              : limits,
          last: size,
        };
        event.currentTarget.setPointerCapture?.(event.pointerId);
        event.currentTarget.dataset.dragging = "true";
        event.preventDefault();
      }}
      onPointerMove={(event) => {
        const state = drag.current;
        if (state === null) return;
        state.last = paneSizeFromDrag({
          startSize: state.startSize,
          startPointer: state.startPointer,
          pointer: pointerOf(event),
          pane,
          limits: state.limits,
        });
        onPreview(state.last);
      }}
      onPointerUp={(event) => {
        const state = drag.current;
        if (event.currentTarget.hasPointerCapture?.(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
        if (state === null) return;
        endDrag(event.currentTarget);
        if (state.last !== state.startSize) onCommit(state.last);
      }}
      onPointerCancel={(event) => endDrag(event.currentTarget)}
    />
  );
}
