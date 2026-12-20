import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { atom, useStore } from "jotai";
import { isImeComposing, isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { beginSplitDrag, type SplitDropTarget } from "@/lib/split-drag";
import { listPanes } from "@/lib/split-layout";
import {
  getSidebarGroupForPane,
  sidebarTabSideTarget,
  type SidebarSplitState,
} from "./sidebarSplitLayout";
import type { SidebarSplitTabDescriptor } from "./SidebarSplitContainer";
import {
  sidebarDropAt,
  sidebarDropZones,
  sidebarSplitFrame,
  type SidebarSplitFeedback,
} from "./SidebarSplitPreview";
import {
  PANEL_TAB_DRAG_DISTANCE_PX,
  PANEL_TAB_SPLIT_SIDES,
} from "./secondaryPanelTab";

export function useSidebarTabDrag({
  containerRef,
  state,
  tabs,
  moveTab,
  onTabNavigated,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  state: SidebarSplitState;
  tabs: readonly SidebarSplitTabDescriptor[];
  moveTab: (paneId: string, tabId: string, target: SplitDropTarget) => void;
  onTabNavigated?: (paneId: string, isNewTabButton: boolean) => void;
}) {
  const store = useStore();
  const [feedback] = useState(() => atom<SidebarSplitFeedback>(null));
  const cancelDrag = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    return () => {
      cancelDrag.current?.();
      cancelDrag.current = null;
      store.set(feedback, null);
    };
  }, [feedback, store, state.layout.root, state.groups, state.maximizedPaneId]);

  function beginTabDrag(
    sourcePaneId: string,
    tabId: string,
    event: PointerEvent<HTMLElement>,
  ) {
    const sourceEl = event.currentTarget;
    const container = containerRef.current;
    const tab = tabs.find((candidate) => candidate.id === tabId);
    if (
      event.button !== 0 ||
      !container ||
      !tab ||
      !container.contains(sourceEl)
    )
      return;
    cancelDrag.current?.();
    const chrome = sourceEl.closest<HTMLElement>(
      '[data-testid="thread-secondary-panel-top-chrome"]',
    );
    const chromeRect = chrome?.getBoundingClientRect() ?? null;
    const bounds = container.getBoundingClientRect();
    const zones = sidebarDropZones(state, bounds);
    const reducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const startX = event.clientX;
    const startY = event.clientY;
    cancelDrag.current = beginSplitDrag({
      ghostLabel: tab.label,
      sourceEl,
      cancelSidebarReorderOnEngage: true,
      shouldEngage: (x, y) => {
        const dx = x - startX;
        const dy = y - startY;
        if (Math.hypot(dx, dy) <= PANEL_TAB_DRAG_DISTANCE_PX) return false;
        return (
          Math.abs(dy) > Math.abs(dx) ||
          chromeRect === null ||
          y < chromeRect.top ||
          y > chromeRect.bottom
        );
      },
      preview: (x, y) => {
        const hit = sidebarDropAt(zones, x, y);
        const frame =
          hit &&
          sidebarSplitFrame({
            state,
            sourcePaneId,
            tabId,
            tabs,
            bounds,
            target: hit.target,
            progress: reducedMotion ? 1 : hit.progress,
          });
        store.set(feedback, { input: "pointer", frame });
        return frame?.target ?? null;
      },
      onDrop: (target) => moveTab(sourcePaneId, tabId, target),
      onEnd: () => store.set(feedback, null),
    });
  }

  function cancelKeyboard() {
    if (store.get(feedback)?.input === "keyboard") store.set(feedback, null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      isImeComposing(event) ||
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      !(event.target instanceof HTMLButtonElement) ||
      !event.target.matches("button[aria-pressed]")
    )
      return;
    const tabId = event.target.closest<HTMLElement>("[data-sidebar-tab-id]")
      ?.dataset.sidebarTabId;
    if (!tabId) return;
    const current = store.get(feedback);
    if (current?.input === "pointer") return;
    const side = PANEL_TAB_SPLIT_SIDES.get(event.key);
    if (side) {
      const source = listPanes(state.layout.root).find(({ paneId }) =>
        getSidebarGroupForPane(state, paneId)?.tabIds.includes(tabId),
      );
      if (!source) return;
      const paneId = source.paneId;
      const target = sidebarTabSideTarget(state, paneId, side);
      if (!target) return;
      const frame = sidebarSplitFrame({
        state,
        sourcePaneId: paneId,
        tabId,
        tabs,
        bounds: event.currentTarget.getBoundingClientRect(),
        target,
        progress: 1,
      });
      if (!frame) return;
      store.set(feedback, { input: "keyboard", frame, tabId, paneId });
    } else if (
      current?.tabId === tabId &&
      (isNonImeKey(event, "Escape") || isNonImeKey(event, "Enter"))
    ) {
      cancelKeyboard();
      if (isNonImeKey(event, "Enter")) {
        moveTab(current.paneId, tabId, current.frame.target);
        onTabNavigated?.(current.frame.destination, false);
      }
    } else {
      cancelKeyboard();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  return {
    beginTabDrag,
    feedback,
    keyboardProps: {
      onKeyDown,
      onBlur: cancelKeyboard,
      onPointerDownCapture: cancelKeyboard,
    },
  };
}
