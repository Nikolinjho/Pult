import { useMemo } from "react";
import { toast } from "sonner";
import { usePultContext, usePultNavigate } from "@pult/plugin-sdk/app";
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
} from "./review-comments-store.js";
import {
  formatReviewCount,
  reviewCommentIds,
  useSendReviewComments,
} from "./useSendReviewComments.js";

export function DiffReviewBar({
  threadId,
  environmentId,
}: {
  threadId: string;
  environmentId: string | null;
}) {
  const navigate = usePultNavigate();
  const { projectId } = usePultContext();
  const comments = useReviewComments(threadId);
  const ready = useMemo(
    () => comments.filter(isSubmittableReviewComment),
    [comments],
  );
  const { pending, send } = useSendReviewComments(threadId);
  const isSending = pending.size > 0;
  if (ready.length === 0) return null;

  const sendToNewThread = () => {
    if (ready.length === 0 || isSending) return;
    const sent = [...ready];
    navigate.toCompose({
      ...(projectId === null ? {} : { projectId }),
      ...(environmentId === null ? {} : { environmentId }),
      initialPrompt: formatReviewMessage(sent),
      focusPrompt: true,
    });
    removeReviewComments(threadId, reviewCommentIds(sent));
    toast(`Moved ${formatReviewCount(sent.length)} to a new thread`, {
      action: {
        label: "Undo",
        onClick: () => restoreReviewComments(threadId, sent),
      },
    });
  };

  const discardAll = () => {
    if (isSending) return;
    const discarded = [...comments];
    removeReviewComments(threadId, reviewCommentIds(discarded));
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
          onClick={() => void send(ready)}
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
