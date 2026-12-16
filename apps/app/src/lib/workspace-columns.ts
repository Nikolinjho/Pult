import type { MouseEvent } from "react";
import { atom } from "jotai";
import { PANE_MIN_WIDTH_PX } from "./split-layout/sizing";

export type WorkspaceColumn = "left" | "center" | "right";

export const expandedColumnAtom = atom<WorkspaceColumn | null>(null);

const interactiveTargets = [
  "a",
  "button",
  "input",
  "select",
  "textarea",
  "label",
  "summary",
  '[contenteditable]:not([contenteditable="false"])',
  '[role="button"]',
  '[role="tab"]',
  '[role="textbox"]',
  '[role="separator"]',
  '[role="dialog"]',
  '[role="menu"]',
  "[data-app-composer]",
  "[data-promptbox]",
  "[data-app-terminal]",
  "[data-pult-portaled-overlay]",
  "[data-panel-resize-handle-id]",
  "[data-split-resize-grid-boundary]",
  "[data-sidebar-resize-handle]",
  ".monaco-editor",
  ".cm-editor",
].join(",");

export function tripleClickedColumn(
  event: MouseEvent<HTMLDivElement>,
): WorkspaceColumn | null {
  if (
    event.detail !== 3 ||
    event.button !== 0 ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.defaultPrevented ||
    ("pointerType" in event.nativeEvent &&
      event.nativeEvent.pointerType === "touch")
  )
    return null;

  const target = event.target;
  if (
    !(target instanceof Element) ||
    !event.currentTarget.contains(target) ||
    target.closest(interactiveTargets)
  )
    return null;

  const selection = target.ownerDocument.getSelection();
  if (selection && !selection.isCollapsed) {
    const rects = selection.getRangeAt(0).getClientRects();
    for (const rect of rects) {
      if (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      )
        return null;
    }
  }

  if (target.closest('[data-sidebar="panel"]')) return "left";
  if (target.closest("[data-workspace-right]")) return "right";
  return target.closest('[data-sidebar="inset"]') ? "center" : null;
}

export function workspaceSidebarWidth(
  column: WorkspaceColumn | null,
  savedWidth: number,
): string {
  if (column === null) return `${savedWidth}px`;
  if (column !== "left") return `${PANE_MIN_WIDTH_PX}px`;
  return `clamp(${PANE_MIN_WIDTH_PX}px, 60vw, 100vw - var(--workspace-neighbors, 1) * ${PANE_MIN_WIDTH_PX}px - 2 * var(--pult-window-frame-lip, 0px) - 3px)`;
}

export function workspaceRightWidthPercent(
  column: WorkspaceColumn | null,
  savedWidth: number,
  minimum: { min: number; max: number },
): number {
  let preferred = savedWidth;
  if (column === "left") preferred = 50;
  if (column === "center") preferred = Math.min(savedWidth, 30);
  if (column === "right") preferred = Math.max(savedWidth, 70);
  return Math.max(
    (1 - minimum.max) * 100,
    Math.min((1 - minimum.min) * 100, preferred),
  );
}
