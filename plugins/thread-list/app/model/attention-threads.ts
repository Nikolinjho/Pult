import { isSidebarProjectThread } from "./project-thread-groups.js";
import type { SidebarThread } from "./sidebar-thread.js";

export type AttentionSectionId = "needsYou" | "working";

export interface AttentionThreadGroups {
  needsYou: readonly SidebarThread[];
  working: readonly SidebarThread[];
  attentionThreadIds: ReadonlySet<string>;
}

interface BuildAttentionThreadGroupsArgs {
  threads: readonly SidebarThread[];
  excludedThreadIds: ReadonlySet<string>;
}

const BUSY_STATUSES: ReadonlySet<SidebarThread["status"]> = new Set([
  "starting",
  "active",
  "stopping",
]);

export const EMPTY_ATTENTION_THREAD_GROUPS: AttentionThreadGroups = {
  needsYou: [],
  working: [],
  attentionThreadIds: new Set(),
};

export function isThreadWorking(thread: SidebarThread): boolean {
  return BUSY_STATUSES.has(thread.status);
}

function collectSubtree(
  root: SidebarThread,
  childrenByParentId: ReadonlyMap<string, readonly SidebarThread[]>,
): SidebarThread[] {
  const subtree: SidebarThread[] = [];
  const visited = new Set<string>();
  const pending = [root];
  while (pending.length > 0) {
    const thread = pending.pop();
    if (thread === undefined || visited.has(thread.id)) continue;
    visited.add(thread.id);
    subtree.push(thread);
    pending.push(...(childrenByParentId.get(thread.id) ?? []));
  }
  return subtree;
}

export function buildAttentionThreadGroups({
  threads,
  excludedThreadIds,
}: BuildAttentionThreadGroupsArgs): AttentionThreadGroups {
  const candidates = threads.filter(
    (thread) =>
      thread.archivedAt === null &&
      isSidebarProjectThread(thread) &&
      !excludedThreadIds.has(thread.id),
  );
  const candidateIds = new Set(candidates.map((thread) => thread.id));
  const childrenByParentId = new Map<string, SidebarThread[]>();
  for (const thread of candidates) {
    if (thread.parentThreadId === null) continue;
    if (!candidateIds.has(thread.parentThreadId)) continue;
    const children = childrenByParentId.get(thread.parentThreadId);
    if (children) children.push(thread);
    else childrenByParentId.set(thread.parentThreadId, [thread]);
  }
  const needsYou: SidebarThread[] = [];
  const working: SidebarThread[] = [];
  const attentionThreadIds = new Set<string>();
  for (const thread of candidates) {
    if (
      thread.parentThreadId !== null &&
      candidateIds.has(thread.parentThreadId)
    ) {
      continue;
    }
    const subtree = collectSubtree(thread, childrenByParentId);
    const target = subtree.some((member) => member.hasPendingInteraction)
      ? needsYou
      : subtree.some(isThreadWorking)
        ? working
        : null;
    if (target === null) continue;
    for (const member of subtree) {
      target.push(member);
      attentionThreadIds.add(member.id);
    }
  }
  if (attentionThreadIds.size === 0) return EMPTY_ATTENTION_THREAD_GROUPS;
  return { needsYou, working, attentionThreadIds };
}

export function unionThreadIds(
  left: ReadonlySet<string>,
  right: ReadonlySet<string>,
): ReadonlySet<string> {
  if (right.size === 0) return left;
  if (left.size === 0) return right;
  return new Set([...left, ...right]);
}
