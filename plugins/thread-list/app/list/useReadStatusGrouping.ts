import { useCallback, useEffect, useMemo, useState } from "react";
import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import type { SidebarThread } from "../model/sidebar-thread.js";
import type { ThreadComparator } from "../model/project-thread-groups.js";
import {
  collapseParentThreads,
  createThreadUnreadPredicate,
  groupComparatorByReadStatus,
  rememberHeldReadStatus,
  resolveHeldReadStatus,
  restoreHeldReadStatus,
  type HeldReadStatus,
} from "../model/read-status-grouping.js";
import {
  collapsedThreadIdsAtom,
  revealThreadIdsAtom,
  sidebarGroupByReadStatusAtom,
} from "../preferences/atoms.js";

const threadsExpandedWhileGroupedAtom = atom<readonly string[]>([]);
const archivedThreadsExpandedAtom = atom<readonly string[]>([]);

function useHeldReadStatus(
  threads: readonly SidebarThread[],
  selectedThreadId: string | undefined,
): HeldReadStatus | null {
  const [held, setHeld] = useState<HeldReadStatus | null>(() =>
    restoreHeldReadStatus(selectedThreadId),
  );
  useEffect(() => {
    rememberHeldReadStatus(held);
  }, [held]);
  const next = resolveHeldReadStatus(held, threads, selectedThreadId);
  if (next !== held) {
    setHeld(next);
  }
  return next;
}

function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id)
    ? ids.filter((current) => current !== id)
    : [...ids, id];
}

export function useReadStatusGrouping({
  threads,
  selectedThreadId,
  comparator,
}: {
  threads: readonly SidebarThread[];
  selectedThreadId: string | undefined;
  comparator: ThreadComparator;
}) {
  const groupByReadStatus = useAtomValue(sidebarGroupByReadStatusAtom);
  const heldReadStatus = useHeldReadStatus(threads, selectedThreadId);
  const [collapsedThreadIdList, setCollapsedThreadIdList] = useAtom(
    collapsedThreadIdsAtom,
  );
  const [expandedWhileGrouped, setExpandedWhileGrouped] = useAtom(
    threadsExpandedWhileGroupedAtom,
  );
  const groupedComparator = useMemo(
    () =>
      groupByReadStatus
        ? groupComparatorByReadStatus(
            comparator,
            createThreadUnreadPredicate(heldReadStatus),
          )
        : comparator,
    [comparator, groupByReadStatus, heldReadStatus],
  );
  const preferredCollapsedThreadIds = useMemo(
    () => new Set(collapsedThreadIdList),
    [collapsedThreadIdList],
  );
  const groupedCollapsedThreadIds = useMemo(
    () =>
      groupByReadStatus
        ? collapseParentThreads(threads, expandedWhileGrouped)
        : null,
    [expandedWhileGrouped, groupByReadStatus, threads],
  );
  const collapsedThreadIds =
    groupedCollapsedThreadIds ?? preferredCollapsedThreadIds;
  const togglePreferredThreadCollapsed = useCallback(
    (id: string) =>
      setCollapsedThreadIdList((current) => toggleId(current, id)),
    [setCollapsedThreadIdList],
  );
  const toggleThreadCollapsed = useCallback(
    (threadId: string) => {
      if (groupByReadStatus) {
        setExpandedWhileGrouped((current) => toggleId(current, threadId));
      } else {
        togglePreferredThreadCollapsed(threadId);
      }
    },
    [
      groupByReadStatus,
      togglePreferredThreadCollapsed,
      setExpandedWhileGrouped,
    ],
  );
  return {
    comparator: groupedComparator,
    collapsedThreadIds,
    toggleThreadCollapsed,
  };
}

export function useArchivedThreadCollapse(
  archivedThreads: readonly SidebarThread[],
) {
  const [expanded, setExpanded] = useAtom(archivedThreadsExpandedAtom);
  const collapsedThreadIds = useMemo(
    () => collapseParentThreads(archivedThreads, expanded),
    [archivedThreads, expanded],
  );
  const toggleThreadCollapsed = useCallback(
    (threadId: string) => setExpanded((current) => toggleId(current, threadId)),
    [setExpanded],
  );
  return { collapsedThreadIds, toggleThreadCollapsed };
}

function addIds(
  current: readonly string[],
  ids: ReadonlySet<string>,
): readonly string[] {
  return [...ids].every((id) => current.includes(id))
    ? current
    : [...new Set([...current, ...ids])];
}

export function useExpandThreadAncestors() {
  const groupByReadStatus = useAtomValue(sidebarGroupByReadStatusAtom);
  const revealThreadIds = useSetAtom(revealThreadIdsAtom);
  const setExpandedWhileGrouped = useSetAtom(threadsExpandedWhileGroupedAtom);
  const setArchivedExpanded = useSetAtom(archivedThreadsExpandedAtom);
  return useCallback(
    (
      threadIds: ReadonlySet<string>,
      fromNavigation: boolean,
      archived: boolean,
    ) => {
      if (archived) {
        setArchivedExpanded((current) => addIds(current, threadIds));
      } else if (!groupByReadStatus) {
        revealThreadIds(threadIds);
      } else if (fromNavigation) {
        setExpandedWhileGrouped((current) => addIds(current, threadIds));
      }
    },
    [
      groupByReadStatus,
      revealThreadIds,
      setArchivedExpanded,
      setExpandedWhileGrouped,
    ],
  );
}
