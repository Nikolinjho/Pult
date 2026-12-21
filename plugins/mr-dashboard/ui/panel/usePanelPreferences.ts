import { useCallback, useMemo, useState } from "react";
import {
  experimental_useUiPreference as useUiPreference,
  useSdk,
} from "@pult/plugin-sdk/app";
import {
  sortSchema,
  type ActivityFilter,
  type MergeRequestSort,
} from "../../contract";
import { MR_DASHBOARD_PLUGIN_ID } from "../../read-contract";

const WRITE_ATTEMPTS = 3;
const PANE_WIDTHS_KEY = "pluginPanels.paneWidths";
const LIST_VIEWS_KEY = "pluginPanels.listViews";
export const DETAIL_PANE_ENTRY = `${MR_DASHBOARD_PLUGIN_ID}/detail`;
export const LIST_VIEW_ENTRY = `${MR_DASHBOARD_PLUGIN_ID}/merge-requests`;
export const ACTIVITY_VIEW_ENTRY = `${MR_DASHBOARD_PLUGIN_ID}/activity`;

export const DETAIL_PANE_WIDTH = { min: 320, max: 900, default: 384 } as const;

export interface ListView {
  sort: MergeRequestSort;
  grouped: boolean;
  applicationIds: readonly string[] | null;
}

export const DEFAULT_LIST_VIEW: ListView = {
  sort: "updated",
  grouped: true,
  applicationIds: null,
};

export type ActivitySort = "oldest" | "newest";

export interface ActivityView {
  sort: ActivitySort;
  filter: ActivityFilter;
}

export const DEFAULT_ACTIVITY_VIEW: ActivityView = {
  sort: "oldest",
  filter: "all",
};

interface StoredListView {
  sort: string;
  groupBy: string | null;
  filter: string[] | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const LIST_MIN_WIDTH_PX = 280;

export function detailPaneDragLimits(container: DOMRectReadOnly): {
  min: number;
  max: number;
} {
  return {
    min: DETAIL_PANE_WIDTH.min,
    max: Math.min(
      DETAIL_PANE_WIDTH.max,
      Math.max(
        DETAIL_PANE_WIDTH.min,
        Math.floor(container.width) - LIST_MIN_WIDTH_PX - 1,
      ),
    ),
  };
}

export function clampPaneWidth(width: number): number {
  return Math.round(
    Math.min(DETAIL_PANE_WIDTH.max, Math.max(DETAIL_PANE_WIDTH.min, width)),
  );
}

export function readPaneWidth(stored: unknown): number {
  const value = isRecord(stored) ? stored[DETAIL_PANE_ENTRY] : undefined;
  return typeof value === "number" && Number.isFinite(value)
    ? clampPaneWidth(value)
    : DETAIL_PANE_WIDTH.default;
}

export function readListView(stored: unknown): ListView {
  const value = isRecord(stored) ? stored[LIST_VIEW_ENTRY] : undefined;
  if (!isRecord(value)) return DEFAULT_LIST_VIEW;
  const sort = sortSchema.safeParse(value.sort);
  const filter = Array.isArray(value.filter)
    ? value.filter.filter((id): id is string => typeof id === "string")
    : null;
  return {
    sort: sort.success ? sort.data : DEFAULT_LIST_VIEW.sort,
    grouped: value.groupBy !== null,
    applicationIds: filter,
  };
}

export function readActivityView(stored: unknown): ActivityView {
  const value = isRecord(stored) ? stored[ACTIVITY_VIEW_ENTRY] : undefined;
  if (!isRecord(value)) return DEFAULT_ACTIVITY_VIEW;
  const filter = Array.isArray(value.filter) ? value.filter : null;
  return {
    sort: value.sort === "newest" ? "newest" : "oldest",
    filter:
      filter?.length === 1 && filter[0] === "comments"
        ? "comments"
        : filter?.length === 1 && filter[0] === "history"
          ? "history"
          : "all",
  };
}

export function toStoredActivityView(view: ActivityView): StoredListView {
  return {
    sort: view.sort,
    groupBy: null,
    filter: view.filter === "all" ? null : [view.filter],
  };
}

export function toStoredListView(view: ListView): StoredListView {
  return {
    sort: view.sort,
    groupBy: view.grouped ? "application" : null,
    filter: view.applicationIds === null ? null : [...view.applicationIds],
  };
}

function useOptimistic<T>(stored: T) {
  const [pending, setPending] = useState<{ value: T; base: T } | null>(null);
  const current =
    pending !== null && pending.base === stored ? pending.value : stored;
  return { current, setPending };
}

export function usePaneWidth(): {
  width: number;
  setWidth: (width: number | null) => void;
} {
  const stored = useUiPreference(PANE_WIDTHS_KEY);
  const sdk = useSdk();
  const storedWidth = useMemo(() => readPaneWidth(stored), [stored]);
  const { current, setPending } = useOptimistic(storedWidth);
  const setWidth = useCallback(
    (width: number | null) => {
      const next =
        width === null ? DETAIL_PANE_WIDTH.default : clampPaneWidth(width);
      setPending({ value: next, base: storedWidth });
      void (async () => {
        for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
          try {
            const { preferences } = await sdk.system.uiPreferences.list();
            const entry = preferences[PANE_WIDTHS_KEY];
            const rest = Object.fromEntries(
              Object.entries(entry.value).filter(
                ([key]) => key !== DETAIL_PANE_ENTRY,
              ),
            );
            await sdk.system.uiPreferences.set({
              key: PANE_WIDTHS_KEY,
              expectedRevision: entry.revision,
              value:
                width === null ? rest : { ...rest, [DETAIL_PANE_ENTRY]: next },
            });
            return;
          } catch {
            continue;
          }
        }
        setPending(null);
      })();
    },
    [sdk, setPending, storedWidth],
  );
  return { width: current, setWidth };
}

function useStoredListView<View>(
  entry: string,
  read: (stored: unknown) => View,
  write: (view: View) => StoredListView,
): { view: View; setView: (view: View) => void } {
  const stored = useUiPreference(LIST_VIEWS_KEY);
  const sdk = useSdk();
  const storedView = useMemo(() => read(stored), [read, stored]);
  const { current, setPending } = useOptimistic(storedView);
  const setView = useCallback(
    (view: View) => {
      setPending({ value: view, base: storedView });
      void (async () => {
        for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
          try {
            const { preferences } = await sdk.system.uiPreferences.list();
            const listViews = preferences[LIST_VIEWS_KEY];
            await sdk.system.uiPreferences.set({
              key: LIST_VIEWS_KEY,
              expectedRevision: listViews.revision,
              value: { ...listViews.value, [entry]: write(view) },
            });
            return;
          } catch {
            continue;
          }
        }
        setPending(null);
      })();
    },
    [entry, sdk, setPending, storedView, write],
  );
  return { view: current, setView };
}

export function useListView(): {
  view: ListView;
  setView: (view: ListView) => void;
} {
  return useStoredListView(LIST_VIEW_ENTRY, readListView, toStoredListView);
}

export function useActivityView(): {
  view: ActivityView;
  setView: (view: ActivityView) => void;
} {
  return useStoredListView(
    ACTIVITY_VIEW_ENTRY,
    readActivityView,
    toStoredActivityView,
  );
}
