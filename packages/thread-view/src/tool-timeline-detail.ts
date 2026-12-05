import type {
  ToolTimelineDetail,
  ToolTimelineDetailLevel,
  ToolTimelineKind,
} from "@pult/domain";
import { assertNever } from "./assert-never.js";
import { hasTimelineExplorationIntent } from "./timeline-activity-intents.js";
import { parseSentThreadMessage } from "./tool-call-parsing.js";
import type { TimelineViewWorkRow } from "./timeline-view.js";

const SUMMARY_LINE_MAX_LENGTH = 240;
const ANSI_ESCAPE_PATTERN = new RegExp(
  `${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`,
  "g",
);

export function toolTimelineKindForWorkRow(
  row: TimelineViewWorkRow,
): ToolTimelineKind | null {
  switch (row.workKind) {
    case "file-read":
    case "image-view":
      return "fileReads";
    case "search":
      return "searches";
    case "command":
      return parseSentThreadMessage(row) === null ? "shell" : null;
    case "file-change":
      return "fileEdits";
    case "web-search":
    case "web-fetch":
      return "web";
    case "tool":
    case "image-generation":
      return "tools";
    case "approval":
    case "delegation":
    case "extension":
    case "form":
    case "plan-steps":
    case "question":
    case "workflow":
      return null;
    default:
      return assertNever(row);
  }
}

function awaitsApproval(row: TimelineViewWorkRow): boolean {
  switch (row.workKind) {
    case "command":
    case "file-change":
    case "tool":
      return row.approvalStatus !== null;
    default:
      return false;
  }
}

export function toolTimelineDetailLevelForWorkRow(
  row: TimelineViewWorkRow,
  detail: ToolTimelineDetail | undefined,
): ToolTimelineDetailLevel {
  if (detail === undefined || awaitsApproval(row)) return "full";
  const kind = toolTimelineKindForWorkRow(row);
  return kind === null ? "full" : detail[kind];
}

function cleanSummaryLine(line: string): string {
  const cleaned = line.replace(ANSI_ESCAPE_PATTERN, "").trim();
  return cleaned.length > SUMMARY_LINE_MAX_LENGTH
    ? `${cleaned.slice(0, SUMMARY_LINE_MAX_LENGTH - 1)}…`
    : cleaned;
}

function pickSummaryLine(
  output: string,
  from: "first" | "last",
): string | null {
  const lines = output
    .split(/\r?\n/)
    .map(cleanSummaryLine)
    .filter((line) => line.length > 0);
  const line = from === "first" ? lines[0] : lines[lines.length - 1];
  return line ?? null;
}

export function toolTimelineSummaryLine(
  row: TimelineViewWorkRow,
): string | null {
  switch (row.workKind) {
    case "command":
      if (hasTimelineExplorationIntent(row)) return null;
      return pickSummaryLine(row.output, "last");
    case "tool":
      return pickSummaryLine(row.output, "first");
    case "file-change":
      return row.stderr === null ? null : pickSummaryLine(row.stderr, "last");
    case "image-generation":
      return row.error === null ? null : pickSummaryLine(row.error, "first");
    default:
      return null;
  }
}
