import { useCallback, useMemo } from "react";
import {
  experimental_useAppPanel as useAppPanel,
  experimental_useRpcQuery as useRpcQuery,
  internal_DO_NOT_USE_selectThreadDiff as selectThreadDiff,
  internal_DO_NOT_USE_useThreadDiffSelection as useThreadDiffSelection,
  type ExperimentalPanelController,
  type InternalDoNotUseThreadDiffSelection as ThreadDiffSelection,
} from "@pult/plugin-sdk/app";
import {
  mrDashboardRpcContract,
  type ThreadMergeRequestEntry,
} from "../../contract";
import { useRefetchOnShowAndFocus } from "./refetch-on-show";

const GIT_PLUGIN_ID = "pult--git";
const GIT_DIFF_TAB_ID = "diff";
const NO_ENTRIES: readonly ThreadMergeRequestEntry[] = [];

export function resolveSelectedEntry(
  entries: readonly ThreadMergeRequestEntry[],
  selection: Pick<ThreadDiffSelection, "repositoryPath" | "mergeRequestKey">,
): ThreadMergeRequestEntry | null {
  const byKey = entries.find(
    (entry) => entry.mergeRequest.key === selection.mergeRequestKey,
  );
  if (byKey !== undefined) return byKey;
  if (selection.repositoryPath !== null)
    return (
      entries.find((entry) => entry.repositoryPath === selection.repositoryPath) ??
      null
    );
  return entries[0] ?? null;
}

export function selectionForEntry(
  entry: ThreadMergeRequestEntry,
  current: ThreadDiffSelection,
  view: ThreadDiffSelection["view"],
): ThreadDiffSelection {
  return {
    repositoryPath: entry.repositoryPath ?? current.repositoryPath,
    mergeRequestKey: entry.mergeRequest.key,
    view,
  };
}

export function openGitDiffTab(panel: ExperimentalPanelController): boolean {
  const tab = panel
    .getTabs()
    .tabs.find(
      (entry) =>
        entry.detail.kind === "plugin" &&
        entry.detail.pluginId === GIT_PLUGIN_ID &&
        entry.detail.tab.id === GIT_DIFF_TAB_ID,
    );
  return tab === undefined ? false : panel.selectTab(tab.key);
}

export interface ThreadMergeRequestSelection {
  isLoading: boolean;
  entries: readonly ThreadMergeRequestEntry[];
  selected: ThreadMergeRequestEntry | null;
  select(entry: ThreadMergeRequestEntry): void;
  openDiff(entry: ThreadMergeRequestEntry): void;
}

export function useThreadMergeRequestEntries(threadId: string | null) {
  const query = useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "threadMergeRequests",
    input: { threadId: threadId ?? "" },
    enabled: threadId !== null,
  });
  useRefetchOnShowAndFocus({
    shown: threadId,
    loaded: query.data !== undefined,
    refetch: query.refetch,
  });
  return {
    isLoading: threadId !== null && query.data === undefined && query.error === null,
    entries: query.data?.mergeRequests ?? NO_ENTRIES,
  };
}

export function useThreadMergeRequestSelection(
  threadId: string | null,
): ThreadMergeRequestSelection {
  const { isLoading, entries } = useThreadMergeRequestEntries(threadId);
  const selection = useThreadDiffSelection(threadId ?? "");
  const panel = useAppPanel();
  const selected = useMemo(
    () => resolveSelectedEntry(entries, selection),
    [entries, selection],
  );
  const select = useCallback(
    (entry: ThreadMergeRequestEntry) => {
      if (threadId === null) return;
      selectThreadDiff(
        threadId,
        selectionForEntry(entry, selection, selection.view),
      );
    },
    [selection, threadId],
  );
  const openDiff = useCallback(
    (entry: ThreadMergeRequestEntry) => {
      if (threadId === null) return;
      selectThreadDiff(
        threadId,
        selectionForEntry(entry, selection, "merge_request"),
      );
      openGitDiffTab(panel);
    },
    [panel, selection, threadId],
  );
  return { isLoading, entries, selected, select, openDiff };
}
