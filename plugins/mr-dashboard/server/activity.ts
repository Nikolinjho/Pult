import {
  ACTIVITY_COMMITS_MAX,
  ACTIVITY_ENTRIES_MAX,
  ACTIVITY_EVENT_TEXT_MAX_CHARS,
  ACTIVITY_REPLIES_MAX,
  DISCUSSION_BODY_MAX_CHARS,
  type ActivityCommit,
  type ActivityEntry,
  type ActivityEventKind,
  type ActivityNote,
  type DiscussionPosition,
} from "../contract.js";
import { toUser, truncate, type GitlabDiscussion } from "./gitlab-api.js";

export interface SystemNoteSummary {
  kind: ActivityEventKind;
  text: string;
  commits: ActivityCommit[];
}

const KIND_PATTERNS: readonly [RegExp, ActivityEventKind][] = [
  [/^added \d+ commits?\b/, "commits"],
  [/^unapproved this merge request\b/, "unapproved"],
  [/^approved this merge request\b/, "approved"],
  [/^requested changes\b/, "unapproved"],
  [/^(?:marked this merge request as draft|marked as a work in progress)\b/, "draft"],
  [/^(?:marked this merge request as ready|unmarked as a work in progress)\b/, "ready"],
  [/^merged\b/, "merged"],
  [/^closed\b/, "closed"],
  [/^reopened\b/, "reopened"],
  [/^changed title\b/, "title"],
  [/^changed the description\b/, "description"],
  [/^(?:requested review from|removed review request for|requested a review)\b/, "reviewers"],
  [/^(?:assigned to|unassigned|reassigned to)\b/, "assignees"],
  [
    /^(?:changed target branch|changed the target branch|deleted the .* branch|restored source branch|deleted source branch|changed source branch)\b/,
    "branch",
  ],
  [/^resolved all (?:threads|discussions)\b/, "resolved"],
];

const COMMIT_ITEM =
  /<li>\s*([0-9a-f]{7,40})(?:\.\.\.([0-9a-f]{7,40}))?\s+-\s+([\s\S]*?)<\/li>/gi;

function plainText(markdown: string): string {
  return markdown
    .replace(/<[^>]+>/g, " ")
    .replace(/\{[-+]([\s\S]*?)[-+]\}/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseSystemNote(body: string): SystemNoteSummary {
  const firstBlock = body.split(/\n\s*\n/)[0] ?? body;
  const text = truncate(plainText(firstBlock), ACTIVITY_EVENT_TEXT_MAX_CHARS);
  const normalized = text.toLowerCase();
  const kind =
    KIND_PATTERNS.find(([pattern]) => pattern.test(normalized))?.[1] ??
    "other";
  const commits: ActivityCommit[] = [];
  if (kind === "commits")
    for (const match of body.matchAll(COMMIT_ITEM)) {
      if (commits.length >= ACTIVITY_COMMITS_MAX) break;
      const start = match[1]!.slice(0, 8);
      const sha =
        match[2] === undefined ? start : `${start}...${match[2].slice(0, 8)}`;
      commits.push({ sha, title: plainText(match[3] ?? "") });
    }
  return { kind, text, commits };
}

function positionOf(
  note: GitlabDiscussion["notes"][number],
): DiscussionPosition | null {
  const path = note.position?.new_path ?? note.position?.old_path ?? null;
  const line = note.position?.new_line ?? note.position?.old_line ?? null;
  return path !== null && path.length > 0 && line !== null && line > 0
    ? { path, line }
    : null;
}

function toNote(
  note: GitlabDiscussion["notes"][number],
  mergeRequestWebUrl: string,
): ActivityNote {
  return {
    id: note.id,
    author: toUser(note.author),
    body: truncate(note.body ?? "", DISCUSSION_BODY_MAX_CHARS),
    createdAt: note.created_at,
    noteWebUrl: `${mergeRequestWebUrl}#note_${note.id}`,
  };
}

function time(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function buildActivity(
  discussions: readonly GitlabDiscussion[],
  mergeRequestWebUrl: string,
): ActivityEntry[] {
  const entries: { entry: ActivityEntry; order: number }[] = [];
  for (const discussion of discussions) {
    const first = discussion.notes[0];
    if (first === undefined) continue;
    if (first.system === true) {
      for (const note of discussion.notes) {
        if (note.system !== true) continue;
        const summary = parseSystemNote(note.body ?? "");
        entries.push({
          order: note.id,
          entry: {
            type: "event",
            id: `note_${note.id}`,
            createdAt: note.created_at,
            kind: summary.kind,
            author: toUser(note.author),
            text: summary.text,
            commits: summary.commits,
            noteWebUrl: `${mergeRequestWebUrl}#note_${note.id}`,
          },
        });
      }
      continue;
    }
    const replies = discussion.notes
      .slice(1)
      .filter((note) => note.system !== true);
    const resolvableNotes = discussion.notes.filter(
      (note) => note.resolvable === true,
    );
    entries.push({
      order: first.id,
      entry: {
        type: "comment",
        id: discussion.id,
        createdAt: first.created_at,
        note: toNote(first, mergeRequestWebUrl),
        replies: replies
          .slice(0, ACTIVITY_REPLIES_MAX)
          .map((note) => toNote(note, mergeRequestWebUrl)),
        repliesCount: replies.length,
        resolvable: resolvableNotes.length > 0,
        resolved:
          resolvableNotes.length > 0 &&
          resolvableNotes.every((note) => note.resolved === true),
        position: positionOf(first),
      },
    });
  }
  return entries
    .sort(
      (left, right) =>
        time(left.entry.createdAt) - time(right.entry.createdAt) ||
        left.order - right.order,
    )
    .slice(-ACTIVITY_ENTRIES_MAX)
    .map((item) => item.entry);
}
