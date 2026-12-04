import { randomUUID } from "node:crypto";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import {
  getEnvironment,
  getThread,
  listThreadDeletionTree,
  markThreadDeleted,
  pendingThreadDeletions,
  type DbConnection,
  type DbTransaction,
} from "@pult/db";
import { THREAD_UNDO_DURATION_MS } from "@pult/domain";
import type { LoggedPendingInteractionWorkSessionDeps } from "../../types.js";
import { ApiError } from "../../errors.js";
import { revokeThreadDesktopBrowserControl } from "../desktop-browsers.js";
import { NotificationBuffer } from "../lib/notification-buffer.js";
import { emitPluginThreadDeleted } from "../plugins/plugin-thread-events.js";
import { defineItemSweep } from "../system/item-sweep.js";
import { cancelAbandonedProviderCreations } from "./thread-environment-providers.js";
import { requestThreadStorageDeletion } from "./thread-lifecycle.js";

export function getPendingThreadDeletion(
  db: DbConnection | DbTransaction,
  rootId: string,
) {
  return (
    db
      .select({
        requestId: pendingThreadDeletions.requestId,
        deleteAfter: pendingThreadDeletions.deleteAfter,
      })
      .from(pendingThreadDeletions)
      .where(
        and(
          eq(pendingThreadDeletions.threadId, rootId),
          eq(pendingThreadDeletions.rootId, rootId),
        ),
      )
      .get() ?? null
  );
}

export function scheduleThreadDeletion(db: DbConnection, rootId: string) {
  return db.transaction(
    (tx) => {
      const existing = getPendingThreadDeletion(tx, rootId);
      if (existing) return existing;
      const requestId = randomUUID();
      const deleteAfter = Date.now() + THREAD_UNDO_DURATION_MS;
      for (const member of listThreadDeletionTree(tx, rootId)) {
        if (member.deletedAt !== null) continue;
        const inserted = tx
          .insert(pendingThreadDeletions)
          .values({ threadId: member.id, rootId, requestId, deleteAfter })
          .onConflictDoNothing()
          .run();
        if (inserted.changes === 0)
          throw new ApiError(
            409,
            "thread_deletion_pending",
            "Part of this thread tree is already scheduled for deletion.",
          );
      }
      return { requestId, deleteAfter };
    },
    { behavior: "immediate" },
  );
}

export function cancelThreadDeletion(
  db: DbConnection,
  rootId: string,
  requestId: string,
) {
  const removed = db
    .delete(pendingThreadDeletions)
    .where(
      and(
        eq(pendingThreadDeletions.rootId, rootId),
        eq(pendingThreadDeletions.requestId, requestId),
        gt(pendingThreadDeletions.deleteAfter, Date.now()),
      ),
    )
    .run();
  if (removed.changes === 0)
    throw new ApiError(
      409,
      "thread_deletion_not_pending",
      "The deletion request is no longer available to undo.",
    );
}

function consumeDeletion(
  tx: DbTransaction,
  rootId: string,
  requestId: string,
  memberIds: readonly string[],
  now: number,
): boolean {
  const removed = tx
    .delete(pendingThreadDeletions)
    .where(
      and(
        eq(pendingThreadDeletions.rootId, rootId),
        eq(pendingThreadDeletions.requestId, requestId),
        lte(pendingThreadDeletions.deleteAfter, now),
      ),
    )
    .returning({ id: pendingThreadDeletions.threadId })
    .all();
  const authorized = new Set(removed.map((row) => row.id));
  return authorized.has(rootId) && memberIds.every((id) => authorized.has(id));
}

export function deleteThreadTree(
  deps: LoggedPendingInteractionWorkSessionDeps,
  rootId: string,
  pending?: { requestId: string; now: number },
) {
  const notifications = new NotificationBuffer();
  const members = deps.db.transaction(
    (tx) => {
      const tree = listThreadDeletionTree(tx, rootId).filter(
        (thread) => thread.deletedAt === null,
      );
      if (
        pending &&
        !consumeDeletion(
          tx,
          rootId,
          pending.requestId,
          tree.map((thread) => thread.id),
          pending.now,
        )
      )
        return [];
      if (!tree.some((thread) => thread.id === rootId)) return [];
      markThreadDeleted(tx, notifications, { threadId: rootId });
      return tree;
    },
    { behavior: "immediate" },
  );
  if (pending && members.length === 0) deps.hub.notifyThread(rootId, ["deletion-schedule-changed"]);
  notifications.flushInto(deps.hub);
  for (const member of members) {
    const deleted = getThread(deps.db, member.id);
    if (!deleted) continue;
    void revokeThreadDesktopBrowserControl(deps, deleted.id);
    emitPluginThreadDeleted(deleted);
    cancelAbandonedProviderCreations(deps, deleted.id);
    deps.terminalSessions.closeDeletedThreadTerminals({ threadId: deleted.id });
    requestThreadStorageDeletion(
      deps,
      deleted,
      deleted.environmentId === null
        ? null
        : getEnvironment(deps.db, deleted.environmentId),
    );
  }
}

export function scheduledThreadDeletionSweep(
  deps: LoggedPendingInteractionWorkSessionDeps,
  now: number,
) {
  return defineItemSweep({
    name: "scheduled-thread-deletion",
    concurrency: 1,
    list: () =>
      deps.db
        .select()
        .from(pendingThreadDeletions)
        .where(
          and(
            lte(pendingThreadDeletions.deleteAfter, now),
            sql`${pendingThreadDeletions.threadId} = ${pendingThreadDeletions.rootId}`,
          ),
        )
        .limit(128)
        .all(),
    key: (row) => row.requestId,
    process: (row) =>
      deleteThreadTree(deps, row.rootId, { requestId: row.requestId, now }),
  });
}
