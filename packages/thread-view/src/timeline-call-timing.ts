import type { TimelineWorkSummaryChild } from "./timeline-view.js";
import { fileNameFromPath } from "./timeline-path-display.js";

type Call = Extract<
  TimelineWorkSummaryChild,
  { callId: string; completedAt: number | null }
>;

export interface TimelineCallInterval {
  row: Call;
  start: number;
  end: number;
  durationMs: number;
}

export interface TimelineCallTiming {
  calls: ReadonlyMap<string, TimelineCallInterval>;
  start: number;
  elapsedMs: number;
  longest: TimelineCallInterval | null;
  partial: boolean;
}

export function buildTimelineCallTiming(
  children: readonly TimelineWorkSummaryChild[],
): TimelineCallTiming | null {
  const calls = new Map<string, TimelineCallInterval>();
  let longest: TimelineCallInterval | null = null;
  let start = Infinity;
  let end = -Infinity;
  let partial = false;
  for (const row of children) {
    if (row.kind !== "work" || !("callId" in row)) continue;
    if (
      !("completedAt" in row) ||
      row.status === "pending" ||
      ("approvalStatus" in row && row.approvalStatus !== null) ||
      row.completedAt === null ||
      !Number.isFinite(row.startedAt) ||
      !Number.isFinite(row.completedAt) ||
      row.startedAt < 0 ||
      row.completedAt <= row.startedAt
    ) {
      partial = true;
      continue;
    }
    const interval = {
      row,
      start: row.startedAt,
      end: row.completedAt,
      durationMs: row.completedAt - row.startedAt,
    };
    calls.set(row.id, interval);
    start = Math.min(start, interval.start);
    end = Math.max(end, interval.end);
    if (
      row.status === "completed" &&
      (longest === null || interval.durationMs > longest.durationMs)
    ) {
      longest = interval;
    }
  }
  return calls.size === 0
    ? null
    : { calls, start, elapsedMs: end - start, longest, partial };
}

export function largestCallOverlap(
  timing: TimelineCallTiming,
  selected: TimelineCallInterval,
) {
  let other: TimelineCallInterval | null = null;
  let overlapMs = 0;
  for (const call of timing.calls.values()) {
    if (call === selected) continue;
    const overlap =
      Math.min(call.end, selected.end) - Math.max(call.start, selected.start);
    if (overlap > overlapMs) {
      other = call;
      overlapMs = overlap;
    }
  }
  if (!other) return null;
  return {
    other,
    overlapMs,
    elapsedMs:
      Math.max(other.end, selected.end) - Math.min(other.start, selected.start),
  };
}

function callName(row: Call): string {
  if (row.presentation) {
    return row.presentation.title || row.presentation.label.completed;
  }
  switch (row.workKind) {
    case "command":
      return row.description || row.command;
    case "tool":
      return row.toolName;
    case "file-read":
    case "image-view":
      return fileNameFromPath(row.path);
    case "search":
      return row.query;
    case "web-search":
      return row.queries.join(", ");
    case "web-fetch":
      return row.url;
    case "image-generation":
      return (
        row.prompt || (row.path && fileNameFromPath(row.path)) || row.callId
      );
    case "delegation":
      return row.description || row.toolName;
    case "extension":
      return row.extensionKind;
    case "plan-steps":
      return row.explanation || row.steps[0]?.step || row.callId;
  }
}

export function timelineCallName({ row }: TimelineCallInterval): string {
  const name = callName(row).trim().split("\n", 1)[0] || row.callId;
  return name.length > 100 ? name.slice(0, 99) + "…" : name;
}
