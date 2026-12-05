import type {
  JobStatus,
  MergeRequest,
  MergeRequestJob,
  MergeRequestSort,
} from "./contract.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export const QUIET_JOB_STATUSES: readonly JobStatus[] = [
  "manual",
  "skipped",
  "created",
];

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

function jobRank(job: MergeRequestJob): number {
  if (job.status === "failed") return job.allowFailure ? 1 : 0;
  if (job.status === "running" || job.status === "pending") return 2;
  return 3;
}

export interface JobPartition {
  shown: MergeRequestJob[];
  more: MergeRequestJob[];
}

export function partitionJobs(
  jobs: readonly MergeRequestJob[],
  hiddenStages: readonly string[],
): JobPartition {
  const promoted = new Set(
    reportedFailedJobs(jobs, hiddenStages).jobs.map((job) => job.id),
  );
  const shown: MergeRequestJob[] = [];
  const more: MergeRequestJob[] = [];
  for (const job of jobs) {
    const quiet =
      QUIET_JOB_STATUSES.includes(job.status) ||
      isHiddenStage(job, hiddenStages);
    if (quiet && !promoted.has(job.id)) more.push(job);
    else shown.push(job);
  }
  return {
    shown: shown
      .map((job, index) => ({ job, index }))
      .sort(
        (left, right) =>
          jobRank(left.job) - jobRank(right.job) || left.index - right.index,
      )
      .map((entry) => entry.job),
    more,
  };
}

export function formatApprovals(approvals: {
  given: number;
  required: number;
}): string {
  return approvals.required > 0
    ? `${approvals.given}/${approvals.required}`
    : `✓ ${approvals.given}`;
}

export function describeApprovals(approvals: {
  given: number;
  required: number;
}): string {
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
