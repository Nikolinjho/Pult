import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type {
  ThreadConversationOutlineItem,
  ThreadConversationOutlineResponse,
  TimelineConversationRow,
  TimelineRow,
} from "@pult/server-contract";
import { useScrollOverflowState } from "@/components/thread/timeline/useScrollOverflowState";
import { useBottomAnchoredScroll } from "@/components/ui/bottom-anchored-scroll-body.js";
import { revealTimelineRow } from "@/components/thread/timeline/reveal-timeline-row.js";
import { useThreadConversationOutline } from "@/hooks/queries/thread-panel-queries";
import { useSenderThreadMetadataById } from "@/hooks/useSenderThreadMetadataById";
import { PromptMentionIcon } from "@/components/promptbox/mentions/PromptMentionIcon";
import { PROMPT_MENTION_PILL_CLASS } from "@pult/client-core";
import { Button } from "@pult/shared-ui/button";
import {
  COARSE_POINTER_ICON_SIZE_SHRINK_CLASS,
  COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS,
} from "@pult/shared-ui/coarse-pointer-sizing";
import { Icon } from "@pult/shared-ui/icon";
import { LIST_HOVER_TRANSITION } from "@pult/shared-ui/motion";
import {
  MobileTrigger,
  ResponsiveDrawerShell,
} from "@pult/shared-ui/responsive-overlay";
import { appToast } from "@/components/ui/app-toast";
import { useTranslate, type Translate } from "@/lib/i18n";
import { useMeasuredValue } from "@pult/shared-ui/hooks/use-measured-value";
import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";
import { cn } from "@pult/shared-ui/lib/utils";
import { parseAgentMessageEnvelope } from "@pult/thread-view";
import { useThreadTitleDisplayText } from "@/components/thread/ThreadTitleMentions";

export interface TocItem {
  id: string;
  label: string;
  attachmentSummary?: ThreadConversationOutlineItem["attachmentSummary"];
  role: "user" | "assistant";
}

type TocTab = "user" | "agent";

interface ActiveItemIds {
  agent: string | null;
  user: string | null;
}

interface ThreadTableOfContentsProps {
  contextBoundarySeq: number | null;
  threadId: string;
  triggerHost?: HTMLElement | null;
  timelineRows: readonly TimelineRow[];
  hasOlderTimelineRows: boolean;
  loadOlderTimelineRows: () => void | Promise<void>;
  onNavigateToRow?: (rowId: string) => void;
}

const TOC_MIN_VISIBLE_WIDTH_PX = 56 * 16;
const TOC_BOTTOM_ACTIVE_THRESHOLD_PX = 4;
const TOC_MIN_USER_MESSAGES = 3;
const TOC_MAX_RAIL_TICKS = 20;
const TOC_ACTIVE_UPDATE_IDLE_MS = 120;
const TOC_JUMP_MAX_PAGE_LOADS = 1000;
const TOC_JUMP_RENDER_FRAMES = 6;
function toPreviewLabel(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function formatAttachmentCountLabel(
  summary: TocItem["attachmentSummary"],
  t: Translate,
): string {
  if (!summary) return t("Message");
  const totalCount = summary.imageCount + summary.fileCount;
  if (totalCount === 0) return t("Message");
  if (totalCount === 1) {
    return summary.imageCount === 1
      ? t("Image attachment")
      : t("File attachment");
  }
  return t("{count} attachments").replace("{count}", String(totalCount));
}

const timelineTocItemsByRow = new WeakMap<TimelineConversationRow, TocItem>();

function getTimelineTocItem(row: TimelineConversationRow): TocItem {
  const cachedItem = timelineTocItemsByRow.get(row);
  if (cachedItem !== undefined) return cachedItem;
  const item: TocItem = {
    id: row.id,
    label: toPreviewLabel(row.text),
    attachmentSummary: row.attachments
      ? {
          imageCount: row.attachments.webImages + row.attachments.localImages,
          fileCount: row.attachments.localFiles,
        }
      : null,
    role: row.role,
  };
  timelineTocItemsByRow.set(row, item);
  return item;
}

function outlineItemToTocItem(item: ThreadConversationOutlineItem): TocItem {
  return {
    id: item.id,
    label: item.preview,
    attachmentSummary: item.attachmentSummary,
    role: item.role,
  };
}

function partitionTocItems(items: Iterable<TocItem>): {
  agentItems: TocItem[];
  userItems: TocItem[];
} {
  const userItems: TocItem[] = [];
  const agentItems: TocItem[] = [];
  for (const item of items) {
    if (item.role === "user") {
      userItems.push(item);
    } else {
      agentItems.push(item);
    }
  }
  return { agentItems, userItems };
}

function mergeLiveTocItems(
  outlineItems: readonly TocItem[],
  timelineItems: readonly TocItem[],
): TocItem[] {
  const timelineItemsById = new Map(
    timelineItems.map((item) => [item.id, item]),
  );
  const outlineItemIds = new Set(outlineItems.map((item) => item.id));
  return [
    ...outlineItems.map((item) => timelineItemsById.get(item.id) ?? item),
    ...timelineItems.filter((item) => !outlineItemIds.has(item.id)),
  ];
}

export function selectTocRailItems({
  activeId,
  items,
}: {
  activeId: string | null;
  items: readonly TocItem[];
}): readonly TocItem[] {
  if (items.length <= TOC_MAX_RAIL_TICKS) return items;

  const maxIndex = items.length - 1;
  const activeIndex =
    activeId === null ? -1 : items.findIndex((item) => item.id === activeId);
  const sampledIndices = new Set<number>();
  for (let slot = 0; slot < TOC_MAX_RAIL_TICKS; slot += 1) {
    sampledIndices.add(
      Math.round((slot * maxIndex) / (TOC_MAX_RAIL_TICKS - 1)),
    );
  }

  if (activeIndex >= 0) {
    sampledIndices.add(activeIndex);
    if (sampledIndices.size > TOC_MAX_RAIL_TICKS) {
      let removableIndex: number | null = null;
      let removableDistance = Number.POSITIVE_INFINITY;
      for (const index of sampledIndices) {
        if (index === activeIndex || index === 0 || index === maxIndex) {
          continue;
        }
        const distance = Math.abs(index - activeIndex);
        if (distance < removableDistance) {
          removableIndex = index;
          removableDistance = distance;
        }
      }
      if (removableIndex !== null) sampledIndices.delete(removableIndex);
    }
  }

  return Array.from(sampledIndices)
    .sort((a, b) => a - b)
    .map((index) => items[index]);
}

function TocPanelTab({
  label,
  active,
  onSelect,
}: {
  label: string;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        "flex h-7 flex-1 cursor-pointer items-center justify-center rounded-md text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        active
          ? "bg-state-hover text-foreground"
          : "text-muted-foreground hover:bg-state-hover",
      )}
    >
      {label}
    </button>
  );
}

function TocThreadMention({
  threadId,
  threadTitle,
}: {
  threadId: string;
  threadTitle: string | null;
}) {
  const t = useTranslate();
  const label = useThreadTitleDisplayText(threadTitle ?? t("Agent"));
  return (
    <span
      className={cn(
        PROMPT_MENTION_PILL_CLASS,
        "max-w-32 shrink-0 bg-surface-raised/50 text-foreground",
      )}
      title={`${t("Thread")}: ${label}`}
    >
      <PromptMentionIcon
        resource={{ kind: "thread", threadId, label }}
        className="size-3 shrink-0 self-center text-muted-foreground"
      />
      <span className="truncate">{label}</span>
    </span>
  );
}

function TocItemPreview({
  item,
  senderThreadMetadataById,
}: {
  item: TocItem;
  senderThreadMetadataById: ReadonlyMap<string, { title: string | null }>;
}) {
  const t = useTranslate();
  if (!item.label) {
    return <span>{formatAttachmentCountLabel(item.attachmentSummary, t)}</span>;
  }
  const source = parseAgentMessageEnvelope(item.label);
  if (source === null) {
    return <span className="line-clamp-2">{item.label}</span>;
  }

  const body = item.label.slice(source.bodyStart);
  return (
    <span className="flex min-w-0 items-start gap-1">
      <TocThreadMention
        threadId={source.senderThreadId}
        threadTitle={
          senderThreadMetadataById.get(source.senderThreadId)?.title ?? null
        }
      />
      <span className="line-clamp-2 min-w-0">{body || t("Message")}</span>
    </span>
  );
}

function TocQuestions({
  activeId,
  items,
  open,
  onSelect,
  senderThreadMetadataById,
}: {
  activeId: string | null;
  items: readonly TocItem[];
  open: boolean;
  onSelect: (id: string) => void;
  senderThreadMetadataById: ReadonlyMap<string, { title: string | null }>;
}) {
  const activeButton = useRef<HTMLButtonElement>(null);
  const activeIndex = items.findIndex((item) => item.id === activeId);
  useLayoutEffect(() => {
    if (open) activeButton.current?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeIndex]);

  return (
    <ol className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-3">
      {items.map((item, index) => {
        const active = index === activeIndex;
        return (
          <li key={item.id}>
            <Button
              ref={active ? activeButton : undefined}
              type="button"
              variant="ghost"
              aria-current={active}
              onClick={() => onSelect(item.id)}
              className={cn(
                "h-auto min-h-10 w-full justify-start whitespace-normal px-2 py-2 text-left font-normal focus-visible:ring-inset",
                LIST_HOVER_TRANSITION,
                active && "bg-state-active font-medium text-foreground",
              )}
            >
              <span
                className="shrink-0 text-xs tabular-nums text-muted-foreground"
                aria-hidden
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1 wrap-anywhere">
                <TocItemPreview
                  item={item}
                  senderThreadMetadataById={senderThreadMetadataById}
                />
              </span>
              <Icon
                name="ChevronRight"
                className={COARSE_POINTER_ICON_SIZE_SHRINK_CLASS}
                aria-hidden
              />
            </Button>
          </li>
        );
      })}
    </ol>
  );
}

function mergeOutlineTocItems(
  outlineItems: readonly ThreadConversationOutlineItem[] | undefined,
  timelineItems: readonly TocItem[],
): TocItem[] {
  if (!outlineItems || outlineItems.length === 0) return [...timelineItems];
  return mergeLiveTocItems(
    outlineItems.map(outlineItemToTocItem),
    timelineItems,
  );
}

function useConversationTocItems({
  agentOutlineItems,
  timelineRows,
  userOutlineItems,
}: {
  agentOutlineItems: readonly ThreadConversationOutlineItem[] | undefined;
  timelineRows: readonly TimelineRow[];
  userOutlineItems: readonly ThreadConversationOutlineItem[] | undefined;
}) {
  const timelineTocItems = useMemo(
    () =>
      partitionTocItems(
        timelineRows
          .filter((row) => row.kind === "conversation")
          .map((row) => getTimelineTocItem(row)),
      ),
    [timelineRows],
  );
  const userItems = useMemo(
    () => mergeOutlineTocItems(userOutlineItems, timelineTocItems.userItems),
    [timelineTocItems.userItems, userOutlineItems],
  );
  const agentItems = useMemo(
    () => mergeOutlineTocItems(agentOutlineItems, timelineTocItems.agentItems),
    [agentOutlineItems, timelineTocItems.agentItems],
  );
  return { agentItems, userItems };
}

function currentOutlineItems(
  data: ThreadConversationOutlineResponse | undefined,
  contextBoundarySeq: number | null,
): readonly ThreadConversationOutlineItem[] | undefined {
  return contextBoundarySeq !== null &&
    (data?.maxSeq ?? -1) < contextBoundarySeq
    ? undefined
    : data?.items;
}

function contentInlineSize(element: HTMLElement): number {
  const style = window.getComputedStyle(element);
  return (
    element.clientWidth -
    (Number.parseFloat(style.paddingLeft) || 0) -
    (Number.parseFloat(style.paddingRight) || 0)
  );
}

type TocLayout = "rail" | "drawer";

function readTocLayout(host: HTMLElement): TocLayout | null {
  const width = contentInlineSize(host);
  if (width <= 0) return null;
  return width >= TOC_MIN_VISIBLE_WIDTH_PX ? "rail" : "drawer";
}

function useThreadTocLayout(rootElement: HTMLElement | null): TocLayout | null {
  const host =
    rootElement?.closest<HTMLElement>("[data-scroll-overlay]") ?? null;
  const layout = useMeasuredValue(host, readTocLayout, null);
  if (host && layout) return layout;
  return typeof ResizeObserver === "undefined" ? "rail" : null;
}

function findTimelineRowElements(
  scrollElement: HTMLElement | null,
): HTMLElement[] {
  return scrollElement
    ? Array.from(
        scrollElement.querySelectorAll<HTMLElement>("[data-timeline-row-id]"),
      )
    : [];
}

function findTimelineRowElement(
  scrollElement: HTMLElement | null,
  rowId: string,
): HTMLElement | null {
  return (
    findTimelineRowElements(scrollElement).find(
      (row) => row.dataset.timelineRowId === rowId,
    ) ?? null
  );
}

async function loadTimelineRow({
  getScrollElement,
  hasOlderRef,
  id,
  loadOlderRef,
  mountedRef,
  rowIsLoaded,
}: {
  getScrollElement: () => HTMLElement | null;
  hasOlderRef: RefObject<boolean>;
  id: string;
  loadOlderRef: RefObject<() => Promise<void> | void>;
  mountedRef: RefObject<boolean>;
  rowIsLoaded: boolean;
}): Promise<HTMLElement | null> {
  const waitForRenderedRow = async () => {
    for (let frame = 0; frame < TOC_JUMP_RENDER_FRAMES; frame++) {
      await waitForAnimationFrame();
      if (!mountedRef.current) return null;
      const renderedRow = findTimelineRowElement(getScrollElement(), id);
      if (renderedRow) return renderedRow;
    }
    return null;
  };
  let row = rowIsLoaded ? await waitForRenderedRow() : null;
  let loads = 0;
  while (
    !row &&
    mountedRef.current &&
    hasOlderRef.current &&
    loads < TOC_JUMP_MAX_PAGE_LOADS
  ) {
    loads += 1;
    await loadOlderRef.current();
    if (!mountedRef.current) return null;
    row = await waitForRenderedRow();
  }
  return row;
}

function waitForAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve();
      return;
    }
    window.requestAnimationFrame(() => resolve());
  });
}

function isScrollElementNearBottom(scrollElement: HTMLElement): boolean {
  return (
    scrollElement.scrollHeight -
      scrollElement.clientHeight -
      scrollElement.scrollTop <=
    TOC_BOTTOM_ACTIVE_THRESHOLD_PX
  );
}

function findFirstVisibleItemId({
  rows,
  scrollBottom,
  scrollTop,
}: {
  rows: readonly HTMLElement[];
  scrollBottom: number;
  scrollTop: number;
}): string | null {
  let low = 0;
  let high = rows.length - 1;
  let visibleRow: HTMLElement | null = null;
  let visibleRect: DOMRect | null = null;

  while (low <= high) {
    const index = low + Math.floor((high - low) / 2);
    const row = rows[index];
    if (!row) break;
    const rect = row.getBoundingClientRect();
    if (rect.bottom <= scrollTop) {
      low = index + 1;
      continue;
    }
    visibleRow = row;
    visibleRect = rect;
    high = index - 1;
  }

  if (!visibleRow || !visibleRect || visibleRect.top >= scrollBottom) {
    return null;
  }
  return visibleRow.dataset.timelineRowId ?? null;
}

function findLastVisibleItemId({
  rows,
  scrollBottom,
  scrollTop,
}: {
  rows: readonly HTMLElement[];
  scrollBottom: number;
  scrollTop: number;
}): string | null {
  let low = 0;
  let high = rows.length - 1;
  let visibleRow: HTMLElement | null = null;
  let visibleRect: DOMRect | null = null;

  while (low <= high) {
    const index = low + Math.floor((high - low) / 2);
    const row = rows[index];
    if (!row) break;
    const rect = row.getBoundingClientRect();
    if (rect.top >= scrollBottom) {
      high = index - 1;
      continue;
    }
    visibleRow = row;
    visibleRect = rect;
    low = index + 1;
  }

  if (!visibleRow || !visibleRect || visibleRect.bottom <= scrollTop) {
    return null;
  }
  return visibleRow.dataset.timelineRowId ?? null;
}

export function findActiveItemIds({
  agentItems,
  scrollElement,
  userItems,
}: {
  agentItems: readonly TocItem[];
  scrollElement: HTMLElement | null;
  userItems: readonly TocItem[];
}): ActiveItemIds {
  if (!scrollElement || (userItems.length === 0 && agentItems.length === 0)) {
    return { agent: null, user: null };
  }
  const scrollRect = scrollElement.getBoundingClientRect();
  const scrollTop = scrollRect.top;
  const scrollBottom = scrollRect.bottom;
  const isNearBottom = isScrollElementNearBottom(scrollElement);
  const rolesById = new Map<string, TocTab>();
  for (const item of userItems) rolesById.set(item.id, "user");
  for (const item of agentItems) rolesById.set(item.id, "agent");
  const userRows: HTMLElement[] = [];
  const agentRows: HTMLElement[] = [];

  for (const row of findTimelineRowElements(scrollElement)) {
    const rowId = row.dataset.timelineRowId;
    if (!rowId) continue;
    const role = rolesById.get(rowId);
    if (role === "user") {
      userRows.push(row);
    } else if (role === "agent") {
      agentRows.push(row);
    }
  }

  if (isNearBottom) {
    return {
      agent: findLastVisibleItemId({
        rows: agentRows,
        scrollBottom,
        scrollTop,
      }),
      user: findLastVisibleItemId({
        rows: userRows,
        scrollBottom,
        scrollTop,
      }),
    };
  }

  return {
    agent: findFirstVisibleItemId({
      rows: agentRows,
      scrollBottom,
      scrollTop,
    }),
    user: findFirstVisibleItemId({
      rows: userRows,
      scrollBottom,
      scrollTop,
    }),
  };
}

export function ThreadTableOfContents({
  contextBoundarySeq,
  threadId,
  triggerHost,
  timelineRows,
  hasOlderTimelineRows,
  loadOlderTimelineRows,
  onNavigateToRow,
}: ThreadTableOfContentsProps) {
  const t = useTranslate();
  const bottomAnchor = useBottomAnchoredScroll();
  const [rootElement, setRootElement] = useState<HTMLElement | null>(null);
  const layout = useThreadTocLayout(rootElement);
  const tocVisible = layout === "rail";
  const [openPanel, setOpenPanel] = useState<TocLayout | null>(null);
  const open = tocVisible && openPanel === "rail";
  const drawerOpen = layout === "drawer" && openPanel === "drawer";
  const [tab, setTab] = useState<TocTab>("user");
  const outlineEnabled =
    timelineRows.length > 0 &&
    (tocVisible || drawerOpen || (layout === "drawer" && hasOlderTimelineRows));
  const userOutlineQuery = useThreadConversationOutline(threadId, "user", {
    enabled: outlineEnabled,
  });
  const agentOutlineQuery = useThreadConversationOutline(
    threadId,
    "assistant",
    { enabled: outlineEnabled && open && tab === "agent" },
  );
  const senderThreadMetadataById = useSenderThreadMetadataById();
  const { agentItems, userItems } = useConversationTocItems({
    agentOutlineItems: currentOutlineItems(
      agentOutlineQuery.data,
      contextBoundarySeq,
    ),
    timelineRows,
    userOutlineItems: currentOutlineItems(
      userOutlineQuery.data,
      contextBoundarySeq,
    ),
  });
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [pendingJumpId, setPendingJumpId] = useState<string | null>(null);
  const {
    aboveOverflow,
    belowOverflow,
    bottomSentinelRef,
    scrollRef,
    topSentinelRef,
  } = useScrollOverflowState<HTMLDivElement>({
    enabled: open,
    measureOverflow: true,
  });
  const itemEls = useRef(new Map<string, HTMLElement>());
  const activeIdsRef = useRef<ActiveItemIds>({ agent: null, user: null });
  const hasAgentMessages = agentItems.length > 0;
  const activeTab = tab === "agent" && hasAgentMessages ? "agent" : "user";
  const items = activeTab === "user" ? userItems : agentItems;
  const activeId = activeTab === "user" ? activeUserId : activeAgentId;
  const railItems = useMemo(
    () => selectTocRailItems({ activeId: activeUserId, items: userItems }),
    [activeUserId, userItems],
  );

  const hasOlderRef = useRef(hasOlderTimelineRows);
  const loadOlderRef = useRef(loadOlderTimelineRows);
  useLayoutEffect(() => {
    hasOlderRef.current = hasOlderTimelineRows;
    loadOlderRef.current = loadOlderTimelineRows;
  });
  const jumpInProgressRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!tocVisible && !drawerOpen) return;
    const scrollElement = bottomAnchor?.getScrollElement();
    if (!scrollElement) return;
    const publishActiveItems = (nextActiveIds: ActiveItemIds) => {
      const currentActiveIds = activeIdsRef.current;
      if (nextActiveIds.user !== currentActiveIds.user) {
        setActiveUserId(nextActiveIds.user);
      }
      if (nextActiveIds.agent !== currentActiveIds.agent) {
        setActiveAgentId(nextActiveIds.agent);
      }
      activeIdsRef.current = nextActiveIds;
    };
    const updateActiveItems = () => {
      publishActiveItems(
        findActiveItemIds({ agentItems, scrollElement, userItems }),
      );
    };
    const scheduled: { timeout: number | null } = { timeout: null };
    const scheduleActiveItemsUpdate = () => {
      if (scheduled.timeout !== null) {
        window.clearTimeout(scheduled.timeout);
      }
      scheduled.timeout = window.setTimeout(() => {
        scheduled.timeout = null;
        updateActiveItems();
      }, TOC_ACTIVE_UPDATE_IDLE_MS);
    };
    if (drawerOpen) updateActiveItems();
    else scheduleActiveItemsUpdate();
    scrollElement.addEventListener("scroll", scheduleActiveItemsUpdate, {
      passive: true,
    });
    const unobserveResize =
      typeof ResizeObserver === "undefined"
        ? null
        : observeSharedResize(scrollElement, {
            read: () => undefined,
            write: scheduleActiveItemsUpdate,
          });

    return () => {
      scrollElement.removeEventListener("scroll", scheduleActiveItemsUpdate);
      unobserveResize?.();
      if (scheduled.timeout !== null) {
        window.clearTimeout(scheduled.timeout);
      }
    };
  }, [agentItems, bottomAnchor, drawerOpen, tocVisible, userItems]);

  useEffect(() => {
    if (!open) return;
    const container = scrollRef.current;
    const el = activeId ? itemEls.current.get(activeId) : null;
    if (!container || !el) return;
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const pad = 8;
    if (elRect.top < containerRect.top + pad) {
      container.scrollTo({
        top: container.scrollTop - (containerRect.top + pad - elRect.top),
      });
    } else if (elRect.bottom > containerRect.bottom - pad) {
      container.scrollTo({
        top:
          container.scrollTop + (elRect.bottom - (containerRect.bottom - pad)),
      });
    }
  }, [activeId, items, open, scrollRef]);

  const handleSelect = useCallback(
    async (id: string) => {
      if (jumpInProgressRef.current) return;
      const getScrollElement = () => bottomAnchor?.getScrollElement() ?? null;
      onNavigateToRow?.(id);
      const row = findTimelineRowElement(getScrollElement(), id);
      if (row) {
        revealTimelineRow(row, bottomAnchor);
        return;
      }
      jumpInProgressRef.current = true;
      setPendingJumpId(id);
      let target: HTMLElement | null;
      try {
        target = await loadTimelineRow({
          getScrollElement,
          hasOlderRef,
          id,
          loadOlderRef,
          mountedRef,
          rowIsLoaded: timelineRows.some(
            (timelineRow) => timelineRow.id === id,
          ),
        });
      } catch {
        target = null;
      }
      jumpInProgressRef.current = false;
      if (!mountedRef.current) return;
      setPendingJumpId(null);
      if (target) revealTimelineRow(target, bottomAnchor);
      else appToast.error(t("Could not open this message."));
    },
    [bottomAnchor, onNavigateToRow, t, timelineRows],
  );

  const hasQuestions = userItems.length >= TOC_MIN_USER_MESSAGES;
  if (openPanel && (openPanel !== layout || !hasQuestions)) setOpenPanel(null);
  if (!hasQuestions) {
    return <span ref={setRootElement} aria-hidden className="hidden" />;
  }

  const rail = (
    <div
      ref={setRootElement}
      data-thread-toc=""
      className="group/toc pointer-events-auto relative my-auto w-8"
      hidden={!tocVisible}
      onMouseEnter={() => setOpenPanel("rail")}
      onMouseLeave={(event) => {
        if (event.currentTarget.contains(document.activeElement)) return;
        setOpenPanel(null);
      }}
      onFocusCapture={() => setOpenPanel("rail")}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setOpenPanel(null);
        }
      }}
    >
      <div
        className={cn("relative", !tocVisible && "hidden")}
        inert={!tocVisible}
      >
        <button
          type="button"
          aria-label="Thread table of contents"
          aria-expanded={open}
          aria-controls={`thread-toc-panel-${threadId}`}
          onClick={() => setOpenPanel("rail")}
          className="no-scrollbar flex max-h-[calc(100vh-7rem)] w-8 cursor-pointer flex-col items-center gap-2 overflow-y-auto py-2"
        >
          <span aria-hidden className="flex w-full flex-col items-center gap-2">
            {railItems.map((item) => (
              <span
                key={item.id}
                className={cn(
                  "h-[3px] shrink-0 rounded-full transition-all duration-150",
                  item.id === activeUserId
                    ? "w-5 bg-foreground/30 group-hover/toc:bg-foreground/70"
                    : "w-3 bg-foreground/5 group-hover/toc:bg-foreground/20",
                )}
              />
            ))}
          </span>
        </button>

        {open ? (
          <div
            id={`thread-toc-panel-${threadId}`}
            className="pointer-events-auto absolute right-full top-0 w-[18.25rem] max-w-[calc(100vw-3rem)] pr-1"
          >
            <div className="rounded-lg border border-border bg-popover p-1 shadow-lg">
              <div className="flex items-center gap-1 pb-1">
                {hasAgentMessages ? (
                  <TocPanelTab
                    label="Agent messages"
                    active={activeTab === "agent"}
                    onSelect={() => setTab("agent")}
                  />
                ) : null}
                <TocPanelTab
                  label="Your messages"
                  active={activeTab === "user"}
                  onSelect={() => setTab("user")}
                />
              </div>
              <div className="relative isolate">
                <div
                  ref={scrollRef}
                  className="max-h-64 overflow-y-auto overflow-x-hidden"
                >
                  <div
                    ref={topSentinelRef}
                    aria-hidden
                    className="h-px w-full"
                  />
                  <ul className="flex flex-col">
                    {items.map((item) => {
                      const active = item.id === activeId;
                      const pending = item.id === pendingJumpId;
                      return (
                        <li key={item.id}>
                          <button
                            ref={(node) => {
                              if (node) itemEls.current.set(item.id, node);
                              else itemEls.current.delete(item.id);
                            }}
                            type="button"
                            aria-busy={pending}
                            onClick={() => {
                              void handleSelect(item.id);
                            }}
                            className={cn(
                              "flex w-full cursor-pointer rounded-md px-2 py-1.5 text-left transition-colors",
                              active
                                ? "bg-state-hover"
                                : "hover:bg-state-hover",
                            )}
                          >
                            <span
                              className={cn(
                                "text-xs leading-snug",
                                active
                                  ? "text-foreground"
                                  : "text-muted-foreground",
                                pending && "animate-pulse",
                              )}
                            >
                              <TocItemPreview
                                item={item}
                                senderThreadMetadataById={
                                  senderThreadMetadataById
                                }
                              />
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <div
                    ref={bottomSentinelRef}
                    aria-hidden
                    className="h-px w-full"
                  />
                </div>
                {aboveOverflow ? (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 top-0 z-10 h-8 bg-gradient-to-b from-popover/90 via-popover/60 to-transparent"
                  />
                ) : null}
                {belowOverflow ? (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-8 bg-gradient-to-t from-popover/90 via-popover/60 to-transparent"
                  />
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
  if (layout !== "drawer") return rail;

  const onDrawerChange = (next: boolean) => {
    if (next && pendingJumpId !== null) return;
    setOpenPanel(next ? "drawer" : null);
  };
  const title = t("Questions in this thread");
  const trigger = (
    <MobileTrigger
      asChild
      haspopup="dialog"
      open={drawerOpen}
      onOpenChange={onDrawerChange}
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn(
          COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS,
          "pointer-events-auto gap-1.5",
        )}
        aria-disabled={pendingJumpId !== null}
        aria-busy={pendingJumpId !== null}
      >
        <Icon name="ListBullets" aria-hidden />
        <span className="@max-xs/page-header:sr-only">{t("Questions")}</span>
      </Button>
    </MobileTrigger>
  );

  return (
    <>
      {rail}
      {triggerHost ? createPortal(trigger, triggerHost) : trigger}
      {pendingJumpId !== null ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-border bg-popover px-3 py-2 text-sm text-popover-foreground"
        >
          <Icon
            name="Spinner"
            className="size-4 motion-safe:animate-spin"
            aria-hidden
          />
          {t("Loading history…")}
        </div>
      ) : null}
      <ResponsiveDrawerShell
        open={drawerOpen}
        onOpenChange={onDrawerChange}
        srLabel={title}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2">
          <span aria-hidden className="text-sm font-medium">
            {title}
          </span>
          <Button
            type="button"
            variant="ghost"
            className="px-2 text-primary"
            onClick={() => onDrawerChange(false)}
          >
            {t("Close")}
          </Button>
        </div>
        <TocQuestions
          open={drawerOpen}
          items={userItems}
          activeId={activeUserId}
          senderThreadMetadataById={senderThreadMetadataById}
          onSelect={(id) => {
            onDrawerChange(false);
            void handleSelect(id);
          }}
        />
      </ResponsiveDrawerShell>
    </>
  );
}
