import { useId, useState } from "react";
import { toast } from "sonner";
import { experimental_Icon as Icon, useBbNavigate } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type {
  Application,
  DisplaySettings,
  MergeRequest,
  MergeRequestDetail as Detail,
  MergeRequestDiscussion,
  MergeRequestJob,
  MergeRequestThreadLink,
} from "../../contract";
import {
  QUIET_JOB_STATUSES,
  describeApprovals,
  formatApprovals,
  groupOpenByDefault,
  groupPipelineJobs,
  stageOpenByDefault,
  type JobGroup,
  type PipelineStage,
} from "../../merge-request-view";
import {
  errorText,
  useMergeRequestDetail,
  useMrDashboardMutation,
  useThreadLink,
  useWatchState,
} from "../queries";
import {
  TONE_TEXT,
  formatDuration,
  jobGlyph,
  relativeTime,
  stateTone,
} from "./format";
import { ActivitySection } from "./ActivitySection";
import { SectionLabel, useAskAgent, type PanelNavigate } from "./parts";

export type DiscussionTarget = { kind: "diff" } | { kind: "site"; url: string };

export function discussionTarget(input: {
  discussion: Pick<MergeRequestDiscussion, "position" | "noteWebUrl">;
  display: Pick<DisplaySettings, "openComments"> | null;
  link: MergeRequestThreadLink | null;
}): DiscussionTarget {
  if (
    input.display?.openComments === "source-site" ||
    input.discussion.position === null ||
    input.link?.thread == null
  )
    return { kind: "site", url: input.discussion.noteWebUrl };
  return { kind: "diff" };
}

export function MergeRequestDetail({
  mergeRequest,
  application,
  display,
  now,
  onNavigate,
  onBack,
}: {
  mergeRequest: MergeRequest;
  application: Application | null;
  display: DisplaySettings | null;
  now: number;
  onNavigate: PanelNavigate;
  onBack: (() => void) | null;
}) {
  const detail = useMergeRequestDetail(mergeRequest.key);
  const { link } = useThreadLink(mergeRequest.key);
  const navigate = useBbNavigate();
  const openDiscussion = (discussion: MergeRequestDiscussion) => {
    const target = discussionTarget({ discussion, display, link });
    if (target.kind === "site") navigate.openUrl(target.url);
    else
      onNavigate({
        view: "discussion",
        key: mergeRequest.key,
        discussionId: discussion.id,
      });
  };
  const current = detail.data?.mergeRequest ?? mergeRequest;
  return (
    <div className="p-4">
      {onBack !== null ? (
        <Button
          size="sm"
          variant="ghost"
          className="-ml-2 mb-2 gap-1 text-muted-foreground @3xl:hidden"
          onClick={onBack}
        >
          <Icon name="ChevronLeft" className="size-3.5" />
          Merge requests
        </Button>
      ) : null}
      <h2 className="text-sm font-medium text-foreground">{current.title}</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {application?.name ?? current.projectPath}
        {" · "}
        <span
          className={cn("tabular-nums", TONE_TEXT[stateTone(current.state)])}
        >
          !{current.iid}
        </span>
        {" · "}
        {current.sourceBranch} → {current.targetBranch}
        {" · "}
        {relativeTime(current.updatedAt, now)}
      </p>
      <DetailActions
        mergeRequest={current}
        link={link}
        approvedByMe={detail.data?.approvals.approvedByMe ?? false}
      />
      <WatchToggle mergeRequestKey={current.key} link={link} />
      {detail.data === undefined ? (
        detail.error !== null ? (
          <p className="mt-4 text-xs text-destructive-text" role="alert">
            {errorText(detail.error)}
          </p>
        ) : (
          <div className="mt-4 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        )
      ) : (
        <>
          <DetailSections
            detail={detail.data}
            hiddenStages={display?.hiddenStages ?? []}
            now={now}
            onOpenJob={(jobId) =>
              onNavigate({ view: "job", key: current.key, jobId })
            }
            onOpenDiscussion={openDiscussion}
          />
          <ActivitySection
            mergeRequestKey={current.key}
            now={now}
            onOpenComment={(comment) => {
              const open = detail.data?.discussions.find(
                (discussion) => discussion.id === comment.id,
              );
              if (open !== undefined) openDiscussion(open);
              else navigate.openUrl(comment.note.noteWebUrl);
            }}
          />
        </>
      )}
    </div>
  );
}

function DetailActions({
  mergeRequest,
  link,
  approvedByMe,
}: {
  mergeRequest: MergeRequest;
  link: MergeRequestThreadLink | null;
  approvedByMe: boolean;
}) {
  const navigate = useBbNavigate();
  const agent = useAskAgent();
  const approve = useMrDashboardMutation("approve");
  const thread = link?.thread ?? null;
  const reviewOnly =
    mergeRequest.relations.includes("review") &&
    !mergeRequest.relations.includes("authored");
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {thread !== null ? (
        <Button size="sm" onClick={() => navigate.toThread(thread.threadId)}>
          Open thread
        </Button>
      ) : (
        <Button
          size="sm"
          disabled={agent.isPending || link?.projectId == null}
          onClick={() => {
            void agent.ask({
              key: mergeRequest.key,
              threadId: null,
              request: { kind: "start" },
              openThread: true,
            });
          }}
        >
          {reviewOnly ? "Review with agent" : "Start thread"}
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        onClick={() => navigate.openUrl(mergeRequest.webUrl)}
      >
        Open on site ↗
      </Button>
      {mergeRequest.relations.includes("review") ? (
        <Button
          size="sm"
          variant="outline"
          disabled={approve.isPending || approvedByMe}
          onClick={() => {
            approve
              .mutate({ key: mergeRequest.key })
              .then(() => toast.success("Approved"))
              .catch((error: unknown) => toast.error(errorText(error)));
          }}
        >
          {approvedByMe ? "Approved" : "Approve"}
        </Button>
      ) : null}
    </div>
  );
}

function WatchToggle({
  mergeRequestKey,
  link,
}: {
  mergeRequestKey: string;
  link: MergeRequestThreadLink | null;
}) {
  const state = useWatchState(mergeRequestKey);
  const setWatch = useMrDashboardMutation("setWatch");
  const watching = state?.watching === true;
  const id = `mr-watch-${mergeRequestKey}`;
  return (
    <div className="mt-3 flex items-start gap-2">
      <Switch
        id={id}
        checked={watching}
        disabled={state === null || setWatch.isPending}
        onCheckedChange={(next) => {
          setWatch
            .mutate({
              key: mergeRequestKey,
              watching: next,
              threadId: next
                ? (link?.thread?.threadId ?? state?.threadId ?? null)
                : (state?.threadId ?? null),
            })
            .catch((error: unknown) => toast.error(errorText(error)));
        }}
      />
      <label htmlFor={id} className="text-xs text-muted-foreground">
        <span className="text-foreground">Watch</span>: wake the agent on
        pipeline failures and comments
        {watching && link?.thread != null
          ? ` in “${link.thread.title}”`
          : watching && state?.threadId == null
            ? ". No thread is on this branch yet"
            : ""}
      </label>
    </div>
  );
}

const ROW_CLASS =
  "flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-state-hover";

function StatusGlyph({ status }: { status: MergeRequestJob["status"] }) {
  const glyph = jobGlyph(status);
  return (
    <span
      aria-hidden
      className={cn("w-3 shrink-0 text-center", TONE_TEXT[glyph.tone])}
    >
      {glyph.glyph}
    </span>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <Icon
      name="ChevronDown"
      className={cn(
        "size-3 shrink-0 text-subtle-foreground transition-transform",
        !open && "-rotate-90",
      )}
    />
  );
}

function JobRow({
  job,
  label,
  onOpenJob,
}: {
  job: MergeRequestJob;
  label: string;
  onOpenJob: (jobId: number) => void;
}) {
  const quiet = QUIET_JOB_STATUSES.includes(job.status);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpenJob(job.id)}
        aria-label={`${job.name}, ${job.status}${job.allowFailure && job.status === "failed" ? ", allowed to fail" : ""}`}
        className={cn(ROW_CLASS, "text-sm", quiet && "text-muted-foreground")}
      >
        <StatusGlyph status={job.status} />
        <span className="min-w-0 truncate">{label}</span>
        {job.allowFailure && job.status === "failed" ? (
          <span className="shrink-0 text-xs text-subtle-foreground">
            allowed to fail
          </span>
        ) : null}
        <span className="ml-auto shrink-0 text-xs text-subtle-foreground tabular-nums">
          {formatDuration(job.durationSeconds)} ›
        </span>
      </button>
    </li>
  );
}

function GroupRow({
  group,
  onOpenJob,
}: {
  group: JobGroup;
  onOpenJob: (jobId: number) => void;
}) {
  const [open, setOpen] = useState(() => groupOpenByDefault(group));
  const failed = group.jobs.filter(
    (job) => job.status === "failed" && !job.allowFailure,
  ).length;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${group.name}, ${group.jobs.length} jobs, ${group.status}`}
        onClick={() => setOpen(!open)}
        className={cn(
          ROW_CLASS,
          "text-sm",
          QUIET_JOB_STATUSES.includes(group.status) && "text-muted-foreground",
        )}
      >
        <StatusGlyph status={group.status} />
        <span className="min-w-0 truncate">{group.name}</span>
        <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">
          ×{group.jobs.length}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-subtle-foreground tabular-nums">
          {failed > 0 ? `${failed} failed` : null}
          <Chevron open={open} />
        </span>
      </button>
      {open ? (
        <ul className="ml-4 border-l border-border pl-1">
          {group.jobs.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              label={job.name}
              onOpenJob={onOpenJob}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function StageSection({
  stage,
  onOpenJob,
}: {
  stage: PipelineStage;
  onOpenJob: (jobId: number) => void;
}) {
  const [open, setOpen] = useState(() => stageOpenByDefault(stage));
  const id = useId();
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className={cn(ROW_CLASS, "text-xs")}
      >
        <Chevron open={open} />
        <StatusGlyph status={stage.status} />
        <span className="min-w-0 truncate font-medium text-foreground">
          {stage.name.length > 0 ? stage.name : "Jobs"}
        </span>
        <span className="min-w-0 truncate text-muted-foreground">
          {stage.status}
          {stage.allowedFailures > 0
            ? ` · ${stage.allowedFailures} allowed to fail`
            : ""}
          {stage.hidden ? " · hidden" : ""}
        </span>
        <span className="ml-auto shrink-0 text-subtle-foreground tabular-nums">
          {stage.jobCount} {stage.jobCount === 1 ? "job" : "jobs"}
        </span>
      </button>
      {open ? (
        <ul id={id} className="mb-1 ml-2.5 pl-1">
          {stage.groups.map((group) =>
            group.jobs.length === 1 ? (
              <JobRow
                key={group.jobs[0]!.id}
                job={group.jobs[0]!}
                label={group.jobs[0]!.name}
                onOpenJob={onOpenJob}
              />
            ) : (
              <GroupRow
                key={group.name}
                group={group}
                onOpenJob={onOpenJob}
              />
            ),
          )}
        </ul>
      ) : null}
    </li>
  );
}

export function PipelineStages({
  jobs,
  hiddenStages,
  onOpenJob,
}: {
  jobs: readonly MergeRequestJob[];
  hiddenStages: readonly string[];
  onOpenJob: (jobId: number) => void;
}) {
  const stages = groupPipelineJobs(jobs, hiddenStages);
  return (
    <ul aria-label="Pipeline stages">
      {stages.map((stage) => (
        <StageSection key={stage.name} stage={stage} onOpenJob={onOpenJob} />
      ))}
    </ul>
  );
}

function DetailSections({
  detail,
  hiddenStages,
  now,
  onOpenJob,
  onOpenDiscussion,
}: {
  detail: Detail;
  hiddenStages: readonly string[];
  now: number;
  onOpenJob: (jobId: number) => void;
  onOpenDiscussion: (discussion: MergeRequestDiscussion) => void;
}) {
  const approvals = detail.approvals;
  return (
    <>
      <SectionLabel>Pipeline</SectionLabel>
      {detail.jobs.length === 0 ? (
        <p className="text-xs text-muted-foreground">No pipeline jobs</p>
      ) : (
        <PipelineStages
          jobs={detail.jobs}
          hiddenStages={hiddenStages}
          onOpenJob={onOpenJob}
        />
      )}
      <SectionLabel>Approvals</SectionLabel>
      <p className="text-sm">
        <span
          className="tabular-nums"
          aria-label={describeApprovals(approvals)}
        >
          {formatApprovals(approvals)}
        </span>
        {approvals.approvedBy.length > 0 ? (
          <span className="text-xs text-muted-foreground">
            {" · "}
            {approvals.approvedBy
              .map((user) => user.name || user.username)
              .join(", ")}
          </span>
        ) : null}
      </p>
      <SectionLabel>
        Unresolved discussions ({detail.discussions.length})
      </SectionLabel>
      {detail.discussions.length === 0 ? (
        <p className="text-xs text-muted-foreground">None</p>
      ) : (
        <ul className="space-y-1.5">
          {detail.discussions.map((discussion) => (
            <li key={discussion.id}>
              <button
                type="button"
                onClick={() => onOpenDiscussion(discussion)}
                className="block w-full rounded-lg border border-border p-2 text-left hover:bg-state-hover"
              >
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="shrink-0 font-medium text-foreground">
                    {discussion.author.name || discussion.author.username}
                  </span>
                  {discussion.position !== null ? (
                    <code className="min-w-0 truncate font-mono text-subtle-foreground">
                      {discussion.position.path}:{discussion.position.line}
                    </code>
                  ) : null}
                  <span className="ml-auto shrink-0 tabular-nums">
                    {relativeTime(discussion.createdAt, now)} ›
                  </span>
                </span>
                <span className="mt-1 line-clamp-3 block text-sm whitespace-pre-line text-foreground">
                  {discussion.body}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
