import type { MouseEvent, TouchEvent } from "react";
import { Icon } from "@/components/ui/icon";
import { LIST_HOVER_TRANSITION } from "@/components/ui/motion";
import { SIDEBAR_CONTROL_STATE_CLASS } from "@/components/ui/sidebar-row-classes";
import type { SidebarSortableDragBindings } from "@/components/ui/sortable-motion";
import { cn } from "@/lib/utils";
import { useTranslate } from "../language.js";

function canStartDrag(event: MouseEvent | TouchEvent) {
  return (
    event.target instanceof Element &&
    event.currentTarget.contains(event.target) &&
    !event.target.closest(
      'button, [role="button"], input, a:not([data-sidebar-thread-id])',
    )
  );
}

export function sidebarDragListeners(bindings?: SidebarSortableDragBindings) {
  if (!bindings || bindings.disabled) return;
  const { listeners } = bindings;
  return {
    "data-sidebar-drag-source": "",
    onMouseDown(event: MouseEvent) {
      if (canStartDrag(event)) listeners?.onMouseDown?.(event);
    },
    onTouchStart(event: TouchEvent) {
      if (canStartDrag(event)) listeners?.onTouchStart?.(event);
    },
  };
}

export function SidebarDragHandle({
  bindings,
  label,
}: {
  bindings?: SidebarSortableDragBindings;
  label: string;
}) {
  const t = useTranslate();
  if (!bindings || bindings.disabled) return null;
  const { setActivatorNodeRef, listeners, attributes } = bindings;
  const name = t("Move {label}").replace("{label}", () => label);
  return (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...listeners}
      aria-label={name}
      aria-pressed={attributes["aria-pressed"]}
      aria-description={t(
        "Space to start, arrow keys to move, Enter to drop, Escape to cancel",
      )}
      className={cn(
        SIDEBAR_CONTROL_STATE_CLASS,
        LIST_HOVER_TRANSITION,
        "pointer-events-none absolute z-10 ml-auto inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded-md opacity-0 active:cursor-grabbing focus-visible:pointer-events-auto focus-visible:relative focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring",
      )}
      onPointerDown={(event) => {
        event.stopPropagation();
        listeners?.onPointerDown?.(event);
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <Icon name="DragDropVertical" className="size-4" aria-hidden="true" />
    </button>
  );
}
