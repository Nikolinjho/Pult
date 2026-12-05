import { useCallback, useMemo, useState } from "react";
import {
  experimental_useUiPreference as useUiPreference,
  useSdk,
} from "@pult/plugin-sdk/app";
import { MR_DASHBOARD_PLUGIN_ID } from "../../read-contract";
import { collapsedGroupKey, withCollapsed } from "./format";

const PREFERENCE_KEY = "pluginPanels.collapsedGroups";
const WRITE_ATTEMPTS = 3;

export interface CollapsedGroups {
  isCollapsed: (groupId: string) => boolean;
  setCollapsed: (groupId: string, collapsed: boolean) => void;
}

export function useCollapsedGroups(): CollapsedGroups {
  const stored = useUiPreference(PREFERENCE_KEY);
  const storedList = useMemo<readonly string[]>(
    () => (Array.isArray(stored) ? stored : []),
    [stored],
  );
  const sdk = useSdk();
  const [pending, setPending] = useState<{
    value: readonly string[];
    base: readonly string[];
  } | null>(null);
  const current =
    pending !== null && pending.base === storedList
      ? pending.value
      : storedList;

  const setCollapsed = useCallback(
    (groupId: string, collapse: boolean) => {
      const key = collapsedGroupKey(MR_DASHBOARD_PLUGIN_ID, groupId);
      if (current.includes(key) === collapse) return;
      setPending({
        value: withCollapsed(current, key, collapse),
        base: storedList,
      });
      void (async () => {
        for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
          try {
            const { preferences } = await sdk.system.uiPreferences.list();
            const entry = preferences[PREFERENCE_KEY];
            await sdk.system.uiPreferences.set({
              key: PREFERENCE_KEY,
              expectedRevision: entry.revision,
              value: withCollapsed(entry.value, key, collapse),
            });
            return;
          } catch {
            continue;
          }
        }
        setPending(null);
      })();
    },
    [current, sdk, storedList],
  );

  const isCollapsed = useCallback(
    (groupId: string) =>
      current.includes(collapsedGroupKey(MR_DASHBOARD_PLUGIN_ID, groupId)),
    [current],
  );

  return { isCollapsed, setCollapsed };
}
