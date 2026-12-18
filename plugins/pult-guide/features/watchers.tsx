import { useEffect, useMemo, useRef } from "react";
import {
  experimental_usePanelTabs as usePanelTabs,
  experimental_usePluginId as usePluginId,
  experimental_useUiPreference as useUiPreference,
  usePultContext,
  useSdk,
  type ExperimentalBadge,
  type ExperimentalPanelTabs,
  type PultContext,
} from "@pult/plugin-sdk/app";
import {
  FEATURES_PANEL_PATH,
  featureBadgeLabel,
  featuresExploredAt,
  newUnexploredCount,
  toFeatureRows,
  type ExploredPlace,
} from "./model";
import {
  recordPanelOpened,
  useExploredFeatures,
  useFeatureDeclarations,
  useNewBaseline,
} from "./store";

export function useFeaturesBadge(): ExperimentalBadge | null {
  const language = useUiPreference("appearance.language");
  const showBadge = useUiPreference("features.showBadge");
  const { declarations } = useFeatureDeclarations({ refresh: false });
  const { explored } = useExploredFeatures();
  const baseline = useNewBaseline({ panelSession: false });
  const count = useMemo(
    () =>
      newUnexploredCount(toFeatureRows(declarations ?? [], explored, baseline)),
    [baseline, declarations, explored],
  );
  if (showBadge === false || count === 0) return null;
  return { count, tone: "neutral", label: featureBadgeLabel(count, language) };
}

export function visitedPlaces(
  context: PultContext,
  tabs: ExperimentalPanelTabs,
): ExploredPlace[] {
  const places: ExploredPlace[] = [];
  const panel = context.experimental_pluginPanel;
  if (panel !== null) {
    places.push({ kind: "panel", pluginId: panel.pluginId, path: panel.path });
  }
  if (context.experimental_settingsSection !== null) {
    places.push({
      kind: "settings",
      section: context.experimental_settingsSection,
    });
  }
  if (tabs.open && tabs.selectedKey !== null) {
    const selected = tabs.tabs.find((tab) => tab.key === tabs.selectedKey);
    if (selected?.detail.kind === "plugin") {
      places.push({
        kind: "tab",
        pluginId: selected.detail.pluginId,
        tabId: selected.detail.tab.id,
      });
    }
  }
  return places;
}

export function FeatureWatcher() {
  const sdk = useSdk();
  const pluginId = usePluginId();
  const context = usePultContext();
  const tabs = usePanelTabs();
  const { declarations } = useFeatureDeclarations({ refresh: false });
  const { explored, setExplored } = useExploredFeatures();
  const panel = context.experimental_pluginPanel;
  const onFeaturesPanel =
    panel !== null &&
    panel.pluginId === pluginId &&
    panel.path === FEATURES_PANEL_PATH;
  const wasOnPanel = useRef(false);

  useEffect(() => {
    if (onFeaturesPanel && !wasOnPanel.current) {
      void recordPanelOpened(sdk).catch(() => {});
    }
    wasOnPanel.current = onFeaturesPanel;
  }, [onFeaturesPanel, sdk]);

  const places = useMemo(() => visitedPlaces(context, tabs), [context, tabs]);
  const toMark = useMemo(
    () => featuresExploredAt(declarations ?? [], places, explored),
    [declarations, explored, places],
  );
  useEffect(() => {
    for (const id of toMark) setExplored(id, true);
  }, [setExplored, toMark]);

  return null;
}
