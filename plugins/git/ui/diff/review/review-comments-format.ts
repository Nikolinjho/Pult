import type { DiffReviewComment } from "./review-comments-store.js";

export const REVIEW_MESSAGE_HEADING = "Review comments on the diff";

function commentPath(
  comment: Pick<DiffReviewComment, "repository" | "path">,
): string {
  return comment.repository === undefined
    ? comment.path
    : `${comment.repository.replace(/\/+$/u, "")}/${comment.path}`;
}

export function formatReviewCommentLocation(
  comment: Pick<
    DiffReviewComment,
    "repository" | "path" | "side" | "startLine" | "endLine"
  >,
): string {
  const lines =
    comment.startLine === comment.endLine
      ? `${comment.endLine}`
      : `${comment.startLine}-${comment.endLine}`;
  const side = comment.side === "old" ? " (old)" : "";
  return `${commentPath(comment)}:${lines}${side}`;
}

function fenceFor(lines: readonly string[]): string {
  let longest = 0;
  for (const line of lines) {
    for (const match of line.matchAll(/`+/gu)) {
      longest = Math.max(longest, match[0].length);
    }
  }
  return "`".repeat(Math.max(3, longest + 1));
}

function formatComment(comment: DiffReviewComment, index: number): string {
  const quoted = comment.lines.map((line) => `${line.prefix}${line.text}`);
  const fence = fenceFor(quoted);
  return [
    `${index + 1}. ${formatReviewCommentLocation(comment)}`,
    ...(comment.mergeRequestUrl === undefined
      ? []
      : [`Merge request: ${comment.mergeRequestUrl}`]),
    `${fence}diff`,
    ...quoted,
    fence,
    comment.body.trim(),
  ].join("\n");
}

export function formatReviewMessage(
  comments: readonly DiffReviewComment[],
): string {
  const ordered = [...comments].sort(
    (first, second) =>
      commentPath(first).localeCompare(commentPath(second)) ||
      first.startLine - second.startLine ||
      first.endLine - second.endLine,
  );
  return [
    `${REVIEW_MESSAGE_HEADING} (${ordered.length}):`,
    ...ordered.map(formatComment),
  ].join("\n\n");
}
