import type {
  Application,
  JobStatus,
  MergeRequest,
  MergeRequestRelationFilter,
  PipelineStatus,
} from "../../contract";

export const OTHER_GROUP_ID = "other";

export const RELATION_FILTERS: readonly {
  value: MergeRequestRelationFilter;
  label: string;
}[] = [
  { value: "all", label: "All" },
  { value: "mine", label: "Mine" },
  { value: "review", label: "To review" },
  { value: "assigned", label: "Assigned" },
];

export type Tone = "success" | "danger" | "warning" | "merged" | "muted";

export const TONE_TEXT: Record<Tone, string> = {
  success: "text-success-foreground",
  danger: "text-destructive-text",
  warning: "text-warning-text",
  merged: "text-pr-merged",
  muted: "text-muted-foreground",
};

export function relativeTime(iso: string, now: number): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const minutes = Math.max(0, Math.floor((now - then) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  return `${days}d`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "";
  const rounded = Math.round(seconds);
  if (rounded < 60) return `${rounded}s`;
  const minutes = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

export interface PipelineChip {
  label: string;
  tone: Tone;
  glyph: string;
}

export function pipelineChip(
  mergeRequest: Pick<MergeRequest, "pipeline" | "hasConflicts" | "state">,
): PipelineChip | null {
  if (mergeRequest.state === "merged")
    return { label: "Merged", tone: "merged", glyph: "" };
  if (mergeRequest.state === "closed")
    return { label: "Closed", tone: "muted", glyph: "" };
  if (mergeRequest.hasConflicts)
    return { label: "Conflicts", tone: "danger", glyph: "⚠" };
  return mergeRequest.pipeline === null
    ? null
    : pipelineStatusChip(mergeRequest.pipeline.status);
}

export function pipelineStatusChip(status: PipelineStatus): PipelineChip {
  switch (status) {
    case "success":
      return { label: "Pipeline", tone: "success", glyph: "✓" };
    case "failed":
      return { label: "Pipeline failed", tone: "danger", glyph: "✕" };
    case "running":
      return { label: "Running", tone: "warning", glyph: "●" };
    case "pending":
      return { label: "Pending", tone: "warning", glyph: "●" };
    case "canceled":
      return { label: "Canceled", tone: "muted", glyph: "–" };
    case "skipped":
      return { label: "Skipped", tone: "muted", glyph: "–" };
  }
}

export function jobGlyph(status: JobStatus): { glyph: string; tone: Tone } {
  switch (status) {
    case "success":
      return { glyph: "✓", tone: "success" };
    case "failed":
      return { glyph: "✕", tone: "danger" };
    case "running":
    case "pending":
    case "created":
      return { glyph: "●", tone: "warning" };
    case "manual":
      return { glyph: "▸", tone: "muted" };
    case "canceled":
    case "skipped":
      return { glyph: "–", tone: "muted" };
  }
}

export function stateTone(state: MergeRequest["state"]): Tone {
  switch (state) {
    case "open":
      return "success";
    case "draft":
      return "muted";
    case "merged":
      return "merged";
    case "closed":
      return "muted";
  }
}

export function needsMe(
  mergeRequest: Pick<MergeRequest, "attention">,
): boolean {
  return mergeRequest.attention.length > 0;
}

export interface MergeRequestGroup {
  id: string;
  name: string;
  projectPath: string | null;
  mergeRequests: MergeRequest[];
  needsMeCount: number;
}

export function groupByApplication(
  mergeRequests: readonly MergeRequest[],
  applications: readonly Application[],
): MergeRequestGroup[] {
  const byApplication = new Map<string, MergeRequest[]>();
  const other: MergeRequest[] = [];
  const shown = new Set(applications.map((app) => app.id));
  for (const mergeRequest of mergeRequests) {
    if (
      mergeRequest.applicationId === null ||
      !shown.has(mergeRequest.applicationId)
    ) {
      other.push(mergeRequest);
      continue;
    }
    const list = byApplication.get(mergeRequest.applicationId) ?? [];
    list.push(mergeRequest);
    byApplication.set(mergeRequest.applicationId, list);
  }
  const groups: MergeRequestGroup[] = [];
  for (const application of applications) {
    const list = byApplication.get(application.id);
    if (list === undefined) continue;
    groups.push({
      id: application.id,
      name: application.name,
      projectPath: application.projectPath,
      mergeRequests: list,
      needsMeCount: list.filter(needsMe).length,
    });
  }
  if (other.length > 0)
    groups.push({
      id: OTHER_GROUP_ID,
      name: "Other",
      projectPath: null,
      mergeRequests: other,
      needsMeCount: other.filter(needsMe).length,
    });
  return groups;
}

export function collapsedGroupKey(pluginId: string, groupId: string): string {
  return `${pluginId}/${groupId}`;
}

export function withCollapsed(
  current: readonly string[],
  key: string,
  collapsed: boolean,
): string[] {
  const rest = current.filter((entry) => entry !== key);
  return collapsed ? [...rest, key] : rest;
}

export interface ChangedLineRange {
  start: number;
  end: number;
}

export function newSideRanges(patch: string): ChangedLineRange[] {
  const ranges: ChangedLineRange[] = [];
  for (const match of patch.matchAll(
    /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm,
  )) {
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    if (count > 0) ranges.push({ start, end: start + count - 1 });
  }
  return ranges;
}

export function lineInPatch(patch: string, line: number): boolean {
  return newSideRanges(patch).some(
    (range) => line >= range.start && line <= range.end,
  );
}
