import { useSyncExternalStore } from "react";
import { experimental_useThreadBulkActions } from "@pult/plugin-sdk/app";
import { SIDEBAR_CONTROL_PRIMARY_BUTTON_CLASS } from "@/components/ui/sidebar-row-classes";
import { ThreadRowQuickActions } from "../rows/ThreadRowQuickActions.js";
import { SidebarControlButton } from "../rows/SidebarRowControls.js";
import {
  useSelectionTargets,
  useThreadSelectionStore,
} from "./threadSelection.js";

export const SELECTION_BAR_ACTION_KEYS = [
  "pult--core/read",
  "pult--core/snooze",
  "thread-list/move",
  "pult--core/archive",
  "pult--core/delete",
] as const;

export function describeSelection(count: number): string {
  if (count === 0) return "Select threads";
  return count === 1 ? "1 thread selected" : `${count} threads selected`;
}

export function ThreadSelectionBar() {
  const store = useThreadSelectionStore();
  const active = useSyncExternalStore(store.subscribe, store.isActive);
  if (!active) return null;
  return <ThreadSelectionBarContent />;
}

function ThreadSelectionBarContent() {
  const store = useThreadSelectionStore();
  const targets = useSelectionTargets();
  const entries = experimental_useThreadBulkActions(targets, {
    keys: SELECTION_BAR_ACTION_KEYS,
  });
  return (
    <div
      data-sidebar-selection-bar=""
      role="toolbar"
      aria-label="Selected threads"
      className="mx-2 mb-2 flex shrink-0 flex-col gap-1 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <div className="flex min-w-0 items-center gap-1 pl-2">
        <span
          aria-live="polite"
          className="min-w-0 flex-1 truncate text-xs text-muted-foreground tabular-nums"
        >
          {describeSelection(targets.length)}
        </span>
        <SidebarControlButton
          label="Done selecting"
          icon="X"
          onClick={() => {
            store.stopSelecting();
            store.restoreActiveThreadFocus();
          }}
        />
      </div>
      {targets.length === 0 ? (
        <p className="px-2 pb-1 text-xs text-muted-foreground">
          Click threads to select them. Shift-click selects a range.
        </p>
      ) : (
        <div className="flex items-center gap-0.5">
          <ThreadRowQuickActions
            entries={entries}
            className={SIDEBAR_CONTROL_PRIMARY_BUTTON_CLASS}
            side="top"
          />
        </div>
      )}
    </div>
  );
}
