import { useCallback, useState } from "react";
import {
  experimental_useUiPreference as useUiPreference,
  useSdk,
} from "@pult/plugin-sdk/app";
import { DIFF_FILE_NAVIGATOR_SIZE_LIMITS } from "@pult/domain";
import {
  clampPaneSize,
  type PaneSizeLimits,
} from "../../ui/pane-resize-handle";

export const DIFF_NAVIGATOR_SIZE_KEY = "diffView.fileNavigatorSize";
export const DIFF_NAVIGATOR_SIDE_MIN_VIEW_WIDTH_PX = 540;
const WRITE_ATTEMPTS = 3;
const FALLBACK_REM_PX = 16;

export type DiffNavigatorLayout = "stacked" | "side";

export interface DiffNavigatorView {
  width: number;
  height: number;
  remPx: number;
}

export interface StoredDiffNavigatorSize {
  stackedHeight: number | null;
  sideWidth: number | null;
}

export function readDiffNavigatorView(element: HTMLElement): DiffNavigatorView {
  const remPx = Number.parseFloat(
    getComputedStyle(element.ownerDocument.documentElement).fontSize,
  );
  return {
    width: element.clientWidth,
    height: element.clientHeight,
    remPx: Number.isFinite(remPx) && remPx > 0 ? remPx : FALLBACK_REM_PX,
  };
}

export function diffNavigatorLayout(
  view: DiffNavigatorView,
): DiffNavigatorLayout {
  return view.width >= DIFF_NAVIGATOR_SIDE_MIN_VIEW_WIDTH_PX
    ? "side"
    : "stacked";
}

export function diffNavigatorLimits(
  layout: DiffNavigatorLayout,
  view: DiffNavigatorView,
): PaneSizeLimits {
  const min = Math.max(
    DIFF_FILE_NAVIGATOR_SIZE_LIMITS.min,
    Math.round((layout === "stacked" ? 6 : 10) * view.remPx),
  );
  const max = Math.min(
    DIFF_FILE_NAVIGATOR_SIZE_LIMITS.max,
    Math.floor(layout === "stacked" ? view.height * 0.7 : view.width * 0.6),
  );
  return { min, max: Math.max(min, max) };
}

export function defaultDiffNavigatorSize(
  layout: DiffNavigatorLayout,
  view: DiffNavigatorView,
): number {
  return layout === "stacked"
    ? 18 * view.remPx
    : Math.min(view.width * 0.45, 27 * view.remPx);
}

export function resolveDiffNavigatorSize(
  layout: DiffNavigatorLayout,
  stored: StoredDiffNavigatorSize,
  view: DiffNavigatorView,
): number {
  const chosen = layout === "stacked" ? stored.stackedHeight : stored.sideWidth;
  return clampPaneSize(
    chosen ?? defaultDiffNavigatorSize(layout, view),
    diffNavigatorLimits(layout, view),
  );
}

function storedField(layout: DiffNavigatorLayout) {
  return layout === "stacked" ? "stackedHeight" : "sideWidth";
}

export function useStoredDiffNavigatorSize(): {
  stored: StoredDiffNavigatorSize;
  setSize: (layout: DiffNavigatorLayout, size: number | null) => void;
} {
  const persisted = useUiPreference(DIFF_NAVIGATOR_SIZE_KEY);
  const sdk = useSdk();
  const [pending, setPending] = useState<{
    value: StoredDiffNavigatorSize;
    base: StoredDiffNavigatorSize;
  } | null>(null);
  const stored =
    pending !== null && pending.base === persisted ? pending.value : persisted;
  const setSize = useCallback(
    (layout: DiffNavigatorLayout, size: number | null) => {
      const field = storedField(layout);
      const value =
        size === null
          ? null
          : Math.round(
              Math.min(
                DIFF_FILE_NAVIGATOR_SIZE_LIMITS.max,
                Math.max(DIFF_FILE_NAVIGATOR_SIZE_LIMITS.min, size),
              ),
            );
      setPending({ value: { ...stored, [field]: value }, base: persisted });
      void (async () => {
        for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
          try {
            const { preferences } = await sdk.system.uiPreferences.list();
            const entry = preferences[DIFF_NAVIGATOR_SIZE_KEY];
            await sdk.system.uiPreferences.set({
              key: DIFF_NAVIGATOR_SIZE_KEY,
              expectedRevision: entry.revision,
              value: { ...entry.value, [field]: value },
            });
            return;
          } catch {
            continue;
          }
        }
        setPending(null);
      })();
    },
    [persisted, sdk, stored],
  );
  return { stored, setSize };
}
