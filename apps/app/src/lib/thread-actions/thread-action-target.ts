import type { Thread, ThreadListEntry } from "@pult/domain";
import { isThreadRead } from "@pult/client-core";
import type { PluginThreadActionTarget } from "@pult/plugin-sdk";

export function toThreadActionTarget(
  thread: Thread,
  environment: PluginThreadActionTarget["environment"],
): PluginThreadActionTarget {
  return {
    id: thread.id,
    projectId: thread.projectId,
    parentThreadId: thread.parentThreadId,
    parentNotifications: thread.parentNotifications,
    archivedAt: thread.archivedAt,
    pinnedAt: thread.pinnedAt,
    snoozedUntil: thread.snoozedUntil,
    sectionId: thread.sectionId,
    isUnread: !isThreadRead(thread),
    isHidden: thread.visibility === "hidden",
    status: thread.status,
    environment,
  };
}

export function threadListEntryActionTarget(
  entry: ThreadListEntry,
): PluginThreadActionTarget {
  return toThreadActionTarget(
    entry,
    entry.environmentId === null
      ? null
      : { id: entry.environmentId, path: entry.environmentPath },
  );
}
