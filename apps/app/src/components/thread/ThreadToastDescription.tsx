import {
  ThreadTitle,
  useThreadTitleDisplayText,
} from "@/components/thread/ThreadTitleMentions";
import { formatChildThreadCount } from "@/lib/child-thread-copy";

interface ThreadToastDescriptionProps {
  threadCount: number;
  onOpenThread: (() => void) | null;
  threadTitle: string;
}

function formatChildThreadLabel(childThreadCount: number): string {
  return `and ${formatChildThreadCount(childThreadCount)}`;
}

export function ThreadToastDescription({
  threadCount,
  onOpenThread,
  threadTitle,
}: ThreadToastDescriptionProps) {
  const childThreadCount = threadCount - 1;
  const displayTitle = useThreadTitleDisplayText(threadTitle);

  return (
    <span className="flex min-w-0 items-baseline gap-1">
      {onOpenThread === null ? (
        <span className="min-w-0 flex-1" title={displayTitle}>
          <ThreadTitle title={threadTitle} />
        </span>
      ) : (
        <button
          type="button"
          className="min-w-0 flex-1 cursor-pointer rounded-sm text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          title={displayTitle}
          onClick={onOpenThread}
        >
          <ThreadTitle title={threadTitle} />
        </button>
      )}
      {childThreadCount > 0 ? (
        <>
          <span className="shrink-0" aria-hidden>
            +{childThreadCount}
          </span>
          <span className="sr-only">
            {` ${formatChildThreadLabel(childThreadCount)}`}
          </span>
        </>
      ) : null}
    </span>
  );
}
