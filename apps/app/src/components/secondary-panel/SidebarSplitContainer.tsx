import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useAtomValue } from "jotai";
import { useAppCommandHandler } from "@/components/commands/AppCommandProvider";
import { cn } from "@pult/shared-ui/lib/utils";
import { paneSizeFromKey } from "@pult/shared-ui/pane-resize-handle";
import { useTranslate } from "@/lib/i18n";
import type { SplitDropTarget } from "@/lib/split-drag";
import {
  clampSplitPairFraction,
  computePaneRects,
  countPanes,
  listPanes,
  MAX_PANES,
  type LayoutNode,
  type SplitLayout,
  type SplitPath,
  type SplitSide,
} from "@/lib/split-layout";
import { dimInactiveSplitsAtom } from "@/lib/split-layout/atoms";
import {
  createSplitResizeFlexPair,
  createSplitResizeSnapSession,
} from "@/lib/split-resize-snap";
import { IframeDragGuardOverlay } from "@/lib/iframe-drag-guard";
import { MACOS_APP_REGION_NO_DRAG_CLASS } from "@/lib/pult-desktop";
import { withLocalStorage } from "@/lib/browser-storage";
import {
  PaneContext,
  type PaneContextValue,
} from "@/views/thread-detail/PaneContext";
import {
  adjacentSidebarTab,
  createSidebarSplitState,
  focusSidebarPane,
  getSidebarGroupForPane,
  getSidebarTabPlacement,
  isCanonicalSidebarSplitState,
  sidebarTabSideTarget,
  moveSidebarTab,
  parseSidebarSplitState,
  pruneSidebarSplitStorage,
  reconcileSidebarSplitState,
  removeSidebarSplit,
  reorderSidebarTab,
  replaceSidebarTab,
  resizeSidebarSplit,
  restoreSidebarTabPlacement,
  selectSidebarTab,
  serializeSidebarSplitState,
  setSidebarPaneMaximized,
  sidebarPaneGroupId,
  sidebarSplitStorageKey,
  toggleSidebarPaneMaximize,
  type SidebarSplitState,
  type SidebarTabPlacement,
  type SidebarTabGroup,
} from "./sidebarSplitLayout";
import type { SecondaryPanelTabReorderRequest } from "./secondaryPanelTab";
import {
  SidebarSplitPreviewLayer,
  SidebarSplitSurface,
} from "./SidebarSplitPreview";
import { useSidebarTabDrag } from "./useSidebarTabDrag";

const PANE_EDGE_EPSILON = 1e-9;
type SidebarSplitResizeCursor = "col-resize" | "row-resize";

export interface SidebarSplitTabDescriptor {
  id: string;
  label: string;
  restoresPlacementAfterRemoval: boolean;
  isBrowser?: boolean;
}

export interface SidebarSplitPaneRenderArgs {
  group: SidebarTabGroup;
  isFocused: boolean;
  isLeftEdge: boolean;
  isMaximized: boolean;
  isTopRow: boolean;
  onBeginTabDrag: (
    tabId: string,
    event: ReactPointerEvent<HTMLElement>,
  ) => void;
  onReorderTab: (request: SecondaryPanelTabReorderRequest) => void;
  onFocusPane: () => void;
  onRemoveSplit?: () => void;
  onMoveActiveTabToSide?: (side: SplitSide) => void;
  onSelectTab: (tabId: string) => void;
  onToggleMaximize: () => void;
  paneId: string;
  showOuterControls: boolean;
}

function canMoveSidebarActiveTab(
  group: SidebarTabGroup,
  paneCount: number,
): boolean {
  return group.tabIds.length > 1 ? paneCount < MAX_PANES : paneCount > 1;
}

interface SidebarSplitContainerProps {
  activeTabId: string;
  canNavigateTabs?: boolean;
  fixedTabIds?: readonly string[];
  hasNewTabButton?: boolean;
  onTabNavigated?: (paneId: string, isNewTabButton: boolean) => void;
  isFullScreen: boolean;
  isTabListReady: boolean;
  onActivateTab: (tabId: string) => void;
  onGlobalTabReorder: (request: SecondaryPanelTabReorderRequest) => void;
  onToggleFullScreen: () => void;
  panelStateId: string;
  renderPane: (args: SidebarSplitPaneRenderArgs) => ReactNode;
  tabs: readonly SidebarSplitTabDescriptor[];
}

export function SidebarSplitContainer({
  activeTabId,
  canNavigateTabs = true,
  fixedTabIds = [],
  hasNewTabButton = false,
  onTabNavigated,
  isFullScreen,
  isTabListReady,
  onActivateTab,
  onGlobalTabReorder,
  onToggleFullScreen,
  panelStateId,
  renderPane,
  tabs,
}: SidebarSplitContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const availableTabIds = useMemo(() => tabs.map((tab) => tab.id), [tabs]);
  const storageKey = sidebarSplitStorageKey(panelStateId);
  const [initialStorageValue] = useState<string | null>(() =>
    withLocalStorage((storage) => storage.getItem(storageKey), null),
  );
  const [state, setState] = useState<SidebarSplitState>(() => {
    const restored =
      typeof window === "undefined"
        ? createSidebarSplitState(availableTabIds, activeTabId)
        : parseSidebarSplitState(
            initialStorageValue,
            availableTabIds,
            activeTabId,
          );
    return setSidebarPaneMaximized(
      restored,
      isFullScreen ? restored.layout.focusedPaneId : null,
    );
  });
  const [isRestorePending, setIsRestorePending] = useState(
    () => !isTabListReady && initialStorageValue !== null,
  );
  const stateRef = useRef(state);
  const lastPersistedValueRef = useRef({
    storageKey,
    value: initialStorageValue,
  });
  const previousActiveTabId = useRef(activeTabId);
  const previousTabs = useRef(tabs);
  const removedTabPlacements = useRef(new Map<string, SidebarTabPlacement>());
  const previousFullScreen = useRef(isFullScreen);
  const dimsInactiveSplits = useAtomValue(dimInactiveSplitsAtom);
  const [resizeCursor, setResizeCursor] =
    useState<SidebarSplitResizeCursor | null>(null);
  const [resizePreviewLayout, setResizePreviewLayout] =
    useState<SplitLayout | null>(null);
  const paneCount = countPanes(state.layout.root);
  const hasMultiplePanes = paneCount > 1;

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const restoresSavedLayout = isRestorePending && isTabListReady;
    const previousExternalActiveTabId = restoresSavedLayout
      ? activeTabId
      : previousActiveTabId.current;
    const previousAvailableTabs = restoresSavedLayout
      ? tabs
      : previousTabs.current;
    const previousAvailable = previousAvailableTabs.map((tab) => tab.id);
    const shouldFollowExternalSelection =
      previousExternalActiveTabId !== activeTabId;
    previousActiveTabId.current = activeTabId;
    previousTabs.current = tabs;
    if (restoresSavedLayout) removedTabPlacements.current.clear();
    const stored = restoresSavedLayout
      ? parseSidebarSplitState(
          initialStorageValue,
          availableTabIds,
          activeTabId,
        )
      : null;
    const current =
      stored === null
        ? stateRef.current
        : setSidebarPaneMaximized(
            stored,
            isFullScreen ? stored.layout.focusedPaneId : null,
          );
    const availableTabIdSet = new Set(availableTabIds);
    for (const tab of previousAvailableTabs) {
      if (availableTabIdSet.has(tab.id)) continue;
      if (!tab.restoresPlacementAfterRemoval) {
        removedTabPlacements.current.delete(tab.id);
        continue;
      }
      const placement = getSidebarTabPlacement(current, tab.id);
      if (placement !== null) {
        removedTabPlacements.current.set(tab.id, placement);
      }
    }
    const withActiveTabReplacement =
      shouldFollowExternalSelection &&
      !availableTabIds.includes(previousExternalActiveTabId)
        ? replaceSidebarTab(current, previousExternalActiveTabId, activeTabId)
        : current;
    let reconciled = reconcileSidebarSplitState(
      withActiveTabReplacement,
      availableTabIds,
      activeTabId,
    );
    const previousAvailableTabIdSet = new Set(previousAvailable);
    for (const tab of tabs) {
      if (previousAvailableTabIdSet.has(tab.id)) continue;
      if (!tab.restoresPlacementAfterRemoval) {
        removedTabPlacements.current.delete(tab.id);
        continue;
      }
      const placement = removedTabPlacements.current.get(tab.id);
      if (placement === undefined) continue;
      reconciled = restoreSidebarTabPlacement(reconciled, tab.id, placement);
      removedTabPlacements.current.delete(tab.id);
    }
    const activePane = shouldFollowExternalSelection
      ? listPanes(reconciled.layout.root).find((pane) =>
          getSidebarGroupForPane(reconciled, pane.paneId)?.tabIds.includes(
            activeTabId,
          ),
        )
      : undefined;
    const next =
      activePane === undefined
        ? reconciled
        : selectSidebarTab(reconciled, activePane.paneId, activeTabId);
    if (next !== stateRef.current) {
      stateRef.current = next;
      setState(next);
    }
    if (restoresSavedLayout) setIsRestorePending(false);
  }, [
    activeTabId,
    availableTabIds,
    initialStorageValue,
    isFullScreen,
    isRestorePending,
    isTabListReady,
    tabs,
  ]);

  useEffect(() => {
    withLocalStorage(
      (storage) =>
        pruneSidebarSplitStorage({
          storage,
          now: Date.now(),
        }),
      undefined,
    );
    lastPersistedValueRef.current = {
      storageKey,
      value: withLocalStorage((storage) => storage.getItem(storageKey), null),
    };
  }, [storageKey]);

  useEffect(() => {
    if (isRestorePending) return;
    const persistedValue = isCanonicalSidebarSplitState(
      state,
      availableTabIds,
      activeTabId,
    )
      ? null
      : serializeSidebarSplitState(state);
    const previous = lastPersistedValueRef.current;
    if (
      previous.storageKey === storageKey &&
      previous.value === persistedValue
    ) {
      return;
    }
    try {
      if (persistedValue === null) {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(storageKey, persistedValue);
      }
      lastPersistedValueRef.current = { storageKey, value: persistedValue };
    } catch (error) {
      console.warn(
        `[secondary-panel] could not persist split layout for ${panelStateId}; keeping it in memory only`,
        error,
      );
    }
  }, [
    activeTabId,
    availableTabIds,
    isRestorePending,
    panelStateId,
    state,
    storageKey,
  ]);

  const commitState = useCallback(
    (
      update: (current: SidebarSplitState) => SidebarSplitState,
      activateFocusedTab = false,
    ) => {
      const current = stateRef.current;
      const next = update(current);
      if (next === current) return current;
      stateRef.current = next;
      setState(next);
      if (activateFocusedTab) {
        const focusedGroup = getSidebarGroupForPane(
          next,
          next.layout.focusedPaneId,
        );
        if (focusedGroup !== null && focusedGroup.activeTabId !== activeTabId) {
          onActivateTab(focusedGroup.activeTabId);
        }
      }
      return next;
    },
    [activeTabId, onActivateTab],
  );

  useEffect(() => {
    if (previousFullScreen.current === isFullScreen) return;
    previousFullScreen.current = isFullScreen;
    commitState((current) =>
      setSidebarPaneMaximized(
        current,
        isFullScreen ? current.layout.focusedPaneId : null,
      ),
    );
  }, [commitState, isFullScreen]);

  const selectTab = useCallback(
    (paneId: string, tabId: string) => {
      commitState((current) => selectSidebarTab(current, paneId, tabId));
      onActivateTab(tabId);
    },
    [commitState, onActivateTab],
  );

  const navigateTab = (direction: -1 | 1, origin: EventTarget | null) => {
    if (!canNavigateTabs) return false;
    const target = adjacentSidebarTab(
      stateRef.current,
      direction,
      fixedTabIds,
      hasNewTabButton
        ? {
            focused:
              origin instanceof HTMLElement &&
              origin.closest("[data-panel-new-tab]") !== null,
          }
        : undefined,
    );
    if (target === null) return false;
    if (target.tabId === null) {
      commitState((current) => focusSidebarPane(current, target.paneId), true);
    } else {
      selectTab(target.paneId, target.tabId);
    }
    onTabNavigated?.(target.paneId, target.tabId === null);
    return true;
  };
  useAppCommandHandler("panel.previousTab", ({ target }) =>
    navigateTab(-1, target),
  );
  useAppCommandHandler("panel.nextTab", ({ target }) => navigateTab(1, target));

  const navigateNewTabItem = (direction: -1 | 1) => {
    if (!canNavigateTabs) return false;
    const pane = hasMultiplePanes
      ? containerRef.current?.querySelector<HTMLElement>(
          '[data-split-pane-id][data-focused="true"]:not([aria-hidden="true"])',
        )
      : containerRef.current;
    const page = pane?.querySelector<HTMLElement>("[data-panel-new-tab-page]");
    if (!page) return false;
    const items = Array.from(
      page.querySelectorAll<HTMLElement>(
        "[data-panel-new-tab-item]:not(:disabled)",
      ),
    );
    if (items.length === 0) return false;
    const index = items.findIndex((item) => item === document.activeElement);
    const nextIndex =
      index < 0
        ? direction === 1
          ? 0
          : items.length - 1
        : (index + direction + items.length) % items.length;
    const next = items[nextIndex];
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: "nearest" });
    return true;
  };
  useAppCommandHandler("panel.previousNewTabItem", () =>
    navigateNewTabItem(-1),
  );
  useAppCommandHandler("panel.nextNewTabItem", () => navigateNewTabItem(1));

  const focusPane = useCallback(
    (paneId: string) => {
      commitState((current) => focusSidebarPane(current, paneId), true);
    },
    [commitState],
  );

  const removeSplit = useCallback(
    (paneId: string) => {
      commitState((current) => removeSidebarSplit(current, paneId), true);
    },
    [commitState],
  );

  const moveTab = useCallback(
    (sourcePaneId: string, tabId: string, target: SplitDropTarget) => {
      commitState((current) => {
        const moved = moveSidebarTab(current, sourcePaneId, tabId, target);
        return isFullScreen
          ? setSidebarPaneMaximized(moved, moved.layout.focusedPaneId)
          : moved;
      }, true);
    },
    [commitState, isFullScreen],
  );

  const moveActiveTabToSide = useCallback(
    (paneId: string, side: SplitSide) => {
      const current = stateRef.current;
      const group = getSidebarGroupForPane(current, paneId);
      const target = sidebarTabSideTarget(current, paneId, side);
      if (group && target) moveTab(paneId, group.activeTabId, target);
    },
    [moveTab],
  );

  const toggleMaximizePane = useCallback(
    (paneId: string) => {
      const current = stateRef.current;
      const next = commitState((latest) =>
        toggleSidebarPaneMaximize(latest, paneId),
      );
      if (
        next !== current &&
        (next.maximizedPaneId !== null) !== isFullScreen
      ) {
        onToggleFullScreen();
      }
    },
    [commitState, isFullScreen, onToggleFullScreen],
  );

  const { beginTabDrag, feedback, keyboardProps } = useSidebarTabDrag({
    containerRef,
    state,
    tabs,
    moveTab,
    onTabNavigated,
  });
  const previewLayer = <SidebarSplitPreviewLayer feedback={feedback} />;

  const reorderTab = useCallback(
    (paneId: string, request: SecondaryPanelTabReorderRequest) => {
      commitState((current) =>
        reorderSidebarTab(
          current,
          paneId,
          request.activeTabId,
          request.overTabId,
        ),
      );
      onGlobalTabReorder(request);
    },
    [commitState, onGlobalTabReorder],
  );

  const resize = useCallback(
    (path: SplitPath, childIndex: number, fraction: number) => {
      commitState((current) =>
        resizeSidebarSplit(current, path, childIndex, fraction),
      );
    },
    [commitState],
  );
  const previewResize = useCallback(
    (path: SplitPath, childIndex: number, fraction: number | null) => {
      setResizePreviewLayout(
        fraction === null
          ? null
          : resizeSidebarSplit(stateRef.current, path, childIndex, fraction)
              .layout,
      );
    },
    [],
  );

  const firstPane = listPanes(state.layout.root)[0];
  const moveActiveTabHandler = (paneId: string) => {
    const group = getSidebarGroupForPane(state, paneId);
    const canMove = group !== null && canMoveSidebarActiveTab(group, paneCount);
    return canMove
      ? (side: SplitSide) => moveActiveTabToSide(paneId, side)
      : undefined;
  };
  if (!hasMultiplePanes && firstPane !== undefined) {
    const group = getSidebarGroupForPane(state, firstPane.paneId);
    if (group === null) return null;
    return (
      <div
        ref={containerRef}
        {...keyboardProps}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <SidebarSplitSurface
          feedback={feedback}
          paneId={firstPane.paneId}
          className="flex min-h-0 flex-1 flex-col"
        >
          <SidebarSplitSinglePane
            renderPane={renderPane}
            args={{
              group,
              isFocused: true,
              isLeftEdge: true,
              isMaximized: isFullScreen,
              isTopRow: true,
              onBeginTabDrag: (tabId, event) =>
                beginTabDrag(firstPane.paneId, tabId, event),
              onReorderTab: (request) => reorderTab(firstPane.paneId, request),
              onFocusPane: () => focusPane(firstPane.paneId),
              onRemoveSplit: undefined,
              onMoveActiveTabToSide: moveActiveTabHandler(firstPane.paneId),
              onSelectTab: (tabId) => selectTab(firstPane.paneId, tabId),
              onToggleMaximize: onToggleFullScreen,
              paneId: firstPane.paneId,
              showOuterControls: true,
            }}
          />
        </SidebarSplitSurface>
        {previewLayer}
      </div>
    );
  }
  const presentedLayout = resizePreviewLayout ?? state.layout;
  const paneRects = computePaneRects(presentedLayout.root);

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden [&:has(>[data-sidebar-split-preview])>[data-split-resize-grid-root]]:invisible"
      ref={containerRef}
      {...keyboardProps}
      data-sidebar-split-container=""
      data-sidebar-split-root-direction={
        presentedLayout.root.type === "split"
          ? presentedLayout.root.dir
          : undefined
      }
    >
      <SidebarSplitTrackTree
        node={presentedLayout.root}
        path={[]}
        maximizedPaneId={state.maximizedPaneId}
        onResize={resize}
        onResizeDragChange={setResizeCursor}
        onPreviewResize={previewResize}
      />
      {listPanes(state.layout.root).map((pane) => {
        const rect = paneRects.get(pane.paneId);
        return rect === undefined ? null : (
          <SidebarSplitLeaf
            key={pane.paneId}
            feedback={feedback}
            dimsInactiveSplits={dimsInactiveSplits}
            focusedPaneId={state.layout.focusedPaneId}
            isLeftEdge={rect.x <= PANE_EDGE_EPSILON}
            isRightEdge={rect.x + rect.w >= 1 - PANE_EDGE_EPSILON}
            isTopRow={rect.y <= PANE_EDGE_EPSILON}
            maximizedPaneId={state.maximizedPaneId}
            pane={pane}
            rect={rect}
            renderPane={renderPane}
            state={state}
            onBeginTabDrag={beginTabDrag}
            onFocusPane={focusPane}
            onRemoveSplit={removeSplit}
            onMoveActiveTabToSide={moveActiveTabToSide}
            onReorderTab={reorderTab}
            onSelectTab={selectTab}
            onToggleMaximize={toggleMaximizePane}
          />
        );
      })}
      {previewLayer}
      <IframeDragGuardOverlay
        active={resizeCursor !== null}
        cursor={resizeCursor ?? "col-resize"}
      />
    </div>
  );
}

interface SidebarSplitTrackTreeProps {
  maximizedPaneId: string | null;
  node: LayoutNode;
  onResize: (path: SplitPath, childIndex: number, fraction: number) => void;
  onResizeDragChange: (cursor: SidebarSplitResizeCursor | null) => void;
  onPreviewResize: (
    path: SplitPath,
    childIndex: number,
    fraction: number | null,
  ) => void;
  path: number[];
}

function SidebarSplitTrackTree(props: SidebarSplitTrackTreeProps) {
  if (props.node.type === "pane") {
    return <div className="flex min-h-0 min-w-0 flex-1" />;
  }
  const node = props.node;
  return (
    <div
      data-split-resize-grid-root=""
      className={cn(
        "pointer-events-none flex min-h-0 min-w-0 flex-1",
        node.dir === "row" ? "flex-row" : "flex-col",
      )}
    >
      {node.children.map((child, index) => (
        <Fragment key={sidebarSplitSubtreeKey(child)}>
          {index > 0 ? (
            <SidebarSplitDivider
              boundaryIndex={index}
              childCount={node.children.length}
              beforeSize={node.sizes[index - 1] ?? 1}
              afterSize={node.sizes[index] ?? 1}
              dir={node.dir}
              hidden={props.maximizedPaneId !== null}
              onResize={(fraction) =>
                props.onResize(props.path, index - 1, fraction)
              }
              onResizeDragChange={props.onResizeDragChange}
              onPreviewResize={(fraction) =>
                props.onPreviewResize(props.path, index - 1, fraction)
              }
            />
          ) : null}
          <div
            className="flex min-h-0 min-w-0"
            style={{ flex: `${node.sizes[index] ?? 1} 1 0px` }}
          >
            <SidebarSplitTrackTree
              {...props}
              node={child}
              path={[...props.path, index]}
            />
          </div>
        </Fragment>
      ))}
    </div>
  );
}

interface SidebarSplitLeafProps {
  feedback: ReturnType<typeof useSidebarTabDrag>["feedback"];
  dimsInactiveSplits: boolean;
  focusedPaneId: string;
  isLeftEdge: boolean;
  isRightEdge: boolean;
  isTopRow: boolean;
  maximizedPaneId: string | null;
  onBeginTabDrag: (
    paneId: string,
    tabId: string,
    event: ReactPointerEvent<HTMLElement>,
  ) => void;
  onFocusPane: (paneId: string) => void;
  onMoveActiveTabToSide: (paneId: string, side: SplitSide) => void;
  onRemoveSplit: (paneId: string) => void;
  onReorderTab: (
    paneId: string,
    request: SecondaryPanelTabReorderRequest,
  ) => void;
  onSelectTab: (paneId: string, tabId: string) => void;
  onToggleMaximize: (paneId: string) => void;
  pane: Extract<LayoutNode, { type: "pane" }>;
  rect: { h: number; w: number; x: number; y: number };
  renderPane: (args: SidebarSplitPaneRenderArgs) => ReactNode;
  state: SidebarSplitState;
}

interface SidebarSplitSinglePaneProps {
  args: SidebarSplitPaneRenderArgs;
  renderPane: (args: SidebarSplitPaneRenderArgs) => ReactNode;
}

function SidebarSplitSinglePane({
  args,
  renderPane,
}: SidebarSplitSinglePaneProps) {
  return renderPane(args);
}

function SidebarSplitLeaf(props: SidebarSplitLeafProps) {
  const { pane } = props;
  const groupId = sidebarPaneGroupId(pane);
  const group = groupId === null ? undefined : props.state.groups[groupId];
  if (group === undefined) return null;
  const isFocused = pane.paneId === props.focusedPaneId;
  const isMaximized = pane.paneId === props.maximizedPaneId;
  const isHiddenByMaximize = props.maximizedPaneId !== null && !isMaximized;
  const canMoveActiveTabToSide = canMoveSidebarActiveTab(
    group,
    countPanes(props.state.layout.root),
  );
  const showOuterControls =
    isMaximized ||
    (props.maximizedPaneId === null && props.isTopRow && props.isRightEdge);
  const context: PaneContextValue = {
    paneId: pane.paneId,
    isFocused,
    isSplitPane: true,
    secondaryPanelHost: null,
    reservesWindowPanelToggle: showOuterControls,
    onRequestClose: null,
    isMaximized,
    onToggleMaximize: () => props.onToggleMaximize(pane.paneId),
    isBoundedPane: true,
    isTopRow: isMaximized || props.isTopRow,
    ownsWindowTopLeft: false,
    navigateInPane: () => {},
  };
  return (
    <PaneContext.Provider value={context}>
      <SidebarSplitSurface
        feedback={props.feedback}
        paneId={pane.paneId}
        onPointerDownCapture={() => props.onFocusPane(pane.paneId)}
        onFocusCapture={() => props.onFocusPane(pane.paneId)}
        aria-hidden={isHiddenByMaximize || undefined}
        style={
          isMaximized
            ? undefined
            : {
                contentVisibility: isHiddenByMaximize ? "hidden" : undefined,
                height: `${props.rect.h * 100}%`,
                left: `${props.rect.x * 100}%`,
                top: `${props.rect.y * 100}%`,
                width: `${props.rect.w * 100}%`,
              }
        }
        className={cn(
          "absolute flex min-h-0 min-w-0 overflow-hidden",
          isHiddenByMaximize && "invisible pointer-events-none",
          isMaximized && "absolute inset-0 z-30",
        )}
        data-split-pane-id={pane.paneId}
        data-focused={isFocused ? "true" : "false"}
        data-maximized={isMaximized ? "true" : undefined}
      >
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-sidebar">
          {props.renderPane({
            group,
            isFocused,
            isLeftEdge: isMaximized || props.isLeftEdge,
            isMaximized,
            isTopRow: isMaximized || props.isTopRow,
            onBeginTabDrag: (tabId, event) =>
              props.onBeginTabDrag(pane.paneId, tabId, event),
            onReorderTab: (request) => props.onReorderTab(pane.paneId, request),
            onFocusPane: () => props.onFocusPane(pane.paneId),
            onRemoveSplit: () => props.onRemoveSplit(pane.paneId),
            onMoveActiveTabToSide: canMoveActiveTabToSide
              ? (side) => props.onMoveActiveTabToSide(pane.paneId, side)
              : undefined,
            onSelectTab: (tabId) => props.onSelectTab(pane.paneId, tabId),
            onToggleMaximize: () => props.onToggleMaximize(pane.paneId),
            paneId: pane.paneId,
            showOuterControls,
          })}
        </section>
        <div
          aria-hidden
          data-pane-focus-scrim=""
          className={cn(
            "pointer-events-none absolute inset-0 z-20 transition-colors",
            isFocused || !props.dimsInactiveSplits
              ? "bg-transparent"
              : "bg-background/30",
          )}
        />
      </SidebarSplitSurface>
    </PaneContext.Provider>
  );
}

const PAIR_PERCENT_LIMITS = {
  min: clampSplitPairFraction(0) * 100,
  max: clampSplitPairFraction(1) * 100,
};

function SidebarSplitDivider({
  beforeSize,
  afterSize,
  boundaryIndex,
  childCount,
  dir,
  hidden,
  onResize,
  onResizeDragChange,
  onPreviewResize,
}: {
  beforeSize: number;
  afterSize: number;
  boundaryIndex: number;
  childCount: number;
  dir: "row" | "col";
  hidden: boolean;
  onResize: (fraction: number) => void;
  onResizeDragChange: (cursor: SidebarSplitResizeCursor | null) => void;
  onPreviewResize: (fraction: number | null) => void;
}) {
  const t = useTranslate();
  const horizontal = dir === "row";
  const percent = Math.round((beforeSize / (beforeSize + afterSize)) * 100);
  const finishResizeRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      finishResizeRef.current?.();
    },
    [],
  );
  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      finishResizeRef.current?.();
      const hitTarget = event.currentTarget;
      const divider = hitTarget.parentElement;
      const previous = divider?.previousElementSibling;
      const next = divider?.nextElementSibling;
      if (
        !(divider instanceof HTMLElement) ||
        !(previous instanceof HTMLElement) ||
        !(next instanceof HTMLElement)
      ) {
        return;
      }
      const previousRect = previous.getBoundingClientRect();
      const nextRect = next.getBoundingClientRect();
      const pointerId = event.pointerId;
      const start = horizontal ? previousRect.left : previousRect.top;
      const end = horizontal ? nextRect.right : nextRect.bottom;
      const pointerDownPosition = horizontal ? event.clientX : event.clientY;
      const span = end - start;
      if (span <= 0) return;
      const pair = createSplitResizeFlexPair(previous, next);
      hitTarget.setPointerCapture(pointerId);
      divider.dataset.dragging = "true";
      const snapSession = createSplitResizeSnapSession(
        divider,
        horizontal ? "x" : "y",
        { boundaryIndex, childCount },
      );
      snapSession.resolve({ end, pointer: pointerDownPosition, start });
      let pendingFraction: number | null = null;
      let receivedPointerMove = false;
      let finished = false;
      const applyPointerPosition = (pointerEvent: PointerEvent) => {
        const pointer = horizontal
          ? pointerEvent.clientX
          : pointerEvent.clientY;
        const { fraction } = snapSession.resolve({
          end,
          pointer,
          start,
        });
        pendingFraction = fraction;
        pair.apply(fraction);
        onPreviewResize(fraction);
      };
      const move = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        receivedPointerMove = true;
        applyPointerPosition(moveEvent);
      };
      const finish = (commit: boolean) => {
        if (finished) return;
        finished = true;
        finishResizeRef.current = null;
        delete divider.dataset.dragging;
        hitTarget.removeEventListener("pointermove", move);
        hitTarget.removeEventListener("pointerup", onUp);
        hitTarget.removeEventListener("pointercancel", cancel);
        hitTarget.removeEventListener("lostpointercapture", lostCapture);
        if (hitTarget.hasPointerCapture?.(pointerId)) {
          hitTarget.releasePointerCapture(pointerId);
        }
        snapSession.clear();
        onResizeDragChange(null);
        onPreviewResize(null);
        if (commit && pendingFraction !== null) {
          onResize(pendingFraction);
          return;
        }
        pair.restore();
      };
      const onUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        const pointerUpPosition = horizontal
          ? upEvent.clientX
          : upEvent.clientY;
        if (!receivedPointerMove && pointerUpPosition === pointerDownPosition) {
          finish(false);
          return;
        }
        applyPointerPosition(upEvent);
        finish(true);
      };
      const cancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pointerId) return;
        finish(false);
      };
      const lostCapture = (lostEvent: PointerEvent) => {
        if (lostEvent.pointerId !== pointerId) return;
        finish(false);
      };
      hitTarget.addEventListener("pointermove", move);
      hitTarget.addEventListener("pointerup", onUp);
      hitTarget.addEventListener("pointercancel", cancel);
      hitTarget.addEventListener("lostpointercapture", lostCapture);
      finishResizeRef.current = () => finish(false);
      onResizeDragChange(horizontal ? "col-resize" : "row-resize");
    },
    [
      boundaryIndex,
      childCount,
      horizontal,
      onPreviewResize,
      onResize,
      onResizeDragChange,
    ],
  );
  return (
    <div
      role="separator"
      data-split-resize-grid-boundary={boundaryIndex}
      data-split-resize-grid-count={childCount}
      aria-hidden={hidden || undefined}
      aria-label={
        horizontal
          ? t("Resize right panel panes")
          : t("Resize stacked right panel panes")
      }
      aria-orientation={horizontal ? "vertical" : "horizontal"}
      aria-valuemin={PAIR_PERCENT_LIMITS.min}
      aria-valuemax={PAIR_PERCENT_LIMITS.max}
      aria-valuenow={percent}
      aria-valuetext={`${percent}%`}
      tabIndex={hidden ? -1 : 0}
      onKeyDown={(event) => {
        if (
          hidden ||
          finishResizeRef.current !== null ||
          event.defaultPrevented
        )
          return;
        const next = paneSizeFromKey({
          key: event.key,
          axis: horizontal ? "x" : "y",
          size: percent,
          pane: "before",
          limits: PAIR_PERCENT_LIMITS,
          step: 10,
        });
        if (next === null) return;
        event.preventDefault();
        if (next !== percent) onResize(next / 100);
      }}
      className={cn(
        "group relative z-[25] shrink-0 bg-border-seam transition-colors hover:bg-ring/40 focus-visible:outline-2 focus-visible:outline-ring data-[dragging]:bg-ring/40",
        MACOS_APP_REGION_NO_DRAG_CLASS,
        "pointer-events-auto",
        hidden && "invisible pointer-events-none",
        horizontal ? "w-px cursor-col-resize" : "h-px cursor-row-resize",
      )}
    >
      <div
        aria-hidden
        onPointerDown={handlePointerDown}
        className={cn(
          "absolute z-10 touch-none bg-transparent",
          horizontal
            ? "-left-1.5 top-0 h-full w-3 cursor-col-resize"
            : "left-0 -top-1.5 h-3 w-full cursor-row-resize",
        )}
      />
    </div>
  );
}

function sidebarSplitSubtreeKey(node: LayoutNode): string {
  return listPanes(node)
    .map((pane) => `${pane.paneId}:${sidebarPaneGroupId(pane) ?? "unknown"}`)
    .join("|");
}
