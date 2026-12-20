import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { TreeNode } from "@/components/ui/file-tree";
import {
  TREE_INDENT_STEP_PX,
  TreeChevron,
  type TreeDisclosure,
} from "@/components/ui/tree-view";
import { COARSE_POINTER_ROW_ACTION_SIZE_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { isImeComposing, isNonImeKey } from "@/lib/ime-keyboard";
import { planFolderDepth, type DepthPlan } from "./folder-depth.js";

type Drag = {
  id: number;
  x: number;
  y: number;
  step: number;
  handle: HTMLElement;
};

export type DepthPreview = {
  plan: DepthPlan;
  depth: number;
  peak: number;
  step: number;
};

function moveTo(preview: DepthPreview, value: number): DepthPreview {
  const depth = Math.max(0, Math.min(preview.plan.max, value));
  if (depth === preview.depth) return preview;
  return { ...preview, depth, peak: Math.max(preview.peak, depth) };
}

function release(drag: Drag | null) {
  if (drag?.handle.hasPointerCapture?.(drag.id))
    drag.handle.releasePointerCapture(drag.id);
}

export function useFolderDepth(
  node: TreeNode,
  expanded: ReadonlySet<string>,
  enabled: boolean,
  ru: boolean,
  onCommit: (plan: DepthPlan, depth: number) => void,
) {
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<DepthPreview | null>(null);
  const cancel = useCallback(() => {
    const current = drag.current;
    drag.current = null;
    release(current);
    setPreview(null);
  }, []);

  useLayoutEffect(() => {
    if (enabled) return cancel;
  }, [cancel, enabled, node]);

  const active = preview !== null;
  useEffect(() => {
    if (!active) return;
    window.addEventListener("blur", cancel);
    return () => window.removeEventListener("blur", cancel);
  }, [active, cancel]);

  function begin(step: number) {
    const plan = planFolderDepth(node, expanded);
    return { plan, step, depth: plan.base, peak: plan.base };
  }

  function finish(selection: DepthPreview) {
    cancel();
    onCommit(selection.plan, Math.round(selection.depth));
  }

  function pointerSelection(
    event: PointerEvent<HTMLSpanElement>,
    current: Drag,
  ) {
    const distance = event.clientX - current.x;
    if (!preview) {
      const vertical = Math.abs(event.clientY - current.y);
      if (Math.max(Math.abs(distance), vertical) < 5) return null;
      suppressClick.current = true;
      if (vertical > Math.abs(distance)) {
        cancel();
        return null;
      }
    }
    const selection = preview ?? begin(current.step);
    return moveTo(selection, selection.plan.base + distance / current.step);
  }

  const hint = ru
    ? "Потяни стрелку по горизонтали или нажми Shift со стрелкой влево или вправо. Enter сохраняет глубину, Esc отменяет выбор."
    : "Drag the arrow or press Shift with Left or Right. Enter applies the depth, Esc cancels.";
  const depth = preview && Math.round(preview.depth);
  const limit = preview?.plan.limited && depth === preview.plan.max;
  const status = preview
    ? limit
      ? ru
        ? "Открой папку вручную"
        : "Open folder manually"
      : (ru ? "Глубина · " : "Depth · ") + depth
    : null;

  function disclosure(progress: number): TreeDisclosure | undefined {
    if (!enabled) return undefined;
    const offset = preview ? preview.depth * preview.step : 0;
    return {
      progress,
      description: hint,
      onBlur(event) {
        if (event.currentTarget === event.target) cancel();
      },
      onKeyDown(event) {
        if (isImeComposing(event)) return;
        const direction =
          event.key === "ArrowRight" || (preview && event.key === "ArrowDown")
            ? 1
            : event.key === "ArrowLeft" || (preview && event.key === "ArrowUp")
              ? -1
              : 0;
        if (
          direction &&
          (preview || event.shiftKey) &&
          !event.altKey &&
          !event.metaKey &&
          !event.ctrlKey
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (drag.current) return;
          const selection = preview ?? begin(TREE_INDENT_STEP_PX);
          setPreview(moveTo(selection, selection.depth + direction));
        } else if (preview && (event.key === "Home" || event.key === "End")) {
          event.preventDefault();
          event.stopPropagation();
          if (!drag.current)
            setPreview(
              moveTo(preview, event.key === "Home" ? 0 : preview.plan.max),
            );
        } else if (isNonImeKey(event, "Escape") && (preview || drag.current)) {
          event.preventDefault();
          event.stopPropagation();
          suppressClick.current = true;
          cancel();
        } else if (
          preview &&
          (isNonImeKey(event, "Enter") || event.key === " ")
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!drag.current) finish(preview);
        }
      },
      handle: (
        <span
          aria-hidden="true"
          data-depth-handle=""
          title={hint}
          className="relative flex h-4 max-w-2/5 shrink-0 cursor-ew-resize touch-pan-y items-center select-none text-subtle-foreground transition-[width] duration-100 ease-out hover:text-file-accent motion-reduce:transition-none"
          style={{ width: `calc(1rem + ${offset}px)` }}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary || drag.current) return;
            event.preventDefault();
            suppressClick.current = false;
            setPreview(null);
            const handle = event.currentTarget;
            handle
              .closest<HTMLElement>('[role="treeitem"]')
              ?.focus({ preventScroll: true });
            try {
              handle.setPointerCapture?.(event.pointerId);
            } catch {
              suppressClick.current = true;
              return;
            }
            drag.current = {
              id: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              step: event.pointerType === "touch" ? 35 : TREE_INDENT_STEP_PX,
              handle,
            };
          }}
          onPointerMove={(event) => {
            const current = drag.current;
            if (current?.id !== event.pointerId) return;
            const selection = pointerSelection(event, current);
            if (selection) setPreview(selection);
          }}
          onPointerUp={(event) => {
            const current = drag.current;
            if (current?.id !== event.pointerId) return;
            const selection = pointerSelection(event, current);
            if (selection) finish(selection);
            else cancel();
          }}
          onPointerCancel={(event) => {
            if (drag.current?.id === event.pointerId) cancel();
          }}
          onLostPointerCapture={(event) => {
            if (drag.current?.id === event.pointerId) cancel();
          }}
          onClick={(event) => {
            if (!suppressClick.current) return;
            suppressClick.current = false;
            event.stopPropagation();
          }}
        >
          {preview && (
            <span
              data-depth-line=""
              className="pointer-events-none mx-2 h-0.5 min-w-0 bg-file-accent"
              style={{ width: offset }}
            />
          )}
          <span
            className={
              COARSE_POINTER_ROW_ACTION_SIZE_CLASS +
              " absolute right-2 flex translate-x-1/2 items-center justify-center"
            }
          >
            <TreeChevron expanded={progress >= 0.5} />
          </span>
        </span>
      ),
    };
  }

  return { preview, disclosure, status };
}
