import type {
  Application,
  JobStatus,
  MergeRequest,
  MergeRequestRelationFilter,
  MergeRequestSort,
  PipelineStatus,
} from "../../contract";
import { isOlderThan } from "../../merge-request-view";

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

export function relativeTime(iso: string, now: number, ru = false): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const minutes = Math.max(0, Math.floor((now - then) / 60_000));
  if (minutes < 1) return ru ? "сейчас" : "now";
  if (minutes < 60) return `${minutes}${ru ? " мин" : "m"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}${ru ? " ч" : "h"}`;
  const days = Math.floor(hours / 24);
  if (days === 1) return ru ? "вчера" : "yesterday";
  return `${days}${ru ? " дн" : "d"}`;
}

export function formatDuration(seconds: number | null, ru = false): string {
  if (seconds === null) return "";
  const rounded = Math.round(seconds);
  if (rounded < 60) return `${rounded}${ru ? " с" : "s"}`;
  const minutes = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0
    ? `${minutes}${ru ? " мин" : "m"}`
    : `${minutes}${ru ? " мин" : "m"} ${rest}${ru ? " с" : "s"}`;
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
      return { glyph: "⚙", tone: "muted" };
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

export function approvalsTone(approvals: {
  given: number;
  required: number;
}): Tone {
  if (approvals.required > 0)
    return approvals.given >= approvals.required ? "success" : "muted";
  return approvals.given > 0 ? "success" : "muted";
}

export function needsMe(
  mergeRequest: Pick<MergeRequest, "attention">,
): boolean {
  return mergeRequest.attention.length > 0;
}

export const OLDER_GROUP_PREFIX = "older";
export const UNGROUPED_ID = "all";

export interface MergeRequestGroup {
  id: string;
  name: string;
  projectPath: string | null;
  recent: MergeRequest[];
  older: MergeRequest[];
  needsMeCount: number;
}

export function olderGroupId(groupId: string): string {
  return groupId === UNGROUPED_ID
    ? OLDER_GROUP_PREFIX
    : `${OLDER_GROUP_PREFIX}:${groupId}`;
}

function splitOlder(
  mergeRequests: readonly MergeRequest[],
  olderThanDays: number,
  now: number,
): { recent: MergeRequest[]; older: MergeRequest[] } {
  const recent: MergeRequest[] = [];
  const older: MergeRequest[] = [];
  for (const mergeRequest of mergeRequests)
    (isOlderThan(mergeRequest, olderThanDays, now) ? older : recent).push(
      mergeRequest,
    );
  return { recent, older };
}

export function groupMergeRequests(
  mergeRequests: readonly MergeRequest[],
  applications: readonly Application[],
  options: { grouped: boolean; olderThanDays: number; now: number },
): MergeRequestGroup[] {
  if (mergeRequests.length === 0) return [];
  if (!options.grouped)
    return [
      {
        id: UNGROUPED_ID,
        name: "Merge requests",
        projectPath: null,
        ...splitOlder(mergeRequests, options.olderThanDays, options.now),
        needsMeCount: mergeRequests.filter(needsMe).length,
      },
    ];
  const byApplication = new Map<string, MergeRequest[]>();
  for (const mergeRequest of mergeRequests) {
    const list = byApplication.get(mergeRequest.applicationId) ?? [];
    list.push(mergeRequest);
    byApplication.set(mergeRequest.applicationId, list);
  }
  const apps = new Map(applications.map((app) => [app.id, app]));
  return [...byApplication].map(([id, list]) => {
    const app = apps.get(id);
    return {
      id,
      name: app?.name ?? applicationLabel(list[0]!, apps),
      projectPath: app?.projectPath ?? list[0]!.projectPath,
      ...splitOlder(list, options.olderThanDays, options.now),
      needsMeCount: list.filter(needsMe).length,
    };
  });
}

export function applicationLabel(
  mergeRequest: Pick<MergeRequest, "applicationId" | "projectPath">,
  applications: ReadonlyMap<string, Application>,
): string {
  return (
    applications.get(mergeRequest.applicationId)?.name ??
    mergeRequest.projectPath.split("/").at(-1) ??
    mergeRequest.projectPath
  );
}

export const SORT_OPTIONS: readonly {
  value: MergeRequestSort;
  label: string;
}[] = [
  { value: "updated", label: "Updated" },
  { value: "created", label: "Created" },
  { value: "attention", label: "Needs attention first" },
];

export function collapsedGroupKey(pluginId: string, groupId: string): string {
  return `${pluginId}/${groupId}`;
}

export function openGroupKey(pluginId: string, groupId: string): string {
  return `${pluginId}/open:${groupId}`;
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
