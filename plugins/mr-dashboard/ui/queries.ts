import {
  experimental_useRpcMutation as useRpcMutation,
  experimental_useRpcQuery as useRpcQuery,
} from "@pult/plugin-sdk/app";
import {
  mrDashboardRpcContract,
  type MergeRequestRelationFilter,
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
  applicationId: string | null;
}) {
  return useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "dashboard",
    input,
  });
}

export function useNeedsMeCount(): number | null {
  const query = useRpcQuery({
    contract: mrDashboardRpcContract,
    method: "needsMeCount",
    input: null,
  });
  return query.data?.count ?? null;
}

export function useMrDashboardMutation<
  Method extends keyof typeof mrDashboardRpcContract & string,
>(method: Method) {
  return useRpcMutation({ contract: mrDashboardRpcContract, method });
}
