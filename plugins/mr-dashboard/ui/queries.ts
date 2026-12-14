import {
  experimental_useRpcKeyedQuery as useRpcKeyedQuery,
  experimental_useRpcMutation as useRpcMutation,
  experimental_useRpcQuery as useRpcQuery,
} from "@pult/plugin-sdk/app";
import {
  mrDashboardRpcContract,
  type MergeRequestRelationFilter,
  type MergeRequestSort,
  type MergeRequestThreadLink,
  type NeedsMeSummary,
  type ViewedProgress,
  type WatchState,
} from "../contract";

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useSettingsView() {
  return useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "settings",
    input: null,
  });
}

export function useDashboard(input: {
  relation: MergeRequestRelationFilter;
  applicationIds: string[] | null;
  sort: MergeRequestSort;
  includeHiddenMerged?: boolean;
}) {
  return useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "dashboard",
    input,
  });
}

export function useNeedsMe(): NeedsMeSummary | null {
  const query = useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "needsMeCount",
    input: null,
  });
  return query.data ?? null;
}

export function useMrDashboardMutation<
  Method extends keyof typeof mrDashboardRpcContract & string,
>(method: Method) {
  return useRpcMutation({ contract: mrDashboardRpcContract, method });
}

export function useMergeRequestDetail(key: string | null) {
  return useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "mergeRequest",
    input: { key: key ?? "" },
    enabled: key !== null,
  });
}

export function useMergeRequestActivity(key: string) {
  return useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "activity",
    input: { key, filter: "all" },
  });
}

export function useJobTrace(key: string, jobId: number) {
  return useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "jobTrace",
    input: { key, jobId },
  });
}

export function useDiscussionDiff(
  input: { key: string; environmentId: string; path: string } | null,
) {
  return useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "discussionDiff",
    input: input ?? { key: "", environmentId: "", path: "" },
    enabled: input !== null,
  });
}

export function useWatchState(key: string | null): WatchState | null {
  const query = useRpcKeyedQuery({
    contract: mrDashboardRpcContract,
    method: "watchStates",
    keys: key === null ? [] : [key],
  });
  return key === null ? null : (query.data?.[key] ?? null);
}

export function useWatchStates(
  keys: readonly string[],
): Record<string, WatchState> {
  const query = useRpcKeyedQuery({
    contract: mrDashboardRpcContract,
    method: "watchStates",
    keys,
    enabled: keys.length > 0,
  });
  return query.data ?? {};
}

export function useThreadLink(key: string | null): {
  link: MergeRequestThreadLink | null;
  isLoading: boolean;
} {
  const query = useRpcKeyedQuery({
    contract: mrDashboardRpcContract,
    method: "mergeRequestThreads",
    keys: key === null ? [] : [key],
  });
  return {
    link: key === null ? null : (query.data?.[key] ?? null),
    isLoading: query.isLoading,
  };
}

export function useChanges(key: string) {
  return useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "changes",
    input: { key },
  });
}

export function useViewedProgress(
  keys: readonly string[],
): Record<string, ViewedProgress | null> {
  const query = useRpcKeyedQuery({
    contract: mrDashboardRpcContract,
    method: "viewedProgress",
    keys,
    enabled: keys.length > 0,
  });
  return query.data ?? {};
}

export function useGuide(key: string) {
  return useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "guide",
    input: { key },
  });
}
