import type { CSSProperties } from "react";
import { BUILT_IN_SIDEBAR_NAVIGATION_KEYS as navigation } from "@/components/plugin/pluginNavSidebarOrder";

const primary = '[data-app-composer-role="primary"]';

function navigationItem(key: string) {
  return `[data-nav-rail-item="${key}"] button, [data-sidebar-navigation-item="${key}"] > button`;
}

const basics = [
  [
    "start",
    `[data-sidebar-header-slot] [data-pult-plugin="navigation"] button, [data-sidebar-navigation-item="${navigation.newThread}"] > button`,
  ],
  [
    "project",
    `${primary} [data-new-thread-footer] [data-promptbox-project-control]`,
  ],
  ["prompt", `${primary} > [data-composer-box]`],
  ["followUp", `${primary} [data-follow-up-composer] [data-composer-box]`],
  ["model", `${primary} [data-promptbox-model-control]`],
  ["threads", "[data-sidebar-thread-list-layout]"],
  ["sidebar", '[data-sidebar="trigger"][aria-expanded="false"]'],
  ["mr", navigationItem("pult--mr-dashboard/mr-dashboard")],
  ["plugins", navigationItem(navigation.extensions)],
  [
    "diff",
    '[data-tab-pill] button:has([data-thread-plugin-tab="pult--git/diff"])',
  ],
  [
    "files",
    '[data-tab-pill] button:has([data-thread-plugin-tab="pult--files/files"])',
  ],
  ["tools", '[data-workspace-panel-toggle][aria-expanded="false"]'],
  ["tab", "button[data-panel-new-tab]"],
] as const;

const features = [
  [
    "environment",
    `${primary} [data-new-thread-footer] [data-promptbox-environment-control], ${primary} [data-new-thread-footer]:not(:has([data-promptbox-environment-control])) [data-promptbox-project-control]`,
  ],
  [
    "permissions",
    `${primary} [data-new-thread-footer] [data-promptbox-permission-control] button`,
  ],
  ["actions", `${primary} [data-composer-box] button:has([data-icon="Plus"])`],
  ["menu", '[data-sidebar="trigger"][aria-expanded="false"]'],
  ["automations", navigationItem(navigation.automations)],
  ["phone", '[data-footer-item="builtin:mobile"] > *'],
  ["limits", "[data-nav-rail-settings]"],
  ["features", navigationItem("pult-guide/features")],
] as const;

const tours = { basics, features };

export type TourKind = keyof typeof tours;
export type TourStep = (typeof tours)[TourKind][number][0];

const unavailable = [
  "[hidden]",
  "[inert]",
  '[aria-hidden="true"]',
  '[aria-disabled="true"]',
  '[aria-busy="true"]',
  ":disabled",
  '[data-split-pane-id][data-focused="false"]',
].join(",");

function visibleBounds(element: HTMLElement, overlay: HTMLElement) {
  if (
    element.closest(unavailable) ||
    element.querySelector("[data-composer-placeholder]") ||
    element.checkVisibility?.({
      checkOpacity: true,
      checkVisibilityCSS: true,
    }) === false
  )
    return null;
  const rect = element.getBoundingClientRect();
  const top = Math.max(0, rect.top);
  const left = Math.max(0, rect.left);
  const right = Math.min(window.innerWidth, rect.right);
  const bottom = Math.min(window.innerHeight, rect.bottom);
  if (right <= left || bottom <= top) return null;
  const hit = document
    .elementsFromPoint?.((left + right) / 2, (top + bottom) / 2)
    .find((candidate) => !overlay.contains(candidate));
  if (hit && !element.contains(hit)) return null;
  return { left, top, right, bottom };
}

export function findTourTargets(overlay: HTMLElement, tour: TourKind) {
  const visible = tours[tour].flatMap(([id, selector]) => {
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      const bounds = visibleBounds(element, overlay);
      if (bounds) return [{ id, element, bounds }];
    }
    return [];
  });
  const has = (id: TourStep) => visible.some((step) => step.id === id);
  return visible.filter(({ id }) => {
    if (id === "tab") return !has("tools") && !has("diff") && !has("files");
    return true;
  });
}

export type TourTarget = ReturnType<typeof findTourTargets>[number];

export function tourStepIndex(
  tour: TourKind,
  steps: TourTarget[],
  selected: TourStep | null,
) {
  if (selected === null) return 0;
  const order: TourStep[] = tours[tour].map(([id]) => id);
  const position = order.indexOf(selected);
  const index = steps.findIndex(({ id }) => order.indexOf(id) >= position);
  return index < 0 ? Math.max(steps.length - 1, 0) : index;
}

export function tourCardPlacement(
  { left, top, right, bottom }: TourTarget["bounds"],
  width: number,
  height: number,
): CSSProperties {
  const horizontal = Math.max(left, width - right);
  const vertical = Math.max(top, height - bottom);
  if (horizontal >= 352 && (vertical < 260 || bottom - top > height / 2)) {
    return left > width - right
      ? { right: width - left, justifyContent: "end" }
      : { left: right, justifyContent: "start" };
  }
  const center = (left + right) / 2;
  const justifyContent =
    center < width / 3 ? "start" : center > (width * 2) / 3 ? "end" : "center";
  const room = Math.min(height / 2, 200);
  return top > height - bottom
    ? {
        bottom: Math.min(height - top, height - room),
        alignItems: "end",
        justifyContent,
      }
    : {
        top: Math.min(bottom, height - room),
        alignItems: "start",
        justifyContent,
      };
}
