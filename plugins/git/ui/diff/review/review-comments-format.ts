import type { DiffReviewComment } from "./review-comments-store.js";

export const REVIEW_MESSAGE_HEADING = "Review comments on the diff";

export function formatReviewCommentLocation(
  comment: Pick<DiffReviewComment, "path" | "side" | "startLine" | "endLine">,
): string {
  const lines =
    comment.startLine === comment.endLine
      ? `${comment.endLine}`
      : `${comment.startLine}-${comment.endLine}`;
  const side = comment.side === "old" ? " (old)" : "";
  return `${comment.path}:${lines}${side}`;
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
      first.path.localeCompare(second.path) ||
      first.startLine - second.startLine ||
      first.endLine - second.endLine,
  );
  return [
    `${REVIEW_MESSAGE_HEADING} (${ordered.length}):`,
    ...ordered.map(formatComment),
  ].join("\n\n");
}
