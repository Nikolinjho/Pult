import type { RefObject } from "react";
import type { ClientRect, UniqueIdentifier } from "@dnd-kit/core";
import { getSidebarThreadRowDroppableId } from "../rows/sidebarThreadRowDroppable.js";
import type { SectionThreadReorderTarget } from "./useSectionThreadDnd.js";

const ROW_GAP_PX = 2;

export interface ChildPinDrag {
  parentId: string;
  keyboard: boolean;
  gapRef: RefObject<HTMLDivElement | null>;
}

export function childPinGapAtPointer(
  pointer: { x: number; y: number },
  gap: DOMRect | undefined,
  target: SectionThreadReorderTarget | null,
  pinnedIds: readonly string[],
  rects: ReadonlyMap<UniqueIdentifier, ClientRect>,
): SectionThreadReorderTarget | null {
  if (
    gap &&
    target?.openGap &&
    pinnedIds.includes(target.threadId) &&
    pointer.x >= gap.left &&
    pointer.x <= gap.right &&
    pointer.y >= gap.top - ROW_GAP_PX &&
    pointer.y <= gap.bottom + ROW_GAP_PX
  ) {
    return target;
  }

  for (const id of pinnedIds) {
    const rect = rects.get(getSidebarThreadRowDroppableId(id));
    if (!rect || pointer.x < rect.left || pointer.x > rect.right) continue;
    if (pointer.y < rect.top && rect.top - pointer.y <= ROW_GAP_PX) {
      return { threadId: id, placement: "before", openGap: true };
    }
    if (pointer.y > rect.bottom && pointer.y - rect.bottom <= ROW_GAP_PX) {
      return { threadId: id, placement: "after", openGap: true };
    }
  }
  return null;
}

export function childPinKeyboardTarget(
  pinnedIds: readonly string[],
  current: SectionThreadReorderTarget | null,
  direction: "ArrowUp" | "ArrowDown",
): SectionThreadReorderTarget | null {
  const index = current
    ? pinnedIds.indexOf(current.threadId)
    : pinnedIds.length;
  const next = direction === "ArrowUp" ? Math.max(0, index - 1) : index + 1;
  const threadId = pinnedIds[next];
  return threadId === undefined
    ? null
    : { threadId, placement: "before", openGap: true };
}
