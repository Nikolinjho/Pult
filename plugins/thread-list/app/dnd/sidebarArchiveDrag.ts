import { createContext, useContext } from "react";

export type SidebarArchiveDropTarget = "threads" | "archived";

interface SidebarArchiveDrag {
  setDropTarget(target: SidebarArchiveDropTarget | null): void;
  archiveThreads(threadIds: readonly string[]): void;
  restoreThread(threadId: string): void;
  restoreActions: Map<string, () => Promise<void>>;
}

const SidebarArchiveDragContext = createContext<SidebarArchiveDrag | null>(
  null,
);

export const SidebarArchiveDragProvider = SidebarArchiveDragContext.Provider;

export function useSidebarArchiveDrag(): SidebarArchiveDrag | null {
  return useContext(SidebarArchiveDragContext);
}

export function isOverSidebarArchiveTarget(
  target: SidebarArchiveDropTarget,
  elements: readonly Element[] | null,
): boolean {
  return (
    elements?.some(
      (element) =>
        element.closest(`[data-sidebar-archive-drop-target="${target}"]`) !==
        null,
    ) ?? false
  );
}
