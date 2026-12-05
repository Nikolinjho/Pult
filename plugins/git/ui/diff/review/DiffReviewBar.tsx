import { useMemo, useState } from "react";
import { toast } from "sonner";
import { usePultContext, usePultNavigate, useSdk } from "@pult/plugin-sdk/app";
import { Button } from "@pult/shared-ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { Icon } from "@pult/shared-ui/icon";
import { formatReviewMessage } from "./review-comments-format.js";
import {
  isSubmittableReviewComment,
  removeReviewComments,
  restoreReviewComments,
  useReviewComments,
  type DiffReviewComment,
} from "./review-comments-store.js";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function commentIds(comments: readonly DiffReviewComment[]): Set<string> {
  return new Set(comments.map((comment) => comment.id));
}

export function formatReviewCount(count: number): string {
  return count === 1 ? "1 comment" : `${count} comments`;
}

export function DiffReviewBar({
  threadId,
  environmentId,
}: {
  threadId: string;
  environmentId: string;
}) {
  const sdk = useSdk();
  const navigate = usePultNavigate();
  const { projectId } = usePultContext();
  const comments = useReviewComments(threadId);
  const ready = useMemo(
    () => comments.filter(isSubmittableReviewComment),
    [comments],
  );
  const [isSending, setIsSending] = useState(false);
  if (comments.length === 0) return null;

  const sendToThread = async () => {
    if (ready.length === 0 || isSending) return;
    setIsSending(true);
    try {
      const result = await sdk.threads.send({
        threadId,
        mode: "queue-if-active",
        input: [
          { type: "text", text: formatReviewMessage(ready), mentions: [] },
        ],
      });
      removeReviewComments(threadId, commentIds(ready));
      toast.success(
        result.delivery === "queued"
          ? `Queued ${formatReviewCount(ready.length)}`
          : `Sent ${formatReviewCount(ready.length)}`,
      );
    } catch (error) {
      toast.error("Couldn't send review comments", {
        description: errorMessage(error),
      });
    } finally {
      setIsSending(false);
    }
  };

  const sendToNewThread = () => {
    if (ready.length === 0) return;
    const sent = [...ready];
    navigate.toCompose({
      ...(projectId === null ? {} : { projectId }),
      environmentId,
      initialPrompt: formatReviewMessage(sent),
      focusPrompt: true,
    });
    removeReviewComments(threadId, commentIds(sent));
    toast(`Moved ${formatReviewCount(sent.length)} to a new thread`, {
      action: {
        label: "Undo",
        onClick: () => restoreReviewComments(threadId, sent),
      },
    });
  };

  const discardAll = () => {
    const discarded = [...comments];
    removeReviewComments(threadId, commentIds(discarded));
    toast(`Discarded ${formatReviewCount(discarded.length)}`, {
      action: {
        label: "Undo",
        onClick: () => restoreReviewComments(threadId, discarded),
      },
    });
  };

  return (
    <div
      className="flex shrink-0 items-center gap-2 border-t border-border bg-background px-3 py-2 text-xs"
      role="region"
      aria-label="Review comments"
    >
      <Icon
        name="MessageSquare"
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <span className="min-w-0 truncate text-muted-foreground">
        {formatReviewCount(ready.length)}
      </span>
      <div className="ml-auto flex items-center">
        <Button
          type="button"
          size="sm"
          className="h-7 rounded-r-none px-2.5"
          disabled={ready.length === 0 || isSending}
          onClick={() => void sendToThread()}
        >
          {isSending ? "Sending…" : "Send to thread"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="sm"
              className="h-7 rounded-l-none border-l border-background/20 px-1.5"
              aria-label="More review actions"
              disabled={isSending}
            >
              <Icon name="ChevronDown" className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top">
            <DropdownMenuItem
              disabled={ready.length === 0}
              onSelect={sendToNewThread}
            >
              Send to new thread
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={discardAll}>
              Discard all comments
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
