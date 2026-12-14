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
  useReviewComments,
  type DiffReviewComment,
} from "./review-comments-store.js";

const DiffReviewThreadContext = createContext<string | null>(null);

export function DiffReviewProvider({
  threadId,
  children,
}: {
  threadId: string;
  children: ReactNode;
}) {
  return (
    <DiffReviewThreadContext.Provider value={threadId}>
      <DiffFileLineCommentsProvider useLineComments={useDiffLineComments}>
        {children}
      </DiffFileLineCommentsProvider>
    </DiffReviewThreadContext.Provider>
  );
}

export function useDiffLineComments(
  path: string,
): ExperimentalDiffLineComments | undefined {
  const threadId = useContext(DiffReviewThreadContext);
  const comments = useReviewComments(threadId ?? "");
  const fileComments = useMemo(
    () => comments.filter((comment) => comment.path === path),
    [comments, path],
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
      }),
    );
    return {
      anchors,
      render: (anchor: ExperimentalDiffLineCommentAnchor) => {
        const comment = byId.get(anchor.id);
        return comment === undefined ? null : (
          <ReviewCommentBox threadId={threadId} comment={comment} />
        );
      },
      onRequest: (request: ExperimentalDiffLineCommentRequest) => {
        addReviewComment(threadId, {
          path,
          side: request.side,
          startLine: request.startLine,
          endLine: request.endLine,
          lines: request.lines.map((line) => ({ ...line })),
        });
      },
    };
  }, [fileComments, path, threadId]);
}
