import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useAtomValue } from "jotai";
import { sidebarQueueFilterAtom } from "../preferences/atoms.js";
import type { PluginThreadActionTarget } from "@pult/plugin-sdk/app";
import type { SidebarThread } from "../model/sidebar-thread.js";
import { useSidebarData } from "../model/use-sidebar-data.js";
import { toThreadActionTarget } from "../rows/threadActionTarget.js";
import { SIDEBAR_CONTENT_SELECTOR } from "../ui/sidebar.js";
import { SIDEBAR_WINDOWED_NAV_ATTRIBUTE } from "../list/sidebarThreadShortcuts.js";
import { isNonImeKey } from "@/lib/ime-keyboard";

const NO_THREAD_IDS: readonly string[] = [];

const THREAD_ROW_TARGET_SELECTOR = "a[data-sidebar-thread-id]";

const SELECTION_KEEPING_SELECTOR =
  '[data-sidebar-rename-row], [data-sidebar-selection-bar], [data-radix-popper-content-wrapper], [role="menu"], [role="dialog"]';

export type ThreadSelectionDirection = -1 | 1;

export interface ThreadSelectionModifiers {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
}

export class ThreadSelectionStore {
  private selected: readonly string[] = NO_THREAD_IDS;
  private selectedSet: ReadonlySet<string> = new Set();
  private anchor: string | null = null;
  private cursor: string | null = null;
  private selecting = false;
  private activeThreadId: string | null = null;
  private listedThreadsById: ReadonlyMap<string, SidebarThread> = new Map();
  private selectionTargets: readonly PluginThreadActionTarget[] | null = null;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSelected = (): readonly string[] => this.selected;

  isSelecting = (): boolean => this.selecting;

  isActive = (): boolean => this.selecting || this.selected.length > 0;

  getSelectionTargets = (): readonly PluginThreadActionTarget[] => {
    this.selectionTargets ??= this.selected.flatMap((threadId) => {
      const thread = this.listedThreadsById.get(threadId);
      return thread === undefined ? [] : [toThreadActionTarget(thread)];
    });
    return this.selectionTargets;
  };

  setListedThreads(threadsById: ReadonlyMap<string, SidebarThread>): void {
    if (threadsById === this.listedThreadsById) return;
    this.listedThreadsById = threadsById;
    const removed = new Set(
      this.selected.filter((threadId) => !threadsById.has(threadId)),
    );
    if (removed.size > 0) {
      this.remove(removed);
      return;
    }
    if (this.selected.length === 0) return;
    this.selectionTargets = null;
    for (const listener of this.listeners) listener();
  }

  isSelected(threadId: string): boolean {
    return this.selectedSet.has(threadId);
  }

  setActiveThreadId(threadId: string | null): void {
    this.activeThreadId = threadId;
  }

  clear(): void {
    this.anchor = null;
    this.cursor = null;
    this.replace(NO_THREAD_IDS);
  }

  startSelecting(): void {
    if (this.selecting) return;
    this.selecting = true;
    this.notify();
  }

  stopSelecting(): void {
    const wasSelecting = this.selecting;
    this.selecting = false;
    const hadSelection = this.selected.length > 0;
    this.clear();
    if (wasSelecting && !hadSelection) this.notify();
  }

  remove(threadIds: ReadonlySet<string>): void {
    if (this.anchor !== null && threadIds.has(this.anchor)) this.anchor = null;
    if (this.cursor !== null && threadIds.has(this.cursor)) this.cursor = null;
    this.replace(this.selected.filter((threadId) => !threadIds.has(threadId)));
  }

  extend(
    direction: ThreadSelectionDirection,
    origin: Element,
    focusedThreadId: string,
  ): string | null {
    const order = collectVisibleThreadIds(origin);
    const listed = (threadId: string | null): threadId is string =>
      threadId !== null && order.includes(threadId);
    const anchor =
      this.selected.length > 0 && listed(this.anchor)
        ? this.anchor
        : [focusedThreadId, this.activeThreadId].find(listed);
    if (anchor === undefined) return null;
    const from =
      this.selected.length > 0 && listed(this.cursor)
        ? this.cursor
        : listed(focusedThreadId)
          ? focusedThreadId
          : anchor;
    const anchorIndex = order.indexOf(anchor);
    const cursorIndex = Math.min(
      order.length - 1,
      Math.max(0, order.indexOf(from) + direction),
    );
    const cursor = order[cursorIndex] ?? anchor;
    this.anchor = anchor;
    this.cursor = cursor;
    this.replace(
      order.slice(
        Math.min(anchorIndex, cursorIndex),
        Math.max(anchorIndex, cursorIndex) + 1,
      ),
    );
    return cursor;
  }

  restoreActiveThreadFocus(): void {
    const focused = document.activeElement;
    const active = [
      ...document.querySelectorAll<HTMLAnchorElement>(
        THREAD_ROW_TARGET_SELECTOR,
      ),
    ].find(
      (element) => element.dataset.sidebarThreadId === this.activeThreadId,
    );
    if (active) active.focus({ preventScroll: true });
    else if (
      focused instanceof HTMLElement &&
      focused.matches(THREAD_ROW_TARGET_SELECTOR)
    )
      focused.blur();
  }

  handleClick(
    threadId: string,
    modifiers: ThreadSelectionModifiers,
    origin: Element,
  ): boolean {
    const toggles = modifiers.metaKey || modifiers.ctrlKey;
    if (!modifiers.shiftKey) {
      if (this.selecting || (toggles && this.selected.length > 0)) {
        this.toggle(threadId, collectVisibleThreadIds(origin), false);
        return true;
      }
      this.anchor = threadId;
      this.cursor = null;
      if (this.selected.length > 0) this.replace(NO_THREAD_IDS);
      return false;
    }
    const order = collectVisibleThreadIds(origin);
    this.cursor = null;
    if (!toggles) {
      const anchor = this.anchor ?? this.activeThreadId ?? threadId;
      const from = order.indexOf(anchor);
      const to = order.indexOf(threadId);
      if (from === -1 || to === -1) {
        this.anchor = threadId;
        this.replace([threadId]);
        return true;
      }
      this.anchor = anchor;
      this.replace(order.slice(Math.min(from, to), Math.max(from, to) + 1));
      return true;
    }
    this.toggle(threadId, order, !this.selecting);
    return true;
  }

  private toggle(
    threadId: string,
    order: readonly string[],
    seedWithActive: boolean,
  ): void {
    const base = new Set(this.selected);
    if (
      seedWithActive &&
      base.size === 0 &&
      this.activeThreadId !== null &&
      order.includes(this.activeThreadId)
    ) {
      base.add(this.activeThreadId);
    }
    if (base.has(threadId)) base.delete(threadId);
    else base.add(threadId);
    this.anchor = threadId;
    this.cursor = null;
    this.replace(sortByOrder(base, order));
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private replace(next: readonly string[]): void {
    if (
      next.length === this.selected.length &&
      next.every((threadId, index) => this.selected[index] === threadId)
    ) {
      return;
    }
    this.selected = next;
    this.selectedSet = new Set(next);
    this.selectionTargets = null;
    this.notify();
  }
}

function sortByOrder(
  threadIds: ReadonlySet<string>,
  order: readonly string[],
): readonly string[] {
  const rank = new Map(order.map((threadId, index) => [threadId, index]));
  return [...threadIds].sort(
    (left, right) =>
      (rank.get(left) ?? Number.MAX_SAFE_INTEGER) -
      (rank.get(right) ?? Number.MAX_SAFE_INTEGER),
  );
}

export function collectVisibleThreadIds(origin: Element): string[] {
  const overflow = origin.closest("[data-sidebar-overflow='true']");
  const root =
    overflow ??
    origin.closest("[data-sidebar-thread-list-layout]") ??
    origin.closest(SIDEBAR_CONTENT_SELECTOR) ??
    origin.ownerDocument;
  const elements = root.querySelectorAll<HTMLElement>(
    `${THREAD_ROW_TARGET_SELECTOR}, [${SIDEBAR_WINDOWED_NAV_ATTRIBUTE}]`,
  );
  const seen = new Set<string>();
  const order: string[] = [];
  const push = (threadId: string) => {
    if (seen.has(threadId)) return;
    seen.add(threadId);
    order.push(threadId);
  };
  for (const element of elements) {
    if (element.closest("[data-sidebar-overflow='true']") !== overflow)
      continue;
    if (
      typeof element.checkVisibility === "function" &&
      !element.checkVisibility({ visibilityProperty: true })
    ) {
      continue;
    }
    if (element instanceof HTMLAnchorElement) {
      const threadId = element.dataset.sidebarThreadId;
      if (threadId) push(threadId);
      continue;
    }
    const encoded = element.getAttribute(SIDEBAR_WINDOWED_NAV_ATTRIBUTE) ?? "";
    for (const pair of encoded.split(" ")) {
      const separator = pair.indexOf(":");
      if (separator > 0) push(pair.slice(0, separator));
    }
  }
  return order;
}

const ThreadSelectionContext = createContext(new ThreadSelectionStore());

export function ThreadSelectionProvider({
  activeThreadId,
  children,
}: {
  activeThreadId: string | null;
  children: ReactNode;
}) {
  const [store] = useState(() => new ThreadSelectionStore());
  useLayoutEffect(() => {
    store.setActiveThreadId(activeThreadId);
  }, [activeThreadId, store]);
  const { projects, queueThreads } = useSidebarData();
  const filter = useAtomValue(sidebarQueueFilterAtom);
  const matches = filter === "all" ? null : queueThreads[filter];
  const listedThreadsById = useMemo(() => {
    const threads = matches ?? projects.flatMap((project) => project.threads);
    return new Map(threads.map((thread) => [thread.id, thread]));
  }, [projects, matches]);
  useLayoutEffect(() => {
    store.setListedThreads(listedThreadsById);
  }, [listedThreadsById, store]);
  const hasSelection = useSyncExternalStore(store.subscribe, store.isActive);
  useEffect(() => {
    if (!hasSelection) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        !isNonImeKey(event, "Escape") ||
        !event.isTrusted ||
        event.defaultPrevented
      )
        return;
      store.stopSelecting();
      store.restoreActiveThreadFocus();
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (
        store.isSelecting() ||
        (event.target instanceof Element &&
          event.target.closest(SELECTION_KEEPING_SELECTOR) !== null)
      ) {
        return;
      }
      store.clear();
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [hasSelection, store]);
  return (
    <ThreadSelectionContext.Provider value={store}>
      {children}
    </ThreadSelectionContext.Provider>
  );
}

export function useThreadSelectionStore(): ThreadSelectionStore {
  return useContext(ThreadSelectionContext);
}

export function useIsThreadSelected(threadId: string): boolean {
  const store = useThreadSelectionStore();
  return useSyncExternalStore(store.subscribe, () =>
    store.isSelected(threadId),
  );
}

export function useIsSelectionHidingActiveRow(isActive: boolean): boolean {
  const store = useThreadSelectionStore();
  return useSyncExternalStore(
    store.subscribe,
    () => isActive && store.getSelected().length > 0,
  );
}

export function useMultiSelectionContaining(
  threadId: string,
): readonly string[] | null {
  const store = useThreadSelectionStore();
  return useSyncExternalStore(store.subscribe, () => {
    const selected = store.getSelected();
    return selected.length > 1 && store.isSelected(threadId) ? selected : null;
  });
}

export function useIsThreadSelecting(): boolean {
  const store = useThreadSelectionStore();
  return useSyncExternalStore(store.subscribe, store.isSelecting);
}

export function useShowsSelectionCheckboxes(): boolean {
  const store = useThreadSelectionStore();
  return useSyncExternalStore(store.subscribe, store.isActive);
}

export function useSelectionTargets(): readonly PluginThreadActionTarget[] {
  const store = useThreadSelectionStore();
  return useSyncExternalStore(store.subscribe, store.getSelectionTargets);
}
