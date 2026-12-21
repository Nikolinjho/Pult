import { useDiffLanguage } from "@pult/shared-ui/git-diff/files-view";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { Button } from "@pult/shared-ui/button";
import { usePointerCoarse } from "@pult/shared-ui/hooks/use-pointer-coarse";
import { Icon } from "@pult/shared-ui/icon";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { Textarea } from "@pult/shared-ui/textarea";
import { formatReviewCommentLocation } from "./review-comments-format.js";
import {
  isSubmittableReviewComment,
  removeReviewComments,
  setReviewCommentDraft,
  setReviewCommentEditing,
  updateReviewCommentBody,
  useIsReviewCommentEditing,
  usePendingReviewSend,
  useReviewCommentDraft,
  type DiffReviewComment,
} from "./review-comments-store.js";
import { useSendReviewComments } from "./useSendReviewComments.js";

const COMMENT_BOX_CLASS =
  "mx-2 my-1.5 flex max-w-2xl flex-col gap-2 rounded-md bg-surface-recessed p-2 font-sans text-xs text-foreground";

export function ReviewCommentBox({
  threadId,
  comment,
}: {
  threadId: string;
  comment: DiffReviewComment;
}) {
  const isEditing = useIsReviewCommentEditing(comment);
  return isEditing ? (
    <ReviewCommentEditor threadId={threadId} comment={comment} />
  ) : (
    <ReviewCommentView threadId={threadId} comment={comment} />
  );
}

function ReviewCommentEditor({
  threadId,
  comment,
}: {
  threadId: string;
  comment: DiffReviewComment;
}) {
  const ru = useDiffLanguage() === "ru";
  const draft = useReviewCommentDraft(comment);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isNew = !isSubmittableReviewComment(comment);
  const isPointerCoarse = usePointerCoarse();
  const { pending, send } = useSendReviewComments(threadId);
  const isSending = pending.has(comment.id);
  const hasText = draft.trim().length > 0;
  useEffect(() => {
    textareaRef.current?.focus({ preventScroll: true });
  }, []);
  const cancel = () => {
    if (isSending) return;
    if (isNew) {
      removeReviewComments(threadId, new Set([comment.id]));
      return;
    }
    setReviewCommentEditing(comment.id, false);
  };
  const saveDraft = () => {
    if (!hasText || isSending) return;
    updateReviewCommentBody(threadId, comment.id, draft);
    setReviewCommentEditing(comment.id, false);
  };
  const submit = () => {
    if (hasText) void send([comment]);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation();
    if (isNonImeKey(event, "Escape")) {
      event.preventDefault();
      cancel();
      return;
    }
    if (
      isNonImeKey(event, "Enter") &&
      !event.shiftKey &&
      !event.altKey &&
      (!isPointerCoarse || event.metaKey || event.ctrlKey)
    ) {
      event.preventDefault();
      submit();
    }
  };
  return (
    <div className={COMMENT_BOX_CLASS} data-review-comment={comment.id}>
      <Textarea
        ref={textareaRef}
        value={draft}
        onChange={(event) =>
          setReviewCommentDraft(comment.id, event.target.value)
        }
        onKeyDown={handleKeyDown}
        placeholder={ru ? "Написать в этот тред" : "Message this thread"}
        aria-label={
          ru
            ? `Комментарий к ${formatReviewCommentLocation(comment)}`
            : `Comment on ${formatReviewCommentLocation(comment)}`
        }
        enterKeyHint={isPointerCoarse ? "enter" : "send"}
        rows={3}
        className="min-h-16 resize-y bg-background text-xs max-md:pointer-coarse:text-base"
      />
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <span className="mr-auto min-w-0 wrap-anywhere text-xs text-muted-foreground">
          {formatReviewCommentLocation(comment)}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={cancel}
          disabled={isSending}
        >
          {ru ? "Отмена" : "Cancel"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!hasText || isSending}
          onClick={saveDraft}
        >
          {ru ? "Сохранить черновик" : "Save draft"}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!hasText || pending.size > 0}
          onClick={submit}
        >
          {isSending
            ? ru
              ? "Отправка…"
              : "Sending…"
            : ru
              ? "Отправить"
              : "Send"}
        </Button>
      </div>
    </div>
  );
}

function ReviewCommentView({
  threadId,
  comment,
}: {
  threadId: string;
  comment: DiffReviewComment;
}) {
  const ru = useDiffLanguage() === "ru";
  const location = formatReviewCommentLocation(comment);
  const isSending = usePendingReviewSend(threadId).has(comment.id);
  return (
    <div className={COMMENT_BOX_CLASS} data-review-comment={comment.id}>
      <div className="flex items-start gap-2">
        <Icon
          name="MessageSquare"
          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">
          {comment.body}
        </p>
        <div className="-my-1 flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground"
            aria-label={
              ru
                ? `Изменить комментарий к ${location}`
                : `Edit comment on ${location}`
            }
            disabled={isSending}
            onClick={() => setReviewCommentEditing(comment.id, true)}
          >
            <Icon name="Edit" className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground"
            aria-label={
              ru
                ? `Удалить комментарий к ${location}`
                : `Delete comment on ${location}`
            }
            disabled={isSending}
            onClick={() =>
              removeReviewComments(threadId, new Set([comment.id]))
            }
          >
            <Icon name="Trash2" className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
