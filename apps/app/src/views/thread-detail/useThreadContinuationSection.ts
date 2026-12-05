import { useMemo } from "react";
import type { Thread } from "@pult/domain";
import { useThreads } from "@/hooks/queries/thread-queries";
import { useSystemProviderInfo } from "@/hooks/queries/system-queries";
import { getThreadRoutePath } from "@/lib/route-paths";
import { getThreadDisplayTitle } from "@/lib/thread-title";

export interface ThreadContinuationSection {
  threadId: string;
  threadTitle: string;
  providerName: string;
  href: string;
  count: number;
}

type ContinuationSource = Pick<Thread, "id" | "projectId">;

export function latestThreadContinuation<
  T extends Pick<Thread, "createdAt" | "id">,
>(continuations: readonly T[]): T | null {
  let latest: T | null = null;
  for (const continuation of continuations) {
    if (
      latest === null ||
      continuation.createdAt > latest.createdAt ||
      (continuation.createdAt === latest.createdAt &&
        continuation.id > latest.id)
    ) {
      latest = continuation;
    }
  }
  return latest;
}

export function useThreadContinuationSection(
  thread: ContinuationSource,
  enabled: boolean,
): ThreadContinuationSection | null {
  const continuationsQuery = useThreads(
    {
      projectId: thread.projectId,
      sourceThreadId: thread.id,
      originKind: "handoff",
      archived: false,
    },
    { enabled },
  );
  const latest = latestThreadContinuation(continuationsQuery.data ?? []);
  const providerInfo = useSystemProviderInfo({
    enabled: enabled && latest !== null,
    ...(latest === null ? {} : { providerId: latest.providerId }),
  });
  const count = continuationsQuery.data?.length ?? 0;
  const providerName = providerInfo?.displayName ?? latest?.providerId ?? null;
  return useMemo(() => {
    if (!enabled || latest === null || providerName === null) return null;
    return {
      threadId: latest.id,
      threadTitle: getThreadDisplayTitle(latest),
      providerName,
      href: getThreadRoutePath({
        projectId: latest.projectId,
        threadId: latest.id,
      }),
      count,
    };
  }, [count, enabled, latest, providerName]);
}
