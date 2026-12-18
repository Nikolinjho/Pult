import { useDiffLanguage } from "@pult/shared-ui/git-diff/files-view";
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
  const ru = useDiffLanguage() === "ru";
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
    toast(
      ru
        ? `Перенесено в новый тред — ${sent.length} комм.`
        : `Moved ${formatReviewCount(sent.length)} to a new thread`,
      {
        action: {
          label: ru ? "Отменить" : "Undo",
          onClick: () => restoreReviewComments(threadId, sent),
        },
      },
    );
  };

  const discardAll = () => {
    if (isSending) return;
    const discarded = [...comments];
    removeReviewComments(threadId, reviewCommentIds(discarded));
    toast(
      ru
        ? `Удалено комментариев — ${discarded.length}`
        : `Discarded ${formatReviewCount(discarded.length)}`,
      {
        action: {
          label: ru ? "Отменить" : "Undo",
          onClick: () => restoreReviewComments(threadId, discarded),
        },
      },
    );
  };

  return (
    <div
      className="flex shrink-0 items-center gap-2 border-t border-border bg-background px-3 py-2 text-xs"
      role="region"
      aria-label={ru ? "Комментарии к изменениям" : "Review comments"}
    >
      <Icon
        name="MessageSquare"
        className="size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <span className="min-w-0 truncate text-muted-foreground">
        {ru ? `Комментарии (${ready.length})` : formatReviewCount(ready.length)}
      </span>
      <div className="ml-auto flex items-center">
        <Button
          type="button"
          size="sm"
          className="h-7 rounded-r-none px-2.5"
          disabled={ready.length === 0 || isSending}
          onClick={() => void send(ready)}
        >
          {isSending
            ? ru
              ? "Отправка…"
              : "Sending…"
            : ru
              ? "Отправить в тред"
              : "Send to thread"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="sm"
              className="h-7 rounded-l-none border-l border-background/20 px-1.5"
              aria-label={
                ru ? "Другие действия с комментариями" : "More review actions"
              }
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
              {ru ? "Отправить в новый тред" : "Send to new thread"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={discardAll}>
              {ru ? "Удалить все комментарии" : "Discard all comments"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
