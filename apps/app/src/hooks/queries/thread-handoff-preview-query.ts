import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ThreadHandoffEnvironment } from "@pult/server-contract";
import { sdk } from "@/lib/sdk";
import { wsManager } from "@/lib/ws";
import { useThreadDetailRealtimeSubscription } from "@/hooks/useRealtimeSubscription";
import { REALTIME_OWNED_MOUNT_BASELINE_QUERY_POLICY } from "./query-policies";

export function useThreadHandoffPreview(
  sourceThreadId: string,
  environment: ThreadHandoffEnvironment,
) {
  useThreadDetailRealtimeSubscription(sourceThreadId);
  const query = useQuery({
    queryKey: ["threadHandoffPreview", sourceThreadId, environment],
    queryFn: ({ signal }) =>
      sdk.threads.experimental_previewHandoff({
        sourceThreadId,
        environment,
        signal,
      }),
    ...REALTIME_OWNED_MOUNT_BASELINE_QUERY_POLICY,
    gcTime: 0,
    retry: false,
    refetchOnReconnect: false,
  });
  const revision = query.data?.revision;
  const [outdated, setOutdated] = useState<string>();
  useEffect(() => {
    if (!revision) return;
    return wsManager.onChanged((message) => {
      if (message.entity !== "thread" || message.id !== sourceThreadId) return;
      const events = message.metadata?.eventTypes;
      if (
        message.changes.includes("history-rewritten") ||
        message.changes.includes("history-compacted") ||
        message.changes.includes("environment-changed") ||
        (message.changes.includes("events-appended") &&
          (!events ||
            events.includes("client/turn/requested") ||
            events.includes("client/turn/rejected") ||
            events.includes("item/completed") ||
            events.includes("turn/completed")))
      ) {
        setOutdated(revision);
      }
    });
  }, [sourceThreadId, revision]);

  return {
    data: query.data,
    loading: query.isFetching || query.isPending,
    error: query.isError,
    stale: revision !== undefined && outdated === revision,
    markStale: () => setOutdated(revision),
    refresh: () => {
      setOutdated(undefined);
      void query.refetch();
    },
  };
}
