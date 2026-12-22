import { useCallback, useEffect, useState } from "react";
import { canCompactBeforeSend } from "@pult/client-core";
import type { ThreadWithRuntime } from "@pult/domain";
import type {
  ThreadContextCompaction,
  ThreadContextCompactionStatus,
} from "@/components/thread/timeline/ThreadContextCompactionControl";
import type { ThreadCompactionActivity } from "@/components/thread/timeline/thread-compaction-activity";
import { useCompactThread } from "@/hooks/mutations/thread-runtime-mutations";
import { useProjectCommands } from "@/hooks/queries/project-queries";
import { asHttpError, getHttpErrorMessage } from "@/lib/http-error";
import { isHostDisconnectedError } from "@/lib/lifecycle-errors";
import { isNetworkTransportError } from "@/lib/mutation-errors";

interface UseThreadContextCompactionArgs {
  activity: ThreadCompactionActivity;
  isSending: boolean;
  thread: ThreadWithRuntime;
}

interface UseThreadContextCompactionResult {
  compaction: ThreadContextCompaction | null;
  isPending: boolean;
  onCardOpen: () => void;
}

function isUnsupportedError(error: Error | null): boolean {
  const httpError = asHttpError(error);
  return (
    httpError?.status === 409 &&
    (getHttpErrorMessage(httpError)?.includes(
      "does not support manual context compaction",
    ) ??
      false)
  );
}

export function describeCompactionError(
  error: Error | null,
  activity: ThreadCompactionActivity,
): string | null {
  if (error !== null) {
    if (isNetworkTransportError(error))
      return "Could not reach the server. Check that it is running and try again.";
    if (isHostDisconnectedError(error))
      return "The machine is offline. Reconnect it, then compact again.";
    return "Couldn't compact the history. Wait a few seconds and try again.";
  }
  return activity === "failed"
    ? "The last compaction failed. The history may be unchanged. Try again."
    : null;
}

export function useThreadContextCompaction({
  activity,
  isSending,
  thread,
}: UseThreadContextCompactionArgs): UseThreadContextCompactionResult {
  const [openedThreadId, setOpenedThreadId] = useState<string | null>(null);
  const commands = useProjectCommands(
    {
      projectId: thread.projectId,
      providerId: thread.providerId,
      environmentId: thread.environmentId,
      hostId: null,
    },
    { enabled: openedThreadId === thread.id },
  );
  const { compact, error, isPending, reset } = useCompactThread(thread.id);
  const displayStatus = thread.runtime.displayStatus;
  const settled = canCompactBeforeSend(displayStatus);
  useEffect(() => {
    if (!settled) reset();
  }, [reset, settled]);
  const onCardOpen = useCallback(
    () => setOpenedThreadId(thread.id),
    [thread.id],
  );

  const status = ((): ThreadContextCompactionStatus => {
    if (isUnsupportedError(error)) return "unsupported";
    if (isPending) return "compacting";
    if (displayStatus === "waiting-for-host") return "waiting-for-machine";
    if (activity === "running") return "compacting";
    return settled && !isSending ? "ready" : "busy";
  })();

  return {
    compaction: commands.data?.supportsManualCompaction
      ? {
          status,
          error: describeCompactionError(error, activity),
          onCompact: compact,
        }
      : null,
    isPending,
    onCardOpen,
  };
}
