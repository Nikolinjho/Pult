import type { PluginThreadActionTarget } from "@pult/plugin-sdk/app";
import type { SidebarThread } from "../model/sidebar-thread.js";

export function toThreadActionTarget(
  thread: SidebarThread,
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
    isUnread: thread.isUnread,
    isHidden: thread.isHidden,
    status: thread.status,
    environment:
      thread.environment?.id == null
        ? null
        : { id: thread.environment.id, path: thread.environment.path },
  };
}
