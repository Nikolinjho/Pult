import { useLayoutEffect, useRef } from "react";
import { useDndContext } from "@dnd-kit/core";
import { COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { usePrefersReducedMotion } from "@/components/ui/hooks/use-media-query";
import { Icon } from "@/components/ui/icon";
import {
  getSidebarThreadGroupLineLeft,
  getSidebarThreadRowPaddingLeft,
  SIDEBAR_ROW_BASE_CLASS,
  SIDEBAR_STANDARD_ROW_PADDING_CLASS,
} from "@/components/ui/sidebar-row-classes";
import { cn } from "@/lib/utils";
import { useTranslate } from "../language.js";
import { SIDEBAR_CONTENT_SELECTOR } from "../ui/sidebar.js";
import type { ChildPinDrag } from "./childPin.js";
import type { SectionThreadReorderTarget } from "./useSectionThreadDnd.js";

export function ChildPinConnection({
  parentId,
  detached,
}: {
  parentId: string;
  detached: boolean;
}) {
  const dnd = useDndContext();
  const reducedMotion = usePrefersReducedMotion();
  const line = useRef<SVGPathElement>(null);

  useLayoutEffect(() => {
    const path = line.current;
    if (!path || reducedMotion) return;
    const parent = dnd.droppableContainers.getNodeFor(parentId);
    const source = dnd.activeNode;
    const chip = dnd.dragOverlay.nodeRef.current?.firstElementChild;
    const viewport = source
      ?.closest(SIDEBAR_CONTENT_SELECTOR)
      ?.getBoundingClientRect();
    if (
      !parent?.isConnected ||
      !source?.isConnected ||
      !chip ||
      !viewport?.width ||
      !viewport.height
    ) {
      path.removeAttribute("d");
      return;
    }
    const row = parent.getBoundingClientRect();
    const origin = source.getBoundingClientRect();
    const tip = chip.getBoundingClientRect();
    const indent = Number.parseFloat(parent.style.paddingLeft) || 0;
    const center =
      getSidebarThreadGroupLineLeft(0) - getSidebarThreadRowPaddingLeft(0);
    const x = row.left + indent + center;
    const y = row.bottom;
    const endX = Math.max(viewport.left, tip.left) + center;
    const endY = tip.top + tip.height / 2;
    const distance = Math.abs(endY - (origin.top + origin.height / 2));
    const stretch = detached
      ? 1
      : Math.min(1, distance / Math.max(1, origin.height * 3));
    const bend = Math.max(y, endY) + 10 + 12 * stretch;
    const controlX = x + (endX - x) * stretch * 0.6;
    const svg = path.ownerSVGElement;
    if (svg) {
      svg.style.left = `${viewport.left}px`;
      svg.style.top = `${viewport.top}px`;
      svg.setAttribute("width", String(viewport.width));
      svg.setAttribute("height", String(viewport.height));
      svg.setAttribute(
        "viewBox",
        `${viewport.left} ${viewport.top} ${viewport.width} ${viewport.height}`,
      );
    }
    path.setAttribute("d", `M${x} ${y} Q${controlX} ${bend} ${endX} ${endY}`);
    path.setAttribute("stroke-width", String(3 - 2.25 * stretch));
  }, [dnd, detached, parentId, reducedMotion]);

  if (reducedMotion || !dnd.over) return null;
  return (
    <svg
      aria-hidden="true"
      data-sidebar-pin-tether={detached ? "open" : "linked"}
      className="pointer-events-none fixed overflow-hidden text-sidebar-ring"
      style={{ zIndex: 998 }}
    >
      <path
        ref={line}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray={detached ? "0.16 0.68 0.16" : undefined}
      />
    </svg>
  );
}

export function ChildPinGap({
  target,
  drag: { keyboard, gapRef },
  title,
}: {
  target: SectionThreadReorderTarget;
  drag: ChildPinDrag;
  title: string;
}) {
  const t = useTranslate();
  const { measureDroppableContainers } = useDndContext();
  useLayoutEffect(() => {
    if (keyboard) gapRef.current?.scrollIntoView?.({ block: "nearest" });
    measureDroppableContainers([]);
    return () => measureDroppableContainers([]);
  }, [gapRef, keyboard, measureDroppableContainers]);

  return (
    <div
      ref={gapRef}
      data-sidebar-pin-gap={target.threadId}
      data-placement={target.placement}
      className={cn(
        SIDEBAR_ROW_BASE_CLASS,
        SIDEBAR_STANDARD_ROW_PADDING_CLASS,
        COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS,
        "overflow-hidden border border-dashed border-sidebar-ring bg-sidebar-accent/45 pr-2 text-sidebar-accent-foreground",
        !keyboard &&
          "motion-safe:transition-[height] motion-safe:duration-150 motion-safe:starting:h-0",
      )}
      onTransitionEnd={() => measureDroppableContainers([])}
    >
      <Icon name="Pin" className="size-4 shrink-0" />
      {keyboard && (
        <span role="status" className="truncate text-xs">
          {t("Enter to detach and pin")} · {title}
        </span>
      )}
    </div>
  );
}

export function DetachAndPinHint() {
  const t = useTranslate();
  return (
    <span
      role="status"
      className="pointer-events-none absolute left-2 top-full mt-1 flex items-center gap-1 whitespace-nowrap rounded-md bg-sidebar-accent px-2 py-1 text-xs text-sidebar-accent-foreground shadow-sm ring-1 ring-sidebar-border"
    >
      <Icon name="Pin" className="size-3.5" />
      {t("Detach and pin")}
    </span>
  );
}
