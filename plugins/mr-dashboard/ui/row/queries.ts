import { useMemo } from "react";
import { toast } from "sonner";
import {
  experimental_useRpcKeyedQuery as useRpcKeyedQuery,
  experimental_useRpcMutation as useRpcMutation,
  experimental_useRpcQuery as useRpcQuery,
  usePultNavigate,
} from "@pult/plugin-sdk/app";
import {
  mrDashboardRpcContract,
  type MergeRequest,
  type WatchState,
} from "../../contract";
import { MR_DASHBOARD_PANEL_PATH } from "../../read-contract";
import { mergeRequestSubPath } from "../dashboard-route";
import { useRefetchOnShowAndFocus } from "./refetch-on-show";

export function useShowOnThreadRows(): boolean {
  const query = useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "settings",
    input: null,
  });
  return query.data?.display.showOnThreadRows === true;
}

export interface EnvironmentMergeRequestState {
  isLoading: boolean;
  mergeRequest: MergeRequest | null;
}

export function useEnvironmentMergeRequest(
  environmentId: string | null,
): EnvironmentMergeRequestState {
  const keys = useMemo(
    () => (environmentId === null ? [] : [environmentId]),
    [environmentId],
  );
  const query = useRpcKeyedQuery({
    contract: mrDashboardRpcContract,
    method: "environmentMergeRequests",
    keys,
    enabled: environmentId !== null,
  });
  const row = environmentId === null ? undefined : query.data?.[environmentId];
  useRefetchOnShowAndFocus({
    shown: environmentId,
    loaded: row !== undefined,
    refetch: query.refetch,
  });
  return {
    isLoading:
      environmentId !== null && query.error === null && row === undefined,
    mergeRequest: row?.outcome === "available" ? row.mergeRequest : null,
  };
}

export interface MergeRequestWatch {
  state: WatchState | null;
  isPending: boolean;
  toggle(): void;
}

export function useMergeRequestWatch(
  key: string | null,
  threadId: string,
): MergeRequestWatch {
  const keys = useMemo(() => (key === null ? [] : [key]), [key]);
  const query = useRpcKeyedQuery({
    contract: mrDashboardRpcContract,
    method: "watchStates",
    keys,
    enabled: key !== null,
  });
  const setWatch = useRpcMutation({
    contract: mrDashboardRpcContract,
    method: "setWatch",
  });
  const state = key === null ? null : (query.data?.[key] ?? null);
  return {
    state,
    isPending: setWatch.isPending,
    toggle() {
      if (key === null || state === null) return;
      const watching = !state.watching;
      setWatch
        .mutate({ key, watching, threadId: watching ? threadId : null })
        .catch((error: unknown) => {
          toast.error(
            watching
              ? "Couldn't watch the merge request"
              : "Couldn't stop watching the merge request",
            {
              description:
                error instanceof Error && error.message.trim().length > 0
                  ? error.message.trim()
                  : undefined,
            },
          );
        });
    },
  };
}

export function useOpenInDashboard(): (key: string) => void {
  const navigate = usePultNavigate();
  return (key) =>
    navigate.toPluginPanel(MR_DASHBOARD_PANEL_PATH, {
      subPath: mergeRequestSubPath(key),
    });
}
