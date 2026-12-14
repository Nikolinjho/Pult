import { useCallback, useSyncExternalStore } from "react";
import type { InternalDoNotUseThreadDiffSelection } from "@pult/plugin-sdk/app";
import {
  EMPTY_THREAD_DIFF_SELECTION,
  createThreadDiffSelectionStore,
} from "@pult/plugin-sdk/internal/thread-diff-selection";

const store = createThreadDiffSelectionStore(() =>
  typeof window === "undefined" ? null : window.localStorage,
);

export function usePluginThreadDiffSelection(
  threadId: string,
): InternalDoNotUseThreadDiffSelection {
  const read = useCallback(() => store.get(threadId), [threadId]);
  return useSyncExternalStore(
    store.subscribe,
    read,
    () => EMPTY_THREAD_DIFF_SELECTION,
  );
}

export function selectPluginThreadDiff(
  threadId: string,
  selection: InternalDoNotUseThreadDiffSelection,
): void {
  store.set(threadId, selection);
}
