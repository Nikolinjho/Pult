import type { IconName } from "@/components/ui/icon";
import type {
  AttentionReason,
  MergeRequest,
  MergeRequestState,
  PipelineStatus,
} from "../../contract";
import { describeApprovals } from "../../merge-request-view";

interface MergeRequestStateDisplay {
  label: string;
  icon: IconName;
  className: string;
}

export const MERGE_REQUEST_STATE_DISPLAY: Record<
  MergeRequestState,
  MergeRequestStateDisplay
> = {
  open: {
    label: "Open",
    icon: "GitPullRequestArrow",
    className: "text-success-foreground",
  },
  draft: {
    label: "Draft",
    icon: "GitPullRequestDraft",
    className: "text-subtle-foreground",
  },
  merged: {
    label: "Merged",
    icon: "GitMerge",
    className: "text-pr-merged",
  },
  closed: {
    label: "Closed",
    icon: "GitPullRequestClosed",
    className: "text-destructive-text",
  },
};

const ACTION_REASONS: readonly AttentionReason[] = [
  "pipeline_failed",
  "conflicts",
  "unresolved_discussions",
];

const ACTION_LABEL: Record<AttentionReason, string> = {
  review_requested: "Review requested",
  pipeline_failed: "Pipeline failed",
  conflicts: "Conflicts",
  unresolved_discussions: "Unresolved threads",
};

const PIPELINE_LABEL: Record<PipelineStatus, string> = {
  success: "Pipeline passed",
  failed: "Pipeline failed",
  running: "Pipeline running",
  pending: "Pipeline pending",
  canceled: "Pipeline canceled",
  skipped: "Pipeline skipped",
};

export type MergeRequestGlyph = "blocked" | "running" | null;

export type MergeRequestStepTone = "action" | "ready" | "waiting";

export interface MergeRequestStep {
  label: string;
  tone: MergeRequestStepTone;
}

export const MERGE_REQUEST_STEP_TONE_CLASS: Record<
  MergeRequestStepTone,
  string
> = {
  action: "text-destructive-text",
  ready: "text-success-foreground",
  waiting: "text-muted-foreground",
};

export function isLive(mergeRequest: MergeRequest): boolean {
  return mergeRequest.state === "open" || mergeRequest.state === "draft";
}

export function actionReasons(mergeRequest: MergeRequest): AttentionReason[] {
  return mergeRequest.attention.filter((reason) =>
    ACTION_REASONS.includes(reason),
  );
}

export function isPipelineRunning(mergeRequest: MergeRequest): boolean {
  const status = mergeRequest.pipeline?.status;
  return isLive(mergeRequest) && (status === "running" || status === "pending");
}

export function mergeRequestGlyph(
  mergeRequest: MergeRequest,
): MergeRequestGlyph {
  if (actionReasons(mergeRequest).length > 0) return "blocked";
  if (isPipelineRunning(mergeRequest)) return "running";
  return null;
}

export function mergeRequestStep(
  mergeRequest: MergeRequest,
): MergeRequestStep | null {
  if (!isLive(mergeRequest)) return null;
  const reason = actionReasons(mergeRequest)[0];
  if (reason !== undefined)
    return { label: ACTION_LABEL[reason], tone: "action" };
  if (mergeRequest.attention.includes("review_requested"))
    return { label: ACTION_LABEL.review_requested, tone: "action" };
  if (isPipelineRunning(mergeRequest))
    return {
      label: PIPELINE_LABEL[mergeRequest.pipeline?.status ?? "running"],
      tone: "waiting",
    };
  const { given, required } = mergeRequest.approvals;
  if (required > 0 && given < required)
    return { label: "Needs approval", tone: "waiting" };
  if (
    mergeRequest.state === "open" &&
    mergeRequest.pipeline?.status !== "failed"
  )
    return { label: "Ready to merge", tone: "ready" };
  return null;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function mergeRequestCounts(mergeRequest: MergeRequest): string[] {
  const { given, required } = mergeRequest.approvals;
  return [
    mergeRequest.pipeline === null
      ? null
      : PIPELINE_LABEL[mergeRequest.pipeline.status].toLowerCase(),
    required > 0
      ? describeApprovals({ given, required })
      : given > 0
        ? `✓ ${describeApprovals({ given, required })}`
        : null,
    mergeRequest.unresolvedDiscussions > 0
      ? plural(
          mergeRequest.unresolvedDiscussions,
          "unresolved thread",
          "unresolved threads",
        )
      : null,
    mergeRequest.hasConflicts && isLive(mergeRequest) ? "conflicts" : null,
  ].filter((part) => part !== null);
}

export function describeMergeRequestStatus(mergeRequest: MergeRequest): string {
  const state = MERGE_REQUEST_STATE_DISPLAY[mergeRequest.state].label;
  const step = mergeRequestStep(mergeRequest);
  return step === null ? state : `${state} · ${step.label}`;
}

export function mergeRequestBadgeLabel(mergeRequest: MergeRequest): string {
  return [
    `Merge request !${mergeRequest.iid}`,
    MERGE_REQUEST_STATE_DISPLAY[mergeRequest.state].label.toLowerCase(),
    ...actionReasons(mergeRequest).map((reason) =>
      ACTION_LABEL[reason].toLowerCase(),
    ),
    isPipelineRunning(mergeRequest) ? "pipeline running" : null,
  ]
    .filter((part) => part !== null)
    .join(", ");
}
