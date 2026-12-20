import type { BoardData } from "./board-data.js";
import type { Task } from "../../shared/contract.js";

export interface SubtaskDrop {
  kind: "subtask";
  parentId: string | null;
  amount: number;
  ready: boolean;
}

const PREVIEW_RADIUS = 160;
const DROP_RADIUS = 32;

export function canMoveToSubtasks(
  board: BoardData,
  task: Task,
  projectId: string,
): boolean {
  return (
    task.projectId === projectId &&
    task.parentTaskId === null &&
    board.metaByTaskId.get(task.id)?.subTotal === 0
  );
}

export function canBeParent(task: Task, source: Task): boolean {
  return (
    task.projectId === source.projectId &&
    task.id !== source.id &&
    task.parentTaskId === null
  );
}

export function validSubtaskSelection(
  data: BoardData | undefined,
  projectId: string,
  taskId: string,
  parentId: string | null,
) {
  const source = data?.tasks.find((task) => task.id === taskId);
  if (!data || !source || !canMoveToSubtasks(data, source, projectId))
    return false;
  return (
    parentId === null ||
    data.tasks.some(
      (parent) => parent.id === parentId && canBeParent(parent, source),
    )
  );
}

function contains(rect: DOMRect, x: number, y: number) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

export function subtaskDropForPointer(
  source: Task,
  tasks: readonly Task[],
  cards: ReadonlyMap<string, HTMLElement>,
  board: HTMLElement,
  x: number,
  y: number,
): SubtaskDrop {
  const bounds = board.getBoundingClientRect();
  let parentId = null;
  let distance = PREVIEW_RADIUS;
  if (contains(bounds, x, y)) {
    for (const task of tasks) {
      if (!canBeParent(task, source)) continue;
      const card = cards.get(task.id);
      const anchor = card?.querySelector("[data-subtask-anchor]");
      if (!anchor || !card?.parentElement) continue;
      const rect = anchor.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const next = Math.hypot(x - cx, y - cy);
      if (next >= distance || !contains(bounds, cx, cy)) continue;
      const column = card.parentElement.getBoundingClientRect();
      if (!contains(column, cx, cy)) continue;
      if (next <= DROP_RADIUS && !contains(column, x, y)) continue;
      parentId = task.id;
      distance = next;
    }
  }
  return {
    kind: "subtask",
    parentId,
    amount: Math.min(
      1,
      (PREVIEW_RADIUS - distance) / (PREVIEW_RADIUS - DROP_RADIUS),
    ),
    ready: distance <= DROP_RADIUS,
  };
}
