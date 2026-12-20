import { createContext, useContext, useMemo, type ReactNode } from "react";
import type {
  ExperimentalDiffLineCommentAnchor,
  ExperimentalDiffLineCommentRequest,
  ExperimentalDiffLineComments,
} from "@pult/plugin-sdk";
import { DiffFileLineCommentsProvider } from "@pult/shared-ui/git-diff/line-comments";
import { ReviewCommentBox } from "./ReviewCommentBox.js";
import {
  addReviewComment,
  updateReviewCommentQuote,
  usePendingReviewSend,
  useReviewComments,
  type DiffReviewComment,
} from "./review-comments-store.js";

const DiffReviewThreadContext = createContext<{
  threadId: string;
  repositoryPath: string | null;
  mergeRequestUrl: string | null;
} | null>(null);

export function DiffReviewProvider({
  threadId,
  repositoryPath = null,
  mergeRequestUrl = null,
  children,
}: {
  threadId: string;
  repositoryPath?: string | null;
  mergeRequestUrl?: string | null;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({ threadId, repositoryPath, mergeRequestUrl }),
    [mergeRequestUrl, repositoryPath, threadId],
  );
  return (
    <DiffReviewThreadContext.Provider value={value}>
      <DiffFileLineCommentsProvider useLineComments={useDiffLineComments}>
        {children}
      </DiffFileLineCommentsProvider>
    </DiffReviewThreadContext.Provider>
  );
}

export function useDiffLineComments(
  path: string,
): ExperimentalDiffLineComments | undefined {
  const context = useContext(DiffReviewThreadContext);
  const threadId = context?.threadId ?? null;
  const repositoryPath = context?.repositoryPath ?? null;
  const mergeRequestUrl = context?.mergeRequestUrl ?? null;
  const comments = useReviewComments(threadId ?? "");
  const pending = usePendingReviewSend(threadId ?? "");
  const fileComments = useMemo(
    () =>
      comments.filter(
        (comment) =>
          comment.path === path &&
          (comment.repository ?? null) === repositoryPath &&
          (comment.mergeRequestUrl ?? null) === mergeRequestUrl,
      ),
    [comments, mergeRequestUrl, path, repositoryPath],
  );
  return useMemo(() => {
    if (threadId === null) return undefined;
    const byId = new Map<string, DiffReviewComment>(
      fileComments.map((comment) => [comment.id, comment]),
    );
    const anchors: ExperimentalDiffLineCommentAnchor[] = fileComments.map(
      (comment) => ({
        id: comment.id,
        side: comment.side,
        line: comment.endLine,
        experimental_quote: {
          startLine: comment.startLine,
          disabled: pending.has(comment.id),
          onChange: (request) =>
            updateReviewCommentQuote(threadId, comment.id, request),
        },
      }),
    );
    return {
      anchors,
      render: (anchor: ExperimentalDiffLineCommentAnchor) => {
        const comment = byId.get(anchor.id);
        return comment === undefined ? null : (
          <ReviewCommentBox
            key={comment.id}
            threadId={threadId}
            comment={comment}
          />
        );
      },
      onRequest: (request: ExperimentalDiffLineCommentRequest) => {
        addReviewComment(threadId, {
          ...(repositoryPath === null ? {} : { repository: repositoryPath }),
          ...(mergeRequestUrl === null ? {} : { mergeRequestUrl }),
          path,
          side: request.side,
          startLine: request.startLine,
          endLine: request.endLine,
          lines: request.lines.map((line) => ({ ...line })),
        });
      },
    };
  }, [fileComments, mergeRequestUrl, path, pending, repositoryPath, threadId]);
}
