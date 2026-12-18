import type {
  ActivityEntry,
  NeedsMeSummary,
  ActivityFilter,
  JobStatus,
  MergeRequest,
  MergeRequestJob,
  MergeRequestSort,
} from "./contract.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export function parseStageList(text: string): string[] {
  return [
    ...new Set(
      text
        .split(",")
        .map((stage) => stage.trim().toLowerCase())
        .filter((stage) => stage.length > 0),
    ),
  ];
}

export function formatStageList(stages: readonly string[]): string {
  return stages.join(", ");
}

export function isHiddenStage(
  job: Pick<MergeRequestJob, "stage">,
  hiddenStages: readonly string[],
): boolean {
  return hiddenStages.includes(job.stage.trim().toLowerCase());
}

function blocksPipeline(job: MergeRequestJob): boolean {
  return job.status === "failed" && !job.allowFailure;
}

export interface FailedJobReport {
  jobs: MergeRequestJob[];
  onlyHiddenStages: boolean;
}

export function reportedFailedJobs(
  jobs: readonly MergeRequestJob[],
  hiddenStages: readonly string[],
): FailedJobReport {
  const failed = jobs.filter(blocksPipeline);
  const visible = failed.filter((job) => !isHiddenStage(job, hiddenStages));
  if (visible.length > 0 || failed.length === 0)
    return { jobs: visible, onlyHiddenStages: false };
  return { jobs: failed, onlyHiddenStages: true };
}

export interface JobGroup {
  name: string;
  status: JobStatus;
  allowedFailures: number;
  jobs: MergeRequestJob[];
}

export interface PipelineStage {
  name: string;
  status: JobStatus;
  hidden: boolean;
  allowedFailures: number;
  jobCount: number;
  groups: JobGroup[];
}

const GROUP_SUFFIX = /(?:[\s:]+(?:\[.*\]|\d+[\s:/\\]+\d+))+\s*$/;

export function jobGroupName(name: string): string {
  const base = name.replace(GROUP_SUFFIX, "").trim();
  return base.length > 0 ? base : name;
}

export function aggregateJobStatus(
  jobs: readonly Pick<MergeRequestJob, "status" | "allowFailure">[],
): JobStatus {
  const has = (status: JobStatus) => jobs.some((job) => job.status === status);
  const every = (statuses: readonly JobStatus[]) =>
    jobs.every((job) => statuses.includes(job.status));
  if (jobs.some((job) => job.status === "failed" && !job.allowFailure))
    return "failed";
  if (has("running")) return "running";
  if (has("pending")) return "pending";
  if (has("created")) return "created";
  if (every(["skipped"])) return "skipped";
  if (every(["manual", "skipped"])) return "manual";
  if (has("canceled")) return "canceled";
  return "success";
}

function allowedFailures(jobs: readonly MergeRequestJob[]): number {
  return jobs.filter((job) => job.status === "failed" && job.allowFailure)
    .length;
}

const byName = new Intl.Collator(undefined, { numeric: true });

export function groupPipelineJobs(
  jobs: readonly MergeRequestJob[],
  hiddenStages: readonly string[],
): PipelineStage[] {
  const ordered = [...jobs].sort((left, right) => left.id - right.id);
  const stages = new Map<string, Map<string, MergeRequestJob[]>>();
  for (const job of ordered) {
    const stage = stages.get(job.stage) ?? new Map<string, MergeRequestJob[]>();
    stages.set(job.stage, stage);
    const groupName = jobGroupName(job.name);
    const group = stage.get(groupName) ?? [];
    group.push(job);
    stage.set(groupName, group);
  }
  return [...stages].map(([name, groups]) => {
    const stageJobs = [...groups.values()].flat();
    return {
      name,
      status: aggregateJobStatus(stageJobs),
      hidden: isHiddenStage({ stage: name }, hiddenStages),
      allowedFailures: allowedFailures(stageJobs),
      jobCount: stageJobs.length,
      groups: [...groups].map(([groupName, groupJobs]) => ({
        name: groupName,
        status: aggregateJobStatus(groupJobs),
        allowedFailures: allowedFailures(groupJobs),
        jobs: [...groupJobs].sort((left, right) =>
          byName.compare(left.name, right.name),
        ),
      })),
    };
  });
}

export function stageOpenByDefault(
  stage: Pick<PipelineStage, "hidden" | "status">,
): boolean {
  return !stage.hidden || stage.status === "failed";
}

export function groupOpenByDefault(group: Pick<JobGroup, "status">): boolean {
  return group.status === "failed";
}

export const QUIET_JOB_STATUSES: readonly JobStatus[] = [
  "manual",
  "skipped",
  "created",
];

export function formatApprovals(approvals: {
  given: number;
  required: number;
}): string {
  return approvals.required > 0
    ? `${approvals.given}/${approvals.required}`
    : `✓ ${approvals.given}`;
}

export function describeApprovals(
  approvals: {
    given: number;
    required: number;
  },
  ru = false,
): string {
  if (ru)
    return `Одобрений — ${approvals.given}${approvals.required > 0 ? ` из ${approvals.required}` : ""}`;
  if (approvals.required > 0)
    return `${approvals.given} of ${approvals.required} approvals`;
  return `${approvals.given} ${approvals.given === 1 ? "approval" : "approvals"}`;
}

function time(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function sortMergeRequests<
  T extends Pick<MergeRequest, "createdAt" | "updatedAt" | "attention">,
>(mergeRequests: readonly T[], sort: MergeRequestSort): T[] {
  const byUpdated = (left: T, right: T) =>
    time(right.updatedAt) - time(left.updatedAt);
  switch (sort) {
    case "updated":
      return [...mergeRequests].sort(byUpdated);
    case "created":
      return [...mergeRequests].sort(
        (left, right) =>
          time(right.createdAt) - time(left.createdAt) ||
          byUpdated(left, right),
      );
    case "attention":
      return [...mergeRequests].sort(
        (left, right) =>
          Number(right.attention.length > 0) -
            Number(left.attention.length > 0) || byUpdated(left, right),
      );
  }
}

export function isOlderThan(
  mergeRequest: Pick<MergeRequest, "updatedAt">,
  days: number,
  now: number,
): boolean {
  if (days <= 0) return false;
  return now - time(mergeRequest.updatedAt) > days * DAY_MS;
}

export function filterActivity<T extends Pick<ActivityEntry, "type">>(
  entries: readonly T[],
  filter: ActivityFilter,
): T[] {
  switch (filter) {
    case "all":
      return [...entries];
    case "comments":
      return entries.filter((entry) => entry.type === "comment");
    case "history":
      return entries.filter((entry) => entry.type === "event");
  }
}

export function summarizeNeedsMe(
  mergeRequests: readonly Pick<MergeRequest, "attention" | "updatedAt">[],
  olderThanDays: number,
  now: number,
): NeedsMeSummary {
  const summary: NeedsMeSummary = {
    count: 0,
    review: 0,
    failedPipelines: 0,
    conflicts: 0,
    unresolvedDiscussions: 0,
  };
  for (const mergeRequest of mergeRequests) {
    if (mergeRequest.attention.length === 0) continue;
    if (isOlderThan(mergeRequest, olderThanDays, now)) continue;
    summary.count += 1;
    for (const reason of mergeRequest.attention)
      switch (reason) {
        case "review_requested":
          summary.review += 1;
          break;
        case "pipeline_failed":
          summary.failedPipelines += 1;
          break;
        case "conflicts":
          summary.conflicts += 1;
          break;
        case "unresolved_discussions":
          summary.unresolvedDiscussions += 1;
          break;
      }
  }
  return summary;
}

function counted(count: number, one: string, many: string): string[] {
  return count === 0 ? [] : [`${count} ${count === 1 ? one : many}`];
}

export function describeNeedsMe(summary: NeedsMeSummary, ru = false): string {
  if (ru)
    return [
      summary.review && `На ревью — ${summary.review}`,
      summary.failedPipelines &&
        `Ошибки пайплайна — ${summary.failedPipelines}`,
      summary.conflicts && `Конфликты — ${summary.conflicts}`,
      summary.unresolvedDiscussions &&
        `Открытые обсуждения — ${summary.unresolvedDiscussions}`,
    ]
      .filter(Boolean)
      .join(" · ");
  return [
    ...counted(summary.review, "to review", "to review"),
    ...counted(summary.failedPipelines, "failed pipeline", "failed pipelines"),
    ...counted(summary.conflicts, "conflict", "conflicts"),
    ...counted(
      summary.unresolvedDiscussions,
      "with unresolved threads",
      "with unresolved threads",
    ),
  ].join(" · ");
}

export function stageNeedsConfirmation(
  stage: string,
  confirmStages: readonly string[],
): boolean {
  const name = stage.trim().toLowerCase();
  if (name.length === 0) return false;
  const words = name.split(/[^a-z0-9]+/).filter((word) => word.length > 0);
  return confirmStages.some(
    (entry) => entry === name || words.includes(entry),
  );
}

export function jobEnvironmentName(
  job: Pick<MergeRequestJob, "name" | "stage" | "environment">,
): string {
  if (job.environment !== null) return job.environment;
  const colon = job.name.lastIndexOf(":");
  const suffix = colon >= 0 ? job.name.slice(colon + 1).trim() : "";
  return suffix.length > 0 ? suffix : job.stage;
}

export interface RunConfirmation {
  environment: string;
  branch: string;
}

export function runConfirmation(
  job: Pick<MergeRequestJob, "name" | "stage" | "environment">,
  branch: string,
  confirmStages: readonly string[],
): RunConfirmation | null {
  if (!stageNeedsConfirmation(job.stage, confirmStages)) return null;
  return { environment: jobEnvironmentName(job), branch };
}

export function canRunJob(job: Pick<MergeRequestJob, "status">): boolean {
  return job.status === "manual";
}

export function canCancelJob(job: Pick<MergeRequestJob, "status">): boolean {
  return (
    job.status === "running" ||
    job.status === "pending" ||
    job.status === "created"
  );
}

export function pipelineHasFailures(
  jobs: readonly Pick<MergeRequestJob, "status">[],
): boolean {
  return jobs.some(
    (job) => job.status === "failed" || job.status === "canceled",
  );
}

export function pipelineIsActive(
  jobs: readonly Pick<MergeRequestJob, "status">[],
): boolean {
  return jobs.some(canCancelJob);
}

export const JOB_VARIABLE_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function parseJobVariable(
  text: string,
): { key: string; value: string } | null {
  const equals = text.indexOf("=");
  if (equals <= 0) return null;
  const key = text.slice(0, equals).trim();
  if (!JOB_VARIABLE_KEY_PATTERN.test(key)) return null;
  return { key, value: text.slice(equals + 1) };
}
