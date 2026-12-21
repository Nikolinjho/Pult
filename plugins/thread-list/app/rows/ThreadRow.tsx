import { useTranslate, useThreadListLanguage } from "../language.js";
import {
  memo,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEventHandler,
  type PointerEventHandler,
  type ReactNode,
} from "react";
import {
  SidebarDragHandle,
  sidebarDragListeners,
} from "../dnd/SidebarDragHandle.js";
import { useAtomValue } from "jotai";
import { Icon } from "@/components/ui/icon";
import { useIsCompactViewport } from "@/components/ui/hooks/use-compact-viewport";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS,
  COARSE_POINTER_ROW_ACTION_SIZE_CLASS,
  COARSE_POINTER_ROW_HEIGHT_CLASS,
} from "@/components/ui/coarse-pointer-sizing";
import { cn } from "@/lib/utils";
import { LIST_HOVER_TRANSITION } from "@/components/ui/motion";
import {
  experimental_resolveThreadStatus,
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_ThreadActionsMenu as ThreadActionsMenu,
  experimental_ThreadStatusGlyph as ThreadStatusGlyph,
  experimental_THREAD_ACTION_GROUPS,
  experimental_useThreadActions,
  experimental_useSidebarThreadSplit,
  experimental_ProviderIcon as ProviderIcon,
  ThreadTitle,
  useSidebarThreadDraft,
  useSidebarThreadRowStatus,
  useSidebarThreadShortcut,
  useSdk,
  type PluginThreadActionsContextMenuProps,
  type PluginThreadActionsInlineItem,
  type PluginThreadActionsTriggerProps,
  type PluginProvidersState,
  type PluginThreadStatus,
} from "@pult/plugin-sdk/app";
import type { SidebarThread } from "../model/sidebar-thread.js";
import { useThreadsHaveDraft } from "../list/sidebarDraftPresence.js";
import { NO_HIDDEN_THREADS } from "../list/groupRollups.js";
import { useSidebarProjectName } from "../model/use-sidebar-data.js";
import {
  sidebarShowProviderIconsAtom,
  threadRowActionsAtom,
} from "../preferences/atoms.js";
import {
  THREAD_ROW_DETAILS_SELECTOR,
  ThreadRowDetails,
  hasThreadRowDetails,
  useThreadRowDetailsLayout,
} from "./ThreadRowDetails.js";
import { ShortcutPill } from "@/components/ui/shortcut-pill";
import { SnoozeWakeTime } from "./snoozeWakeTime.js";
import { SidebarStickyTier } from "../ui/sidebar.js";
import {
  SIDEBAR_HOVER_ACTIONS_CLASS,
  SIDEBAR_HOVER_ACTIONS_FADE_CLASS,
  SIDEBAR_HOVER_ACTIONS_INSET_CLASS,
  SIDEBAR_HOVER_ACTIONS_ROW_CLASS,
} from "@/components/ui/sidebar-hover-actions";
import type { ConsumeDragClickSuppression } from "@/components/ui/use-drag-click-suppression";
import { SidebarChildToggleChevron } from "./SidebarChildToggleChevron.js";
import { useSidebarRename } from "./SidebarInlineRename.js";
import { SidebarRowControls } from "./SidebarRowControls.js";
import {
  SIDEBAR_CONTROL_BUTTON_CLASS,
  SIDEBAR_ROW_BASE_CLASS,
  SIDEBAR_ROW_GLYPH_SLOT_CLASS,
  SIDEBAR_ROW_ACCENT_STATE_CLASS,
  SIDEBAR_ROW_INTERACTIVE_STATE_CLASS,
  SIDEBAR_ROW_OPEN_IN_SPLIT_STATE_CLASS,
  SIDEBAR_ROW_SELECTED_STATE_CLASS,
  SIDEBAR_STATUS_GLYPH_BOX_CLASS,
  SIDEBAR_SUCCESS_STATUS_DOT_CLASS,
  getSidebarThreadGroupLineLeft,
  getSidebarThreadRowPaddingLeft,
} from "@/components/ui/sidebar-row-classes";
import type {
  SidebarNestTargetState,
  SidebarReorderPlacement,
  ThreadRowNestDrop,
} from "./sidebarThreadRowDroppable.js";
import type { SidebarSortableDragBindings } from "@/components/ui/sortable-motion";
import { SidebarThreadDragChip } from "../dnd/sidebarThreadDragChip.js";
import { SplitPaneMiniMap } from "@/components/ui/split-pane-mini-map";
import { ThreadRowQuickActions } from "./ThreadRowQuickActions.js";
import {
  ThreadRowAttentionPreview,
  useThreadAttentionPreview,
} from "./ThreadRowAttentionPreview.js";
import { toThreadActionTarget } from "./threadActionTarget.js";
import { useSidebarArchiveDrag } from "../dnd/sidebarArchiveDrag.js";
import {
  useIsSelectionHidingActiveRow,
  useIsThreadSelected,
  useIsThreadSelecting,
  useMultiSelectionContaining,
  useShowsSelectionCheckboxes,
  useThreadSelectionStore,
} from "../selection/threadSelection.js";
import { extendSelectionFromRow } from "../selection/selectionKeyboard.js";
import { Checkbox } from "@/components/ui/checkbox";
import { useThreadSelectionMenu } from "../selection/useThreadSelectionMenu.js";
import { useOpenThreadInSplit } from "./threadRowNavigation.js";
import { Button } from "@/components/ui/button";
import { COARSE_POINTER_ICON_SIZE_CLASS } from "@/components/ui/coarse-pointer-sizing";
import {
  useCustomizeThreadRowActions,
  useThreadRowActionsCustomizing,
} from "../list/customizeRowActionsContext.js";
import {
  ThreadRowActionsEditor,
  focusFirstRowActionSlot,
} from "../list/ThreadRowActionsCustomize.js";

const SIDEBAR_TITLE_DOUBLE_CLICK_MS = 400;

export const SidebarProvidersContext = createContext<
  PluginProvidersState["providers"]
>([]);

let lastSidebarTitleClick: { at: number; threadId: string } | null = null;

function consumeSidebarTitleDoubleClick(threadId: string): boolean {
  const now = Date.now();
  const previous = lastSidebarTitleClick;
  lastSidebarTitleClick = { at: now, threadId };
  return (
    previous !== null &&
    previous.threadId === threadId &&
    now - previous.at < SIDEBAR_TITLE_DOUBLE_CLICK_MS
  );
}

export function resetSidebarTitleDoubleClickForTest(): void {
  lastSidebarTitleClick = null;
}

interface ThreadRowBaseOptions {
  depth: number;
  isCompact: boolean;
  consumeClickSuppression?: ConsumeDragClickSuppression;
  dragBindings?: SidebarSortableDragBindings;
  nestDrop?: ThreadRowNestDrop;
}

export type ThreadRowOptions =
  | (ThreadRowBaseOptions & {
      kind: "default";
    })
  | (ThreadRowBaseOptions & {
      kind: "parent";
      isCollapsed: boolean;
      childCount: number;
      hiddenThreads: readonly SidebarThread[];
      stickyLevel?: number;
      onToggleCollapsed: (threadId: string) => void;
    });

interface ThreadRowProps {
  thread: SidebarThread;
  crossProjectId: string | null;
  isActive: boolean;
  onProjectSelect?: () => void;
  options: ThreadRowOptions;
  queueContext?: string;
}

type ThreadRowClickCaptureHandler = MouseEventHandler<HTMLDivElement>;

interface ThreadRowContainerArgs {
  children: ReactNode;
  className: string;
  containerRef?: ThreadRowNestDrop["setNodeRef"];
  dragBindings?: SidebarSortableDragBindings;
  nestTargetState: SidebarNestTargetState | null;
  reorderPlacement: SidebarReorderPlacement | null;
  selected: boolean;
  onClick?: MouseEventHandler<HTMLDivElement>;
  onClickCapture?: ThreadRowClickCaptureHandler;
  onSplitDragPointerDown?: PointerEventHandler<HTMLElement>;
  stickyLevel?: number;
  style: CSSProperties;
}

const NEST_TARGET_STATE_CLASS: Record<SidebarNestTargetState, string> = {
  valid:
    "bg-sidebar-accent text-sidebar-accent-foreground ring-1 ring-inset ring-sidebar-ring",
  blocked: "ring-1 ring-inset ring-destructive/60",
  unchanged: "ring-1 ring-inset ring-sidebar-border",
};

export const REORDER_PLACEMENT_CLASS: Record<SidebarReorderPlacement, string> =
  {
    before:
      "before:pointer-events-none before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded-full before:bg-sidebar-ring before:content-['']",
    after:
      "after:pointer-events-none after:absolute after:inset-x-1 after:-bottom-px after:h-0.5 after:rounded-full after:bg-sidebar-ring after:content-['']",
  };

function getHoverActionsInsetStyle(actionCount: number): CSSProperties {
  return {
    "--pult-sidebar-hover-actions-inset": `calc(var(--spacing) * ${7.5 * actionCount})`,
  } as CSSProperties;
}

function getThreadRowStyle(depth: number): CSSProperties {
  return {
    paddingLeft: getSidebarThreadRowPaddingLeft(depth),
  };
}

function renderThreadRowContainer({
  children,
  className,
  containerRef,
  dragBindings,
  nestTargetState,
  onClick,
  onClickCapture,
  onSplitDragPointerDown,
  reorderPlacement,
  selected,
  stickyLevel,
  style,
}: ThreadRowContainerArgs) {
  const containerProps = {
    "data-sidebar-rename-row": "",
    className,
    style,
    "data-sidebar-nest-target": nestTargetState ?? undefined,
    "data-sidebar-reorder-placement": reorderPlacement ?? undefined,
    "data-sidebar-thread-selected": selected ? "" : undefined,
    ...sidebarDragListeners(dragBindings),
    onClick,
    onClickCapture,
    onPointerDown: onSplitDragPointerDown,
  };
  if (stickyLevel !== undefined) {
    return (
      <SidebarStickyTier
        ref={containerRef}
        tier="parent"
        level={stickyLevel}
        {...containerProps}
      >
        {children}
      </SidebarStickyTier>
    );
  }

  return (
    <div ref={containerRef} {...containerProps}>
      {children}
    </div>
  );
}

function ThreadTrailingIndicator({
  status,
  hideIdleDraftLabel,
}: {
  status: PluginThreadStatus;
  hideIdleDraftLabel: boolean;
}) {
  if (status.indicator === "none" && status.rowStatus === null) {
    return null;
  }

  return (
    <span
      data-sidebar-thread-trailing-indicator=""
      className={cn(
        SIDEBAR_ROW_GLYPH_SLOT_CLASS,
        SIDEBAR_STATUS_GLYPH_BOX_CLASS,
      )}
    >
      <ThreadStatusGlyph
        indicator={status.indicator}
        rowStatus={status.rowStatus}
        hideIdleDraftLabel={hideIdleDraftLabel}
      />
    </span>
  );
}

const ARCHIVED_ROW_ACTION_KEYS = ["pult--core/archive"];
const CUSTOMIZE_ROW_ACTIONS_KEY = "thread-list/customizeRowActions";

function renderThreadActionsTrigger(props: PluginThreadActionsTriggerProps) {
  return <ThreadActionsTrigger {...props} />;
}

function ThreadActionsTrigger(props: PluginThreadActionsTriggerProps) {
  const t = useTranslate();
  return (
    <Button
      {...props}
      type="button"
      variant="ghost"
      size="icon"
      className={cn(
        props.className,
        "rounded-md p-0",
        "data-[state=open]:bg-state-active data-[state=open]:text-foreground",
        SIDEBAR_CONTROL_BUTTON_CLASS,
      )}
      aria-label={t("Thread actions")}
      data-thread-actions-trigger=""
      onClick={(event) => {
        props.onClick?.(event);
        event.stopPropagation();
      }}
    >
      <Icon name="MoreHorizontal" className={COARSE_POINTER_ICON_SIZE_CLASS} />
    </Button>
  );
}

function ThreadRowComponent({
  thread,
  crossProjectId,
  isActive,
  onProjectSelect,
  options,
  queueContext,
}: ThreadRowProps) {
  const t = useTranslate();
  const language = useThreadListLanguage();
  const [isDropdownActionsOpen, setIsDropdownActionsOpen] = useState(false);
  const [isContextActionsOpen, setIsContextActionsOpen] = useState(false);
  const sdk = useSdk();
  const openThreadInSplit = useOpenThreadInSplit();
  const selectionStore = useThreadSelectionStore();
  const isSelected = useIsThreadSelected(thread.id);
  const selectionHidesActive = useIsSelectionHidingActiveRow(isActive);
  const multiSelection = useMultiSelectionContaining(thread.id);
  const showSelectionCheckbox = useShowsSelectionCheckboxes();
  const isSelecting = useIsThreadSelecting();
  const selectionMenu = useThreadSelectionMenu(multiSelection);
  const showProviderIcons = useAtomValue(sidebarShowProviderIconsAtom);
  const detailsLayout = useThreadRowDetailsLayout();
  const showDetails = hasThreadRowDetails(detailsLayout);
  const detailsBelow = showDetails && detailsLayout.placement === "below";
  const detailsInline = showDetails && detailsLayout.placement === "inline";
  const providers = useContext(SidebarProvidersContext);
  const provider = showProviderIcons
    ? providers.find((candidate) => candidate.id === thread.providerId)
    : undefined;
  const shortcut = useSidebarThreadShortcut(thread.id);
  const pluginThreadRowStatus = useSidebarThreadRowStatus(thread.id);
  const { hasUnsubmittedDraft: hasComposerDraft } = useSidebarThreadDraft(
    thread.id,
  );
  const showActive = isSelected || (isActive && !selectionHidesActive);
  const isArchived = thread.archivedAt !== null;
  const labelTitle = thread.displayTitle;
  const crossProjectName = useSidebarProjectName(crossProjectId);
  const crossProjectLabel =
    crossProjectId === null
      ? null
      : crossProjectName
        ? t("In project {project}").replace("{project}", () => crossProjectName)
        : t("In another project");
  const handleRename = useCallback(
    async (nextTitle: string) => {
      await sdk.threads.update({ threadId: thread.id, title: nextTitle });
    },
    [sdk, thread.id],
  );
  const rename = useSidebarRename({
    kind: "thread",
    id: thread.id,
    name: labelTitle,
    label: t("Thread name"),
    onSave: handleRename,
  });
  const { editor, isEditing, startEditing, startEditingFromDoubleClick } =
    rename;
  const finishCustomizingActions = useThreadRowActionsCustomizing(thread.id);
  const isCustomizingActions = finishCustomizingActions !== null;
  const startTitleEditing = useCallback(
    (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      event.preventDefault();
      event.stopPropagation();
      startEditingFromDoubleClick();
    },
    [startEditingFromDoubleClick],
  );
  const split = experimental_useSidebarThreadSplit(
    thread.id,
    multiSelection === null ? undefined : { dragThreadIds: multiSelection },
  );
  const miniMap = split.layout?.panes ?? null;
  const isOpenInSplit = miniMap !== null;
  const onSplitDragPointerDown = split.splitProps.onPointerDown;
  const splitAvailable = split.isAvailable;
  const openInSplit = useCallback(() => {
    openThreadInSplit(thread.id);
  }, [openThreadInSplit, thread.id]);
  const rowActionKeys = useAtomValue(threadRowActionsAtom);
  const actionTarget = toThreadActionTarget(thread);
  const quickActions = experimental_useThreadActions(actionTarget, {
    keys: isArchived ? ARCHIVED_ROW_ACTION_KEYS : rowActionKeys,
    requestRename: () => {
      startEditing();
    },
  });
  const archiveDrag = useSidebarArchiveDrag();
  const restoreAction = isArchived ? quickActions[0]?.action.run : undefined;
  useLayoutEffect(() => {
    if (archiveDrag === null || restoreAction === undefined) return;
    archiveDrag.restoreActions.set(thread.id, restoreAction);
    return () => {
      if (archiveDrag.restoreActions.get(thread.id) === restoreAction) {
        archiveDrag.restoreActions.delete(thread.id);
      }
    };
  }, [archiveDrag, restoreAction, thread.id]);
  const customizeRowActions = useCustomizeThreadRowActions();
  const isCompactViewport = useIsCompactViewport();
  const pendingMenuCustomize = useRef<(() => void) | null>(null);
  const inlineMenuActions: PluginThreadActionsInlineItem[] =
    customizeRowActions === null
      ? []
      : [
          {
            key: CUSTOMIZE_ROW_ACTIONS_KEY,
            group: experimental_THREAD_ACTION_GROUPS.settings,
            action: {
              label: t("Customize actions"),
              icon: "FilterHorizontal",
              run: () => {
                const begin = () => customizeRowActions(thread.id);
                if (isCompactViewport) begin();
                else pendingMenuCustomize.current = begin;
              },
            },
          },
        ];
  const requestRenameFromMenu = () => {
    rename.startEditingFromMenu();
  };
  const parentOptions = options.kind === "parent" ? options : null;
  const isParentRow = parentOptions !== null;
  const isParentCollapsed = parentOptions?.isCollapsed ?? false;
  const childCount = parentOptions?.childCount ?? 0;
  const hasChildren = childCount > 0;
  const reserveActionSpace = isParentRow && hasChildren;
  const hasHiddenChildren = isParentRow && isParentCollapsed && hasChildren;
  const hiddenThreads =
    hasHiddenChildren && parentOptions
      ? parentOptions.hiddenThreads
      : NO_HIDDEN_THREADS;
  const hiddenChildrenHaveDraft = useThreadsHaveDraft(hiddenThreads);
  const attentionPreview = useThreadAttentionPreview(thread, hiddenThreads);
  const showAttentionPreview =
    attentionPreview !== null && !isEditing && !isCustomizingActions;
  const showQueueContext =
    queueContext !== undefined && !isEditing && !isCustomizingActions;
  const showPreview = showAttentionPreview || showQueueContext;
  const trailingStatus = experimental_resolveThreadStatus({
    thread,
    hiddenThreads,
    hasUnsubmittedDraft: hasComposerDraft || hiddenChildrenHaveDraft,
    rowStatus: pluginThreadRowStatus,
  });
  const showUnreadDot = !isArchived && thread.isUnread;
  const unreadHiddenCount = isArchived
    ? 0
    : hiddenThreads.filter((child) => child.isUnread).length;
  const onlyUnreadStatus =
    trailingStatus.indicator === "unread-success" &&
    trailingStatus.rowStatus === null;
  const statusLabel =
    trailingStatus.indicator === "waiting-for-host"
      ? t("Waiting for host")
      : trailingStatus.label;
  const splitIndicatorLabel = statusLabel
    ? `${labelTitle} — ${t("open in split")}; ${statusLabel}`
    : `${labelTitle} — ${t("open in split")}`;
  const linkLabel = hasComposerDraft
    ? t("Open {name} (unsubmitted draft)").replace("{name}", () => labelTitle)
    : t("Open {name}").replace("{name}", () => labelTitle);
  const rowDragBindings =
    isEditing || isCustomizingActions ? undefined : options.dragBindings;
  const nestTargetState = options.nestDrop?.state ?? null;
  const reorderPlacement = options.nestDrop?.reorderPlacement ?? null;
  const isActionsOpen = isDropdownActionsOpen || isContextActionsOpen;
  const rowClassName = cn(
    SIDEBAR_HOVER_ACTIONS_ROW_CLASS,
    "group/thread-row cursor-pointer",
    SIDEBAR_ROW_BASE_CLASS,
    LIST_HOVER_TRANSITION,
    parentOptions?.stickyLevel === undefined && "relative",
    options.isCompact
      ? COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS
      : COARSE_POINTER_ROW_HEIGHT_CLASS,
    detailsBelow &&
      "has-[[data-thread-row-details]_[data-has-items]]:h-auto has-[[data-thread-row-details]_[data-has-items]]:min-h-[var(--pult-sidebar-row-height)] max-md:pointer-coarse:has-[[data-thread-row-details]_[data-has-items]]:min-h-[var(--pult-sidebar-row-height-coarse)]",
    showPreview &&
      "h-auto min-h-[var(--pult-sidebar-row-height)] max-md:pointer-coarse:h-auto max-md:pointer-coarse:min-h-[var(--pult-sidebar-row-height-coarse)]",
    showActive
      ? SIDEBAR_ROW_SELECTED_STATE_CLASS
      : SIDEBAR_ROW_INTERACTIVE_STATE_CLASS,
    !showActive && isOpenInSplit && SIDEBAR_ROW_OPEN_IN_SPLIT_STATE_CLASS,
    !showActive && SIDEBAR_ROW_ACCENT_STATE_CLASS,
    rowDragBindings &&
      !rowDragBindings.disabled &&
      "group/sidebar-drag select-none",
    !isActionsOpen && "data-[sidebar-touch-armed=true]:!bg-transparent",
    nestTargetState && NEST_TARGET_STATE_CLASS[nestTargetState],
    reorderPlacement && REORDER_PLACEMENT_CLASS[reorderPlacement],
    isCustomizingActions && "bg-sidebar-accent",
  );
  const rowStyle = getThreadRowStyle(options.depth);
  const parentGuideLeft =
    options.depth > 0 ? getSidebarThreadGroupLineLeft(options.depth - 1) : null;
  const handleRowClickCapture = useCallback<ThreadRowClickCaptureHandler>(
    (event) => {
      if (!options.consumeClickSuppression?.()) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    },
    [options],
  );

  const rowLinkRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (isCustomizingActions) {
      focusFirstRowActionSlot(
        rowLinkRef.current?.closest("[data-sidebar-rename-row]"),
      );
    }
  }, [isCustomizingActions]);
  const handleRowClick = useCallback<MouseEventHandler<HTMLDivElement>>(
    (event) => {
      if (event.target !== event.currentTarget) {
        if (!(event.target instanceof Element)) return;
        if (
          !event.target.closest(
            `[data-sidebar-thread-trailing], [data-thread-row-metadata], ${THREAD_ROW_DETAILS_SELECTOR}`,
          )
        )
          return;
        if (event.target.closest("a, button")) return;
      }
      if (selectionStore.handleClick(thread.id, event, event.currentTarget)) {
        return;
      }
      rowLinkRef.current?.click();
    },
    [selectionStore, thread.id],
  );
  const handleActionsMenuCloseAutoFocus = (event: Event) => {
    const begin = pendingMenuCustomize.current;
    if (begin) {
      pendingMenuCustomize.current = null;
      event.preventDefault();
      begin();
      return;
    }
    rename.onCloseAutoFocus(event);
  };

  const rowContent = (
    <>
      {parentOptions?.stickyLevel !== undefined && parentGuideLeft !== null ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-0.5 top-0 z-[1] w-px bg-border-hairline opacity-70"
          style={{ left: parentGuideLeft }}
        />
      ) : null}
      <span
        className={cn(
          "relative flex min-w-0 flex-1 items-center gap-1.5 self-stretch",
          detailsBelow &&
            "has-[[data-thread-row-details]_[data-has-items]]:flex-wrap has-[[data-thread-row-details]_[data-has-items]]:content-center has-[[data-thread-row-details]_[data-has-items]]:gap-y-0 has-[[data-thread-row-details]_[data-has-items]]:py-1.25 has-[[data-thread-row-details]_[data-has-items]]:[&_.pult-thread-title]:leading-4",
          showPreview &&
            "flex-wrap content-center gap-y-0.5 py-1.25 [&_.pult-thread-title]:leading-4",
          !isActionsOpen &&
            "group-data-[sidebar-touch-armed=true]/thread-row:hidden",
          !shortcut &&
            !isEditing &&
            !isCustomizingActions &&
            (reserveActionSpace
              ? "pr-(--pult-sidebar-hover-actions-inset) [@media(hover:none)]:pr-0"
              : SIDEBAR_HOVER_ACTIONS_INSET_CLASS),
        )}
        style={getHoverActionsInsetStyle(quickActions.length)}
      >
        <a
          ref={rowLinkRef}
          href={thread.href}
          draggable={false}
          data-sidebar-thread-shortcut-target=""
          data-sidebar-thread-id={thread.id}
          data-sidebar-rename-anchor=""
          onClick={(event) => {
            if (isEditing) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            if (
              selectionStore.handleClick(thread.id, event, event.currentTarget)
            ) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            if (splitAvailable && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              openInSplit();
              return;
            }
            if (
              consumeSidebarTitleDoubleClick(thread.id) &&
              startEditingFromDoubleClick()
            ) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            onProjectSelect?.();
          }}
          onDoubleClick={isEditing ? undefined : startTitleEditing}
          onKeyDown={(event) => {
            if (isEditing) return;
            extendSelectionFromRow(event, selectionStore, thread.id);
          }}
          aria-label={
            isSelecting
              ? `${isSelected ? t("Deselect") : t("Select")} ${labelTitle}`
              : linkLabel
          }
          aria-description={isArchived ? t("Archived thread") : queueContext}
          aria-keyshortcuts={shortcut?.ariaKeyshortcuts}
          className="absolute inset-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring"
        />
        <span
          className={
            detailsBelow || showPreview
              ? "flex min-w-0 basis-full items-center gap-1.5 self-stretch"
              : "contents"
          }
        >
          <span
            className={cn(
              "pointer-events-none relative flex min-w-0 items-center self-stretch",
              ((crossProjectLabel === null &&
                (!parentOptions || !hasChildren)) ||
                isEditing) &&
                "flex-1",
            )}
          >
            {showUnreadDot ? (
              <span
                className="pointer-events-none absolute right-full mr-0.5 flex h-full items-center"
                data-sidebar-unread=""
              >
                {onlyUnreadStatus ? (
                  <ThreadStatusGlyph indicator="unread-success" />
                ) : (
                  <span
                    className={SIDEBAR_SUCCESS_STATUS_DOT_CLASS}
                    role="img"
                    aria-label={t("Unread thread")}
                  />
                )}
              </span>
            ) : null}
            {showSelectionCheckbox && !isEditing ? (
              <span
                data-sidebar-selection-checkbox=""
                aria-hidden="true"
                className="pointer-events-none mr-2 flex size-4 shrink-0 items-center justify-center"
              >
                <Checkbox checked={isSelected} tabIndex={-1} />
              </span>
            ) : null}
            {provider ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    data-sidebar-thread-provider={provider.id}
                    role="img"
                    aria-label={provider.displayName}
                    className="pointer-events-auto relative z-[31] flex size-4 shrink-0 items-center justify-center mr-2 text-muted-foreground"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      rowLinkRef.current?.click();
                    }}
                  >
                    <ProviderIcon
                      providerKind="agent"
                      provider={provider}
                      className="size-3.5"
                    />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  {provider.displayName}
                </TooltipContent>
              </Tooltip>
            ) : null}
            {isEditing ? (
              <span className="pointer-events-auto relative z-10 min-w-0 flex-1 overflow-visible">
                {editor}
              </span>
            ) : (
              <span
                className={cn(
                  "pult-thread-title",
                  isArchived && "text-muted-foreground opacity-51",
                  thread.isUnread &&
                    !isArchived &&
                    "font-medium text-foreground",
                  crossProjectLabel !== null && "min-w-0 truncate",
                )}
                title={labelTitle}
                onDoubleClick={startTitleEditing}
              >
                <ThreadTitle threadId={thread.id} />
              </span>
            )}
          </span>
          {crossProjectLabel !== null ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  data-sidebar-thread-cross-project=""
                  role="img"
                  aria-label={crossProjectLabel}
                  className="relative z-[31] flex size-5 shrink-0 items-center justify-center text-muted-foreground"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    rowLinkRef.current?.click();
                  }}
                >
                  <Icon name="FolderExport" className="size-3.5" aria-hidden />
                </span>
              </TooltipTrigger>
              <TooltipContent side="top">{crossProjectLabel}</TooltipContent>
            </Tooltip>
          ) : null}
          {detailsInline && !isEditing && !isCustomizingActions ? (
            <ThreadRowDetails
              thread={thread}
              layout={detailsLayout}
              className="max-w-1/2 shrink-0 justify-end"
            />
          ) : null}
          {unreadHiddenCount > 0 && !isEditing ? (
            <span
              data-sidebar-unread-children=""
              role="img"
              aria-label={
                language === "ru"
                  ? `Непрочитанных дочерних тредов — ${unreadHiddenCount}`
                  : `${unreadHiddenCount} unread ${unreadHiddenCount === 1 ? "subthread" : "subthreads"}`
              }
              className="pointer-events-none shrink-0 text-2xs tabular-nums text-muted-foreground"
            >
              {unreadHiddenCount}
            </span>
          ) : null}
          {parentOptions && hasChildren ? (
            <SidebarChildToggleChevron
              disabled={isEditing}
              className={isEditing ? "hidden" : undefined}
              isCollapsed={isParentCollapsed}
              expandLabel={t("Expand {name} threads").replace(
                "{name}",
                () => labelTitle,
              )}
              collapseLabel={t("Collapse {name} threads").replace(
                "{name}",
                () => labelTitle,
              )}
              onToggle={() => parentOptions.onToggleCollapsed(thread.id)}
              revealOnHover={!isParentCollapsed}
            />
          ) : null}
          <SidebarDragHandle bindings={rowDragBindings} label={labelTitle} />
        </span>
        {!detailsBelow || isEditing || isCustomizingActions ? null : (
          <span
            className={cn(
              "mt-px hidden min-w-0 basis-full has-[[data-has-items]]:flex",
              provider !== undefined && "pl-6",
            )}
          >
            <ThreadRowDetails
              thread={thread}
              layout={detailsLayout}
              className="flex-1"
            />
          </span>
        )}
        {showQueueContext ? (
          <span
            className={cn(
              "pointer-events-none min-w-0 basis-full truncate text-xs leading-4 text-muted-foreground",
              provider !== undefined && "pl-6",
            )}
          >
            {queueContext}
          </span>
        ) : null}
        {showAttentionPreview ? (
          <ThreadRowAttentionPreview
            preview={attentionPreview}
            indent={provider !== undefined}
          />
        ) : null}
      </span>
      {rowDragBindings && !rowDragBindings.disabled && !isActionsOpen ? (
        <SidebarThreadDragChip
          title={labelTitle}
          visualOnly
          className="hidden group-data-[sidebar-touch-armed=true]/thread-row:flex"
        />
      ) : null}
      <span
        data-sidebar-thread-trailing=""
        className={cn(
          "flex shrink-0 items-center gap-0.5",
          !isActionsOpen &&
            "group-data-[sidebar-touch-armed=true]/thread-row:hidden",
          (isEditing || isCustomizingActions) && "hidden",
        )}
      >
        {isArchived ? (
          <span className="relative flex items-center [@media(hover:none)]:hidden">
            <div
              data-sidebar-hover-actions-open={
                isActionsOpen ? "true" : undefined
              }
              className={cn(
                SIDEBAR_HOVER_ACTIONS_CLASS,
                "absolute right-full z-10 [@media(hover:none)]:hidden",
              )}
            >
              <ThreadActionsMenu
                thread={actionTarget}
                trigger={renderThreadActionsTrigger}
                inline={inlineMenuActions}
                requestRename={requestRenameFromMenu}
                side="right"
                align="start"
                sideOffset={8}
                onOpenChange={setIsDropdownActionsOpen}
                onCloseAutoFocus={handleActionsMenuCloseAutoFocus}
              />
            </div>
            <span
              className="relative z-10 pointer-events-auto"
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <ThreadRowQuickActions
                entries={quickActions}
                className={SIDEBAR_CONTROL_BUTTON_CLASS}
              />
            </span>
          </span>
        ) : shortcut ? (
          <ShortcutPill shortcut={shortcut} />
        ) : (
          <span
            className={cn(
              "flex shrink-0 items-center justify-end [@media(hover:none)]:pointer-events-none",
              COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS,
            )}
          >
            {thread.snoozedUntil !== null ? (
              <span
                data-sidebar-thread-snoozed-until=""
                title={`${t("Snoozed until")} ${new Date(thread.snoozedUntil).toLocaleString(language === "ru" ? "ru-RU" : undefined)}`}
                className={cn(
                  SIDEBAR_HOVER_ACTIONS_FADE_CLASS,
                  "pointer-events-none mr-1 shrink-0 text-2xs text-muted-foreground tabular-nums",
                )}
              >
                <SnoozeWakeTime at={thread.snoozedUntil} />
              </span>
            ) : null}
            <span
              className={cn(
                "relative shrink-0",
                COARSE_POINTER_ROW_ACTION_SIZE_CLASS,
              )}
            >
              <span
                data-sidebar-hover-actions-open={
                  isActionsOpen ? "true" : undefined
                }
                className={cn(
                  SIDEBAR_HOVER_ACTIONS_FADE_CLASS,
                  "absolute inset-0 flex items-center justify-center",
                )}
              >
                {miniMap ? (
                  <span
                    data-sidebar-thread-trailing-indicator=""
                    className={cn(
                      SIDEBAR_ROW_GLYPH_SLOT_CLASS,
                      SIDEBAR_STATUS_GLYPH_BOX_CLASS,
                    )}
                  >
                    <SplitPaneMiniMap
                      slots={miniMap}
                      label={splitIndicatorLabel}
                      isWorking={trailingStatus.isWorking}
                    />
                  </span>
                ) : onlyUnreadStatus ? null : (
                  <ThreadTrailingIndicator
                    status={trailingStatus}
                    hideIdleDraftLabel={
                      !hasHiddenChildren && trailingStatus.indicator === "draft"
                    }
                  />
                )}
              </span>
              <div
                data-sidebar-hover-actions-open={
                  isActionsOpen ? "true" : undefined
                }
                className={cn(
                  SIDEBAR_HOVER_ACTIONS_CLASS,
                  "absolute inset-y-0 right-0 z-10 flex items-center justify-end [@media(hover:none)]:hidden",
                  isEditing && "invisible pointer-events-none",
                )}
              >
                <SidebarRowControls
                  primaryAction={
                    <ThreadRowQuickActions
                      entries={quickActions}
                      className={SIDEBAR_CONTROL_BUTTON_CLASS}
                      onMenuOpenChange={setIsDropdownActionsOpen}
                    />
                  }
                >
                  <ThreadActionsMenu
                    thread={actionTarget}
                    trigger={renderThreadActionsTrigger}
                    inline={inlineMenuActions}
                    requestRename={requestRenameFromMenu}
                    side="right"
                    align="start"
                    sideOffset={8}
                    onOpenChange={setIsDropdownActionsOpen}
                    onCloseAutoFocus={handleActionsMenuCloseAutoFocus}
                  />
                </SidebarRowControls>
              </div>
            </span>
          </span>
        )}
      </span>
      {finishCustomizingActions ? (
        <ThreadRowActionsEditor onDone={finishCustomizingActions} />
      ) : null}
    </>
  );

  const containerRef = options.nestDrop?.setNodeRef;
  const row = renderThreadRowContainer({
    children: rowContent,
    className: rowClassName,
    containerRef,
    dragBindings: rowDragBindings,
    nestTargetState,
    reorderPlacement,
    selected: isSelected,
    onClick: isEditing ? undefined : handleRowClick,
    onClickCapture:
      !isEditing && options.consumeClickSuppression
        ? handleRowClickCapture
        : undefined,
    onSplitDragPointerDown: isEditing ? undefined : onSplitDragPointerDown,
    stickyLevel: parentOptions?.stickyLevel,
    style: rowStyle,
  });

  const bulkMenuProps: Pick<
    PluginThreadActionsContextMenuProps,
    "experimental_bulkThreads" | "onEscapeKeyDown"
  > =
    selectionMenu === null
      ? {}
      : {
          experimental_bulkThreads: selectionMenu.selection,
          onEscapeKeyDown: selectionMenu.onEscapeKeyDown,
        };

  return (
    <ThreadActionsContextMenu
      thread={actionTarget}
      inline={selectionMenu?.inline ?? inlineMenuActions}
      requestRename={requestRenameFromMenu}
      onOpenChange={setIsContextActionsOpen}
      onCloseAutoFocus={
        selectionMenu?.onCloseAutoFocus ?? handleActionsMenuCloseAutoFocus
      }
      disabled={isEditing}
      dragging={rowDragBindings?.isDragging ?? false}
      {...bulkMenuProps}
    >
      {row}
    </ThreadActionsContextMenu>
  );
}

export const ThreadRow = memo(ThreadRowComponent);
