import type { ComponentPropsWithoutRef, CSSProperties } from "react";
import { useAtomValue, type Atom } from "jotai";
import { cn } from "@pult/shared-ui/lib/utils";
import { useBrowserDimmingOverlay } from "@/hooks/useBrowserDimmingModal";
import { useTranslate } from "@/lib/i18n";
import {
  pickZone,
  splitZoneProgress,
  type Rect,
  type SplitDropTarget,
} from "@/lib/split-drag";
import {
  computePaneRects,
  removePane,
  type PaneRect,
} from "@/lib/split-layout";
import {
  getSidebarGroupForPane,
  moveSidebarTab,
  type SidebarSplitState,
} from "./sidebarSplitLayout";
import type { SidebarSplitTabDescriptor } from "./SidebarSplitContainer";

interface PreviewCell {
  rect: PaneRect;
  label: string;
  liveStyle: CSSProperties | null;
}

export interface SidebarSplitFrame {
  cells: Map<string, PreviewCell>;
  destination: string;
  target: SplitDropTarget;
  bounds: Rect;
}

export type SidebarSplitFeedback =
  | { input: "pointer"; frame: SidebarSplitFrame | null }
  | {
      input: "keyboard";
      frame: SidebarSplitFrame;
      tabId: string;
      paneId: string;
    }
  | null;

export function sidebarDropZones(state: SidebarSplitState, bounds: Rect) {
  const zones = new Map<string, Rect>();
  if (bounds.width <= 0 || bounds.height <= 0) return zones;
  if (state.maximizedPaneId !== null) {
    zones.set(state.maximizedPaneId, bounds);
    return zones;
  }
  for (const [paneId, rect] of computePaneRects(state.layout.root)) {
    zones.set(paneId, {
      left: bounds.left + rect.x * bounds.width,
      top: bounds.top + rect.y * bounds.height,
      width: rect.w * bounds.width,
      height: rect.h * bounds.height,
    });
  }
  return zones;
}

export function sidebarDropAt(zones: Map<string, Rect>, x: number, y: number) {
  for (const [paneId, rect] of zones) {
    if (
      x < rect.left ||
      x > rect.left + rect.width ||
      y < rect.top ||
      y > rect.top + rect.height
    )
      continue;
    const zone = pickZone(rect, x, y);
    return {
      target: { paneId, zone },
      progress: splitZoneProgress(rect, zone, x, y),
    };
  }
  return null;
}

function insertionOrigin(
  rect: PaneRect,
  zone: SplitDropTarget["zone"],
): PaneRect {
  switch (zone) {
    case "left":
      return { ...rect, w: 0 };
    case "right":
      return { ...rect, x: rect.x + rect.w, w: 0 };
    case "top":
      return { ...rect, h: 0 };
    case "bottom":
      return { ...rect, y: rect.y + rect.h, h: 0 };
    case "center":
      return rect;
  }
}

function interpolate(from: PaneRect, to: PaneRect, progress: number): PaneRect {
  if (progress === 1) return to;
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
    w: from.w + (to.w - from.w) * progress,
    h: from.h + (to.h - from.h) * progress,
  };
}

function clipSurface(from: PaneRect, to: PaneRect): CSSProperties {
  const right = Math.max(0, 1 - to.w / from.w) * 100;
  const bottom = Math.max(0, 1 - to.h / from.h) * 100;
  return {
    translate: `${((to.x - from.x) / from.w) * 100}% ${((to.y - from.y) / from.h) * 100}%`,
    clipPath: `inset(0 ${right}% ${bottom}% 0)`,
  };
}

export function sidebarSplitFrame({
  state,
  sourcePaneId,
  tabId,
  target,
  progress,
  bounds,
  tabs,
}: {
  state: SidebarSplitState;
  sourcePaneId: string;
  tabId: string;
  target: SplitDropTarget;
  progress: number;
  bounds: Rect;
  tabs: readonly SidebarSplitTabDescriptor[];
}): SidebarSplitFrame | null {
  const next = moveSidebarTab(state, sourcePaneId, tabId, target);
  if (next === state) return null;
  const live = computePaneRects(state.layout.root);
  const destination = next.layout.focusedPaneId;
  const before =
    destination === sourcePaneId && target.zone !== "center"
      ? computePaneRects(removePane(state.layout, sourcePaneId).root)
      : live;
  const targetRect = before.get(target.paneId);
  if (!targetRect) return null;
  const cells = new Map<string, PreviewCell>();
  for (const [id, end] of computePaneRects(next.layout.root)) {
    const start = live.get(id);
    const rect = interpolate(
      before.get(id) ?? insertionOrigin(targetRect, target.zone),
      end,
      progress,
    );
    const activeTabId = getSidebarGroupForPane(next, id)?.activeTabId;
    const tab = tabs.find((candidate) => candidate.id === activeTabId);
    if (!tab) return null;
    const liveStyle =
      start &&
      !tab.isBrowser &&
      state.maximizedPaneId === null &&
      getSidebarGroupForPane(state, id)?.activeTabId === activeTabId
        ? clipSurface(start, rect)
        : null;
    cells.set(id, { rect, label: tab.label, liveStyle });
  }
  return { cells, destination, bounds, target };
}

export function SidebarSplitSurface({
  feedback,
  paneId,
  style,
  className,
  ...props
}: ComponentPropsWithoutRef<"div"> & {
  feedback: Atom<SidebarSplitFeedback>;
  paneId: string;
}) {
  const frame = useAtomValue(feedback)?.frame;
  const display =
    frame && (frame.cells.get(paneId)?.liveStyle ?? { opacity: 0 });
  return (
    <div
      {...props}
      className={cn(
        className,
        frame &&
          "motion-safe:transition-[translate,clip-path] motion-safe:duration-75 motion-safe:ease-out",
      )}
      style={display ? { ...style, ...display } : style}
    />
  );
}

export function SidebarSplitPreviewLayer({
  feedback,
}: {
  feedback: Atom<SidebarSplitFeedback>;
}) {
  const current = useAtomValue(feedback);
  useBrowserDimmingOverlay(current !== null);
  if (!current) return null;
  return (
    <>
      {current.input === "pointer" && (
        <div aria-hidden className="fixed inset-0 z-50 cursor-grabbing" />
      )}
      {current.frame && (
        <SidebarSplitPreview
          frame={current.frame}
          keyboard={current.input === "keyboard"}
        />
      )}
    </>
  );
}

export function SidebarSplitPreview({
  frame,
  keyboard,
}: {
  frame: SidebarSplitFrame;
  keyboard: boolean;
}) {
  const t = useTranslate();
  const { cells, target, destination, bounds } = frame;
  const vertical = target.zone === "top" || target.zone === "bottom";
  const action = {
    left: t("Split left"),
    right: t("Split right"),
    top: t("Split above"),
    bottom: t("Split below"),
    center: t("Group tab here"),
  }[target.zone];
  return (
    <div
      data-sidebar-split-preview={target.zone}
      className="pointer-events-none absolute inset-0 z-40 overflow-hidden"
      aria-hidden={!keyboard}
    >
      {Array.from(cells, ([id, { rect, label, liveStyle }]) => {
        const selected = id === destination;
        const size = Math.round(
          vertical ? bounds.height * rect.h : bounds.width * rect.w,
        );
        return (
          <div
            key={id}
            data-sidebar-preview-pane={id}
            data-destination={selected || undefined}
            className={cn(
              "absolute flex flex-col items-center justify-center gap-1 overflow-hidden border border-border-seam",
              "motion-safe:transition-[left,top,width,height] motion-safe:duration-75 motion-safe:ease-out",
              !liveStyle && "bg-sidebar",
              selected && "z-10 border-2 border-primary/60",
            )}
            style={{
              left: `${rect.x * 100}%`,
              top: `${rect.y * 100}%`,
              width: `${rect.w * 100}%`,
              height: `${rect.h * 100}%`,
            }}
          >
            {selected && <div className="absolute inset-0 bg-primary/10" />}
            {(selected || !liveStyle) && (
              <div
                role={selected && keyboard ? "status" : undefined}
                className="relative flex max-w-full flex-col items-center gap-1 rounded-md bg-popover px-2 py-1 text-xs text-popover-foreground"
              >
                <span className="max-w-full truncate font-medium">{label}</span>
                {selected && <span className="text-center">{action}</span>}
                {selected && keyboard && (
                  <span className="text-center text-muted-foreground">
                    {t("Enter to apply · Esc to cancel")}
                  </span>
                )}
              </div>
            )}
            <span className="absolute bottom-2 max-w-full truncate rounded-md bg-popover px-2 py-1 text-xs font-medium text-popover-foreground tabular-nums">
              {size} px
            </span>
          </div>
        );
      })}
    </div>
  );
}
