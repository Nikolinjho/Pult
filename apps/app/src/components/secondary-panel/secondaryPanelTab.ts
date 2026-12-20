import type { ReactNode } from "react";
import type { SplitSide } from "@/lib/split-layout";
import type { SecondaryFileFixedPanelTab } from "@/lib/fixed-panel-tabs-state";

export const PANEL_TAB_DRAG_DISTANCE_PX = 8;

export const PANEL_TAB_SPLIT_SIDES = new Map<string, SplitSide>([
  ["ArrowLeft", "left"],
  ["ArrowRight", "right"],
  ["ArrowUp", "top"],
  ["ArrowDown", "bottom"],
]);

export const PANEL_TAB_SPLIT_KEYS = [...PANEL_TAB_SPLIT_SIDES.keys()].join(" ");

export interface SecondaryPanelTabReorderRequest {
  activeTabId: string;
  overTabId: string;
}

export type SecondaryPanelTabReorderHandler = (
  request: SecondaryPanelTabReorderRequest,
) => void;

export interface SecondaryPanelPaneRenderContext {
  isFocused: boolean;
  onFocusPane: () => void;
}

export interface SecondaryPanelRenderableTab {
  contentFillsRegion?: boolean;
  label: string;
  isHidden?: boolean;
  isPinned?: boolean;
  leadingVisual: ReactNode;
  onClose: () => void;
  onSelect: () => void;
  renderContent: (pane: SecondaryPanelPaneRenderContext) => ReactNode;
  statusLabel: string | null;
  tab: SecondaryFileFixedPanelTab;
}
