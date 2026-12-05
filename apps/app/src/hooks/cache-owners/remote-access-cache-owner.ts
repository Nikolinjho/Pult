import type { QueryClient } from "@tanstack/react-query";
import type { RemoteAccessStatus } from "@pult/server-contract";
import {
  remoteAccessQueryKey,
  remoteAccessQueryKeyPrefix,
} from "@/hooks/queries/query-keys";

function isRemoteAccessStatus(value: unknown): value is RemoteAccessStatus {
  return (
    typeof value === "object" &&
    value !== null &&
    "gateId" in value &&
    "signInConfigured" in value
  );
}

export function applyRemoteAccessMutationResult(
  queryClient: QueryClient,
  result: unknown,
): void {
  if (isRemoteAccessStatus(result)) {
    queryClient.setQueryData(remoteAccessQueryKey("status"), result);
  }
}

export function refreshRemoteAccessQueries(
  queryClient: QueryClient,
): Promise<void> {
  return queryClient.invalidateQueries({
    queryKey: remoteAccessQueryKeyPrefix(),
  });
}
