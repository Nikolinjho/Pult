import { useCallback, useMemo } from "react";
import {
  experimental_useRpcMutation as useRpcMutation,
  experimental_useRpcQuery as useRpcQuery,
  internal_DO_NOT_USE_selectThreadDiff as selectThreadDiff,
  internal_DO_NOT_USE_useThreadDiffSelection as useThreadDiffSelection,
  type InternalDoNotUseThreadDiffSelection as ThreadDiffSelection,
} from "@pult/plugin-sdk/app";
import { areHostPathsEqual } from "@pult/domain";
import {
  internal_DO_NOT_USE_mergeRequestDiffContract as mergeRequestDiffContract,
  type InternalDoNotUseThreadMergeRequest as ThreadMergeRequest,
} from "@pult/plugin-sdk";
import { gitRpcContract } from "../rpc-contract.js";

const NO_MERGE_REQUESTS: readonly ThreadMergeRequest[] = [];

export interface ThreadMergeRequests {
  providerId: string | null;
  mergeRequests: readonly ThreadMergeRequest[];
}

export function useMergeRequestProviderId(enabled: boolean): string | null {
  const query = useRpcQuery({
    contract: gitRpcContract,
    method: "mergeRequestDiffProviders",
    input: {},
    enabled,
  });
  return query.data?.pluginIds[0] ?? null;
}

export function useThreadMergeRequests(
  threadId: string,
  enabled = true,
): ThreadMergeRequests {
  const providerId = useMergeRequestProviderId(enabled);
  const query = useRpcQuery({
    contract: mergeRequestDiffContract,
    pluginId: providerId ?? undefined,
    method: "internal_DO_NOT_USE_threadMergeRequests",
    input: { threadId },
    enabled: enabled && providerId !== null,
  });
  return {
    providerId,
    mergeRequests: query.data?.mergeRequests ?? NO_MERGE_REQUESTS,
  };
}

function inRepository(
  mergeRequest: ThreadMergeRequest,
  repositoryPath: string | null,
): boolean {
  if (repositoryPath === null) return true;
  return (
    mergeRequest.repositoryPath !== null &&
    areHostPathsEqual(mergeRequest.repositoryPath, repositoryPath)
  );
}

export function mergeRequestsOfRepository(
  mergeRequests: readonly ThreadMergeRequest[],
  repositoryPath: string | null,
): ThreadMergeRequest[] {
  return mergeRequests.filter((entry) => inRepository(entry, repositoryPath));
}

export function resolveSelectedMergeRequest(
  mergeRequests: readonly ThreadMergeRequest[],
  repositoryPath: string | null,
  selectedKey: string | null,
): ThreadMergeRequest | null {
  const selected =
    selectedKey === null
      ? undefined
      : mergeRequests.find((entry) => entry.key === selectedKey);
  if (
    selected !== undefined &&
    (selected.repositoryPath === null || inRepository(selected, repositoryPath))
  ) {
    return selected;
  }
  return mergeRequestsOfRepository(mergeRequests, repositoryPath)[0] ?? null;
}

export function selectionForMergeRequest(
  mergeRequest: ThreadMergeRequest,
  current: ThreadDiffSelection,
  view: ThreadDiffSelection["view"],
): ThreadDiffSelection {
  return {
    repositoryPath: mergeRequest.repositoryPath ?? current.repositoryPath,
    mergeRequestKey: mergeRequest.key,
    view,
  };
}

export interface SelectedMergeRequest {
  providerId: string | null;
  mergeRequests: readonly ThreadMergeRequest[];
  mergeRequest: ThreadMergeRequest | null;
  view: ThreadDiffSelection["view"] | "auto";
  selectMergeRequest(
    mergeRequest: ThreadMergeRequest,
    view?: ThreadDiffSelection["view"],
  ): void;
  setView(view: ThreadDiffSelection["view"]): void;
}

export function useSelectedMergeRequest(
  threadId: string,
  repositoryPath: string | null,
  enabled = true,
): SelectedMergeRequest {
  const { providerId, mergeRequests } = useThreadMergeRequests(
    threadId,
    enabled,
  );
  const selection = useThreadDiffSelection(threadId);
  const mergeRequest = useMemo(
    () =>
      resolveSelectedMergeRequest(
        mergeRequests,
        repositoryPath,
        selection.mergeRequestKey,
      ),
    [mergeRequests, repositoryPath, selection.mergeRequestKey],
  );
  const selectMergeRequest = useCallback(
    (entry: ThreadMergeRequest, view?: ThreadDiffSelection["view"]) =>
      selectThreadDiff(
        threadId,
        selectionForMergeRequest(entry, selection, view ?? selection.view),
      ),
    [selection, threadId],
  );
  const setView = useCallback(
    (view: ThreadDiffSelection["view"]) =>
      selectThreadDiff(threadId, {
        ...selection,
        mergeRequestKey: mergeRequest?.key ?? selection.mergeRequestKey,
        view,
      }),
    [mergeRequest, selection, threadId],
  );
  return {
    providerId,
    mergeRequests,
    mergeRequest,
    view:
      mergeRequest === null
        ? "local"
        : mergeRequest.isInherited && selection.mergeRequestKey === null
          ? "auto"
          : selection.view,
    selectMergeRequest,
    setView,
  };
}

export function useMergeRequestDiff(
  providerId: string | null,
  key: string | null,
  enabled: boolean,
) {
  return useRpcQuery({
    contract: mergeRequestDiffContract,
    pluginId: providerId ?? undefined,
    method: "internal_DO_NOT_USE_mergeRequestDiff",
    input: { key: key ?? "" },
    enabled: enabled && providerId !== null && key !== null,
  });
}

export function useSetMergeRequestViewed(providerId: string | null) {
  return useRpcMutation({
    contract: mergeRequestDiffContract,
    pluginId: providerId ?? undefined,
    method: "internal_DO_NOT_USE_setMergeRequestDiffViewed",
  });
}
