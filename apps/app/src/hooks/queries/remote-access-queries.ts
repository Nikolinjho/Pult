import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { sdk } from "@/lib/sdk";
import { useSystemRealtimeSubscription } from "@/hooks/useRealtimeSubscription";
import { remoteAccessQueryKey } from "@/hooks/queries/query-keys";
import {
  applyRemoteAccessMutationResult,
  refreshRemoteAccessQueries,
} from "@/hooks/cache-owners/remote-access-cache-owner";

interface RemoteAccessQueryOptions {
  enabled?: boolean;
}

const sharedOptions = {
  retry: false,
  staleTime: 10_000,
} satisfies Partial<UseQueryOptions>;

export function useRemoteAccessStatus(options?: RemoteAccessQueryOptions) {
  const enabled = options?.enabled ?? true;
  useSystemRealtimeSubscription({ enabled });
  return useQuery({
    ...sharedOptions,
    queryKey: remoteAccessQueryKey("status"),
    queryFn: ({ signal }) => sdk.remoteAccess.status({ signal }),
    enabled,
  });
}

export function useRemoteAccessDevices(options?: RemoteAccessQueryOptions) {
  const enabled = options?.enabled ?? true;
  useSystemRealtimeSubscription({ enabled });
  return useQuery({
    ...sharedOptions,
    queryKey: remoteAccessQueryKey("devices"),
    queryFn: ({ signal }) => sdk.remoteAccess.devices({ signal }),
    enabled,
  });
}

export function useRemoteAccessPasskeys(options?: RemoteAccessQueryOptions) {
  const enabled = options?.enabled ?? true;
  return useQuery({
    ...sharedOptions,
    queryKey: remoteAccessQueryKey("passkeys"),
    queryFn: ({ signal }) => sdk.remoteAccess.passkeys({ signal }),
    enabled,
  });
}

export function useRemoteAccessAudit(options?: RemoteAccessQueryOptions) {
  const enabled = options?.enabled ?? true;
  return useQuery({
    ...sharedOptions,
    queryKey: remoteAccessQueryKey("audit"),
    queryFn: ({ signal }) => sdk.remoteAccess.audit({ signal, limit: 20 }),
    enabled,
  });
}

export function useRemoteAccessMutation<Input>(
  run: (input: Input) => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => applyRemoteAccessMutationResult(queryClient, result),
    onSettled: () => refreshRemoteAccessQueries(queryClient),
  });
}
