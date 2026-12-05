import type { KeyboardEvent } from "react";
import { isNonImeKey } from "@/lib/ime-keyboard";
import type {
  ThreadSelectionDirection,
  ThreadSelectionStore,
} from "./threadSelection.js";

const DIRECTIONS: Readonly<Record<string, ThreadSelectionDirection>> = {
  ArrowUp: -1,
  ArrowDown: 1,
};

function focusThreadRow(origin: Element, threadId: string): void {
  const root =
    origin.closest("[data-sidebar-thread-list-layout]") ?? origin.ownerDocument;
  const row = [
    ...root.querySelectorAll<HTMLElement>("a[data-sidebar-thread-id]"),
  ].find((element) => element.dataset.sidebarThreadId === threadId);
  if (row === undefined) return;
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}

export function extendSelectionFromRow(
  event: KeyboardEvent<HTMLElement>,
  store: ThreadSelectionStore,
  threadId: string,
): boolean {
  const direction = DIRECTIONS[event.key];
  if (
    direction === undefined ||
    !event.shiftKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    !isNonImeKey(event, event.key)
  ) {
    return false;
  }
  event.preventDefault();
  event.stopPropagation();
  const cursor = store.extend(direction, event.currentTarget, threadId);
  if (cursor !== null && cursor !== threadId) {
    focusThreadRow(event.currentTarget, cursor);
  }
  return true;
}
