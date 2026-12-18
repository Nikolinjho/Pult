import { useDiffLanguage } from "@pult/shared-ui/git-diff/files-view";
import { useSdk } from "@pult/plugin-sdk/app";
import { toast } from "sonner";
import { formatReviewMessage } from "./review-comments-format.js";
import {
  beginReviewSend,
  finishReviewSend,
  removeReviewComments,
  updateReviewCommentBody,
  usePendingReviewSend,
  type DiffReviewComment,
} from "./review-comments-store.js";

export function reviewCommentIds(
  comments: readonly DiffReviewComment[],
): Set<string> {
  return new Set(comments.map((comment) => comment.id));
}

export function formatReviewCount(count: number): string {
  return count === 1 ? "1 comment" : `${count} comments`;
}

export function useSendReviewComments(threadId: string) {
  const ru = useDiffLanguage() === "ru";
  const sdk = useSdk();
  const pending = usePendingReviewSend(threadId);

  const send = async (comments: readonly DiffReviewComment[]) => {
    const ids = reviewCommentIds(comments);
    if (!beginReviewSend(threadId, ids)) return;
    try {
      for (const { id, body } of comments) {
        updateReviewCommentBody(threadId, id, body);
      }
      const { delivery } = await sdk.threads.send({
        threadId,
        mode: "queue-if-active",
        input: [
          { type: "text", text: formatReviewMessage(comments), mentions: [] },
        ],
      });
      removeReviewComments(threadId, ids);
      toast.success(
        ru
          ? `${delivery === "queued" ? "В очереди" : "Отправлено"} — ${comments.length} комм.`
          : `${delivery === "queued" ? "Queued" : "Sent"} ${formatReviewCount(comments.length)}`,
      );
    } catch (error) {
      toast.error(
        ru
          ? "Не удалось отправить комментарии"
          : "Couldn't send review comments",
        {
          description: error instanceof Error ? error.message : String(error),
        },
      );
    } finally {
      finishReviewSend(threadId);
    }
  };

  return { pending, send };
}
