import { useQuery } from "@tanstack/react-query";
import { useThreadDetailRealtimeSubscription } from "@/hooks/useRealtimeSubscription";
import { sdk } from "@/lib/sdk";
import { threadFileStepsQueryKey } from "./query-keys";
import { REALTIME_OWNED_MOUNT_BASELINE_QUERY_POLICY } from "./query-policies";

export function useThreadFileSteps(threadId: string) {
  useThreadDetailRealtimeSubscription(threadId);
  return useQuery({
    queryKey: threadFileStepsQueryKey(threadId),
    queryFn: ({ signal }) =>
      sdk.threads.experimental_fileSteps({ threadId, signal }),
    ...REALTIME_OWNED_MOUNT_BASELINE_QUERY_POLICY,
  });
}
