import { useId, type ReactNode } from "react";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { useTranslate } from "@/lib/i18n";

export type ThreadContextCompactionStatus =
  "ready" | "busy" | "waiting-for-machine" | "compacting" | "unsupported";

export interface ThreadContextCompaction {
  status: ThreadContextCompactionStatus;
  error: string | null;
  onCompact: () => void;
}

const STATUS_TEXT: Record<ThreadContextCompactionStatus, string> = {
  ready:
    "Replaces the older history with a summary to free up context. Messages stay in the thread.",
  busy: "You can compact the history when the agent finishes.",
  "waiting-for-machine":
    "You can compact the history when the machine reconnects.",
  compacting:
    "Compacting the history. New messages wait in the queue until it finishes.",
  unsupported: "This provider can't compact the history on request.",
};

export function ThreadContextCompactionControl({
  status,
  error,
  onCompact,
  trailing,
}: ThreadContextCompaction & { trailing: ReactNode }) {
  const t = useTranslate();
  const textId = useId();
  const compacting = status === "compacting";
  const blocked = status !== "ready";
  const visibleError = blocked ? null : error;
  return (
    <div className="mt-3">
      <p
        id={textId}
        role="status"
        className={cn(
          "text-xs max-md:pointer-coarse:text-sm",
          visibleError ? "text-destructive-text" : "text-muted-foreground",
        )}
      >
        {t(visibleError ?? STATUS_TEXT[status])}
      </p>
      <div className="mt-2 flex items-center justify-between gap-3">
        {status === "unsupported" ? null : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-disabled={blocked}
            aria-describedby={textId}
            className={cn(
              "max-md:pointer-coarse:h-11 max-md:pointer-coarse:text-sm",
              blocked && "cursor-not-allowed opacity-50 hover:bg-secondary",
            )}
            onClick={() => {
              if (!blocked) onCompact();
            }}
          >
            <Icon
              name={compacting ? "Spinner" : "CircleArrowShrink"}
              className={compacting ? "motion-safe:animate-spin" : undefined}
              aria-hidden
            />
            {t(compacting ? "Compacting…" : "Compact")}
          </Button>
        )}
        {trailing}
      </div>
    </div>
  );
}
