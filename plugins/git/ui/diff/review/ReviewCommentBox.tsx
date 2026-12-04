import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { Textarea } from "@pult/shared-ui/textarea";
import { formatReviewCommentLocation } from "./review-comments-format.js";
import {
  isSubmittableReviewComment,
  removeReviewComments,
  setReviewCommentEditing,
  updateReviewCommentBody,
  useIsReviewCommentEditing,
  type DiffReviewComment,
} from "./review-comments-store.js";

const COMMENT_BOX_CLASS =
  "mx-2 my-1.5 flex max-w-2xl flex-col gap-2 rounded-md border border-border bg-background p-2 font-sans text-xs text-foreground";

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
  const [draft, setDraft] = useState(comment.body);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isNew = !isSubmittableReviewComment(comment);
  useEffect(() => {
    textareaRef.current?.focus({ preventScroll: true });
  }, []);
  const cancel = () => {
    if (isNew) {
      removeReviewComments(threadId, new Set([comment.id]));
      return;
    }
    setReviewCommentEditing(comment.id, false);
  };
  const save = () => {
    if (draft.trim().length === 0) return;
    updateReviewCommentBody(threadId, comment.id, draft);
    setReviewCommentEditing(comment.id, false);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation();
    if (isNonImeKey(event, "Escape")) {
      event.preventDefault();
      cancel();
      return;
    }
    if (isNonImeKey(event, "Enter") && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      save();
    }
  };
  return (
    <div className={COMMENT_BOX_CLASS} data-review-comment={comment.id}>
      <Textarea
        ref={textareaRef}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Leave a comment"
        aria-label={`Comment on ${formatReviewCommentLocation(comment)}`}
        rows={3}
        className="min-h-16 resize-y bg-background text-xs"
      />
      <div className="flex items-center justify-end gap-1.5">
        <span className="mr-auto truncate text-2xs text-muted-foreground">
          {formatReviewCommentLocation(comment)}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={cancel}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={draft.trim().length === 0}
          onClick={save}
        >
          {isNew ? "Add comment" : "Save"}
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
  const location = formatReviewCommentLocation(comment);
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
            aria-label={`Edit comment on ${location}`}
            onClick={() => setReviewCommentEditing(comment.id, true)}
          >
            <Icon name="Edit" className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground"
            aria-label={`Delete comment on ${location}`}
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
