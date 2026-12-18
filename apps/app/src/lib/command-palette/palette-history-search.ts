import type {
  ThreadSemanticSearchResponse,
  ThreadSemanticSearchResult,
} from "@pult/server-contract";
import { formatRecentTime } from "@/lib/relative-time";

const DAY_MS = 86_400_000;

export const HISTORY_TIME_RANGES = [
  { value: "any", label: "Any time", days: null },
  { value: "day", label: "Past day", days: 1 },
  { value: "week", label: "Past week", days: 7 },
  { value: "month", label: "Past month", days: 30 },
  { value: "year", label: "Past year", days: 365 },
] as const;

export type HistoryTimeRange = (typeof HISTORY_TIME_RANGES)[number]["value"];

export function historyTimeRangeSince(
  range: HistoryTimeRange,
  now: number,
): number | null {
  const days = HISTORY_TIME_RANGES.find((entry) => entry.value === range)?.days;
  return days === null || days === undefined ? null : now - days * DAY_MS;
}

export function historyTimeRangeLabel(range: HistoryTimeRange): string {
  return (
    HISTORY_TIME_RANGES.find((entry) => entry.value === range)?.label ??
    "Any time"
  );
}

export interface HistorySearchRow {
  id: string;
  threadId: string;
  projectId: string;
  title: string;
  metadata: string;
  timestamp: number;
  snippet: ThreadSemanticSearchResult["snippet"];
  matchLabel: string;
  messageSeq: number | null;
  archived: boolean;
  thread: ThreadSemanticSearchResult["thread"];
}

export function formatMatchPercent(score: number): string {
  return `${Math.round(Math.min(1, Math.max(0, score)) * 100)}% match`;
}

export function buildHistorySearchRows(args: {
  response: ThreadSemanticSearchResponse | undefined;
  projectNamesById: ReadonlyMap<string, string>;
  providerNamesById: ReadonlyMap<string, string>;
  now: number;
}): HistorySearchRow[] {
  return (args.response?.results ?? []).map((result) => {
    const thread = result.thread;
    const title =
      thread.title ?? thread.titleFallback ?? "Untitled thread";
    const timestamp = result.messageAt ?? thread.updatedAt;
    const metadata = [
      args.projectNamesById.get(thread.projectId) ?? null,
      formatRecentTime({ timestamp, now: args.now }),
      args.providerNamesById.get(thread.providerId) ?? thread.providerId,
      thread.archivedAt === null ? null : "Archived",
    ]
      .filter((part): part is string => part !== null)
      .join(" · ");
    return {
      id: `${thread.id}:${result.sourceSeq ?? "title"}`,
      threadId: thread.id,
      projectId: thread.projectId,
      title,
      metadata,
      timestamp,
      snippet: result.snippet,
      matchLabel: formatMatchPercent(result.score),
      messageSeq: result.sourceSeq,
      archived: thread.archivedAt !== null,
      thread,
    };
  });
}

export type HistorySearchNotice =
  | { kind: "none" }
  | { kind: "setup"; message: string }
  | { kind: "error"; message: string }
  | { kind: "indexing"; indexed: number; total: number };

export function historySearchNotice(args: {
  semantic: ThreadSemanticSearchResponse["semantic"] | null;
  index: { indexedMessages: number; totalMessages: number } | null;
}): HistorySearchNotice {
  const semantic = args.semantic;
  if (semantic !== null && semantic.kind === "failed") {
    return { kind: "error", message: semantic.message };
  }
  if (semantic !== null && semantic.kind !== "ready") {
    return { kind: "setup", message: semantic.message };
  }
  if (
    args.index !== null &&
    args.index.indexedMessages < args.index.totalMessages
  ) {
    return {
      kind: "indexing",
      indexed: args.index.indexedMessages,
      total: args.index.totalMessages,
    };
  }
  return { kind: "none" };
}
