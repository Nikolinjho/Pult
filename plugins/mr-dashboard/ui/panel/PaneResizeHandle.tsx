import { useRef } from "react";
import { cn } from "@/lib/utils";
import { clampPaneWidth, DETAIL_PANE_WIDTH } from "./usePanelPreferences";

const KEYBOARD_STEP_PX = 16;
const LIST_MIN_WIDTH_PX = 280;

export function paneWidthFromDrag(input: {
  startWidth: number;
  startX: number;
  pointerX: number;
  containerWidth: number;
}): number {
  const raw = input.startWidth + (input.startX - input.pointerX);
  const roomForList = Math.max(
    DETAIL_PANE_WIDTH.min,
    input.containerWidth - LIST_MIN_WIDTH_PX,
  );
  return clampPaneWidth(Math.min(raw, roomForList));
}

export function PaneResizeHandle({
  width,
  className,
  onPreview,
  onCommit,
}: {
  width: number;
  className?: string;
  onPreview: (width: number | null) => void;
  onCommit: (width: number | null) => void;
}) {
  const drag = useRef<{
    startX: number;
    startWidth: number;
    containerWidth: number;
    last: number;
  } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize merge request details"
      aria-valuemin={DETAIL_PANE_WIDTH.min}
      aria-valuemax={DETAIL_PANE_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      className={cn(
        "group relative w-px shrink-0 cursor-col-resize touch-none bg-border outline-none select-none after:absolute after:inset-y-0 after:-left-1 after:w-2 focus-visible:bg-ring data-[dragging=true]:bg-ring",
        className,
      )}
      onDoubleClick={() => onCommit(null)}
      onKeyDown={(event) => {
        const delta =
          event.key === "ArrowLeft"
            ? KEYBOARD_STEP_PX
            : event.key === "ArrowRight"
              ? -KEYBOARD_STEP_PX
              : null;
        if (delta === null) return;
        event.preventDefault();
        onCommit(clampPaneWidth(width + delta));
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const container = event.currentTarget.parentElement;
        drag.current = {
          startX: event.clientX,
          startWidth: width,
          containerWidth:
            container?.getBoundingClientRect().width ??
            Number.POSITIVE_INFINITY,
          last: width,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.dataset.dragging = "true";
        event.preventDefault();
      }}
      onPointerMove={(event) => {
        const state = drag.current;
        if (state === null) return;
        state.last = paneWidthFromDrag({
          startWidth: state.startWidth,
          startX: state.startX,
          pointerX: event.clientX,
          containerWidth: state.containerWidth,
        });
        onPreview(state.last);
      }}
      onPointerUp={(event) => {
        const state = drag.current;
        drag.current = null;
        delete event.currentTarget.dataset.dragging;
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
        if (state === null) return;
        onPreview(null);
        if (state.last !== state.startWidth) onCommit(state.last);
      }}
      onPointerCancel={(event) => {
        drag.current = null;
        delete event.currentTarget.dataset.dragging;
        onPreview(null);
      }}
    />
  );
}
