import type {
  SystemExecutionOptionsQuery,
  SystemExecutionOptionsResponse,
} from "@pult/server-contract";
import type { PultSdkTransport } from "../transport.js";

export interface CreateSdkAreaArgs {
  transport: PultSdkTransport;
}

type SignalRequestOptions = { init: { signal: AbortSignal } };

export function signalRequestArgs(
  signal: AbortSignal | undefined,
): [] | [SignalRequestOptions] {
  return signal === undefined ? [] : [{ init: { signal } }];
}

export async function readExecutionOptions(
  transport: PultSdkTransport,
  input: Omit<SystemExecutionOptionsQuery, "preferCached"> & {
    preferCached?: boolean;
    signal?: AbortSignal;
  },
): Promise<SystemExecutionOptionsResponse> {
  return transport.readJson(
    transport.api.v1.system["execution-options"].$get(
      {
        query: {
          environmentId: input.environmentId,
          hostId: input.hostId,
          projectId: input.projectId,
          providerId: input.providerId,
          selectedModel: input.selectedModel,
          preferCached:
            input.preferCached === undefined
              ? undefined
              : input.preferCached
                ? "true"
                : "false",
        },
      },
      ...signalRequestArgs(input.signal),
    ),
  );
}
