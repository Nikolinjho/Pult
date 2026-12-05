import { useCallback, useMemo, useState } from "react";
import {
  experimental_useUiPreference as useUiPreference,
  useSdk,
} from "@pult/plugin-sdk/app";
import { sortSchema, type MergeRequestSort } from "../../contract";
import { MR_DASHBOARD_PLUGIN_ID } from "../../read-contract";

const WRITE_ATTEMPTS = 3;
const PANE_WIDTHS_KEY = "pluginPanels.paneWidths";
const LIST_VIEWS_KEY = "pluginPanels.listViews";
export const DETAIL_PANE_ENTRY = `${MR_DASHBOARD_PLUGIN_ID}/detail`;
export const LIST_VIEW_ENTRY = `${MR_DASHBOARD_PLUGIN_ID}/merge-requests`;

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

interface StoredListView {
  sort: string;
  groupBy: string | null;
  filter: string[] | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

export function useListView(): {
  view: ListView;
  setView: (view: ListView) => void;
} {
  const stored = useUiPreference(LIST_VIEWS_KEY);
  const sdk = useSdk();
  const storedView = useMemo(() => readListView(stored), [stored]);
  const { current, setPending } = useOptimistic(storedView);
  const setView = useCallback(
    (view: ListView) => {
      setPending({ value: view, base: storedView });
      void (async () => {
        for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
          try {
            const { preferences } = await sdk.system.uiPreferences.list();
            const entry = preferences[LIST_VIEWS_KEY];
            await sdk.system.uiPreferences.set({
              key: LIST_VIEWS_KEY,
              expectedRevision: entry.revision,
              value: {
                ...entry.value,
                [LIST_VIEW_ENTRY]: toStoredListView(view),
              },
            });
            return;
          } catch {
            continue;
          }
        }
        setPending(null);
      })();
    },
    [sdk, setPending, storedView],
  );
  return { view: current, setView };
}
