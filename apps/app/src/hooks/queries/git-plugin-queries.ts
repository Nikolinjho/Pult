import { GIT_PLUGIN_ID } from "@pult/domain";
import {
  formatWorkspaceCheckoutDisplay,
  type WorkspaceCheckoutDisplay,
} from "@pult/shared-ui/lib/workspace-checkout-display";
import { gitRpcContract } from "pult-plugin-pult--git/rpc-contract";
import {
  createGitStatusHook,
  type GitStatusKeyedQuery,
} from "pult-plugin-pult--git/status-state";
import {
  usePluginFrontendRegistered,
  usePluginFrontendSettled,
} from "@/lib/plugin-slots";
import { experimental_useRpcKeyedQuery as useRpcKeyedQuery } from "@/lib/plugin-sdk-hooks";

const useGitStatusQuery: GitStatusKeyedQuery = (args) => {
  const gitPluginSettled = usePluginFrontendSettled(GIT_PLUGIN_ID);
  const gitPluginRegistered = usePluginFrontendRegistered(GIT_PLUGIN_ID);
  const gitPluginOff = gitPluginSettled && !gitPluginRegistered;
  return useRpcKeyedQuery({
    pluginId: GIT_PLUGIN_ID,
    contract: gitRpcContract,
    method: "status",
    keys: gitPluginOff ? [] : args.keys,
    enabled: args.enabled && !gitPluginOff,
  });
};

const useGitWorkspaceStatus = createGitStatusHook(useGitStatusQuery);

export function useEnvironmentCheckoutDisplay(
  environmentId: string | null,
): WorkspaceCheckoutDisplay | undefined {
  const workspace = useGitWorkspaceStatus(environmentId).workspace;
  return workspace === undefined
    ? undefined
    : formatWorkspaceCheckoutDisplay({ checkout: workspace.checkout });
}
