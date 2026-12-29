import { usePanelLanguage } from "./language";
import { useState } from "react";
import { toast } from "sonner";
import {
  experimental_Icon as Icon,
  usePultNavigate,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  TreeItem,
  TreeView,
  treeLevelTextClass,
} from "@/components/ui/tree-view";
import { cn } from "@/lib/utils";
import {
  MERGE_REQUEST_DESCRIPTION_MAX_CHARS,
  type Application,
  type DisplaySettings,
  type MergeRequest,
  type MergeRequestDetail as Detail,
  type MergeRequestDiscussion,
  type MergeRequestJob,
  type MergeRequestThreadLink,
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
  useViewedProgress,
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
import { GitlabMarkdown } from "./GitlabMarkdown";
import { SectionLabel, useAskAgent, type PanelNavigate } from "./parts";
import { JobRowAction, PipelineActions, RunJobCard } from "./PipelineControls";
import { ViewedProgressMeter } from "./ReviewView";

export interface JobControls {
  busy: boolean;
  onRun: (job: MergeRequestJob) => void;
  onCancel: (job: MergeRequestJob) => void;
}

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
  const { t, ru } = usePanelLanguage();
  const detail = useMergeRequestDetail(mergeRequest.key);
  const { link } = useThreadLink(mergeRequest.key);
  const navigate = usePultNavigate();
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
    <div className="px-4 pt-2.5 pb-4">
      {onBack !== null ? (
        <Button
          size="sm"
          variant="ghost"
          className="-ml-2 mb-2 gap-1 text-muted-foreground @3xl:hidden"
          onClick={onBack}
        >
          <Icon name="ChevronLeft" className="size-3.5" />
          {t("Merge requests")}
        </Button>
      ) : null}
      <h2 className="text-sm font-medium wrap-anywhere text-foreground">
        {current.title}
      </h2>
      <p className="mt-0.5 text-xs wrap-anywhere text-muted-foreground">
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
        {relativeTime(current.updatedAt, now, ru)}
      </p>
      <DetailActions
        mergeRequest={current}
        link={link}
        approvedByMe={detail.data?.approvals.approvedByMe ?? false}
      />
      <WatchToggle
        mergeRequestKey={current.key}
        authored={current.relations.includes("authored")}
        link={link}
      />
      <ReviewLinks mergeRequestKey={current.key} onNavigate={onNavigate} />
      <DescriptionSection mergeRequest={current} />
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
            mergeRequest={current}
            detail={detail.data}
            hiddenStages={display?.hiddenStages ?? []}
            confirmStages={display?.confirmStages ?? []}
            now={now}
            onOpenJob={(jobId) =>
              onNavigate({ view: "job", key: current.key, jobId })
            }
            onOpenDiscussion={openDiscussion}
          />
          <ActivitySection
            mergeRequest={current}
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
  const { t } = usePanelLanguage();
  const navigate = usePultNavigate();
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
          {t("Open thread")}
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
          {reviewOnly ? t("Review with agent") : t("Start thread")}
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        onClick={() => navigate.openUrl(mergeRequest.webUrl)}
      >
        {t("Open on site ↗")}
      </Button>
      {mergeRequest.relations.includes("review") ? (
        <Button
          size="sm"
          variant="outline"
          disabled={approve.isPending || approvedByMe}
          onClick={() => {
            approve
              .mutate({ key: mergeRequest.key })
              .then(() => toast.success(t("Approved")))
              .catch((error: unknown) => toast.error(errorText(error)));
          }}
        >
          {approvedByMe ? t("Approved") : t("Approve")}
        </Button>
      ) : null}
    </div>
  );
}

function ReviewLinks({
  mergeRequestKey,
  onNavigate,
}: {
  mergeRequestKey: string;
  onNavigate: PanelNavigate;
}) {
  const { t } = usePanelLanguage();
  const progress =
    useViewedProgress([mergeRequestKey])[mergeRequestKey] ?? null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      <Button
        size="sm"
        variant="outline"
        className="gap-1.5"
        onClick={() =>
          onNavigate({ view: "review", key: mergeRequestKey, tab: "guide" })
        }
      >
        <Icon name="ListTree" className="size-3.5" />
        {t("Guide")}
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="gap-1.5"
        onClick={() =>
          onNavigate({ view: "review", key: mergeRequestKey, tab: "changes" })
        }
      >
        <Icon name="FileDiff" className="size-3.5" />
        {t("Changes")}
      </Button>
      {progress !== null && progress.total > 0 ? (
        <ViewedProgressMeter progress={progress} className="ml-1" />
      ) : null}
    </div>
  );
}

function missingThreadNote(
  authored: boolean,
  link: MergeRequestThreadLink | null,
): string {
  if (!authored || link === null) return ". No thread is on this branch yet";
  return link.projectId === null
    ? ". Add this project to Pult so that it can start a thread"
    : ". Pult starts a thread when the pipeline fails or conflicts appear";
}

function WatchToggle({
  mergeRequestKey,
  authored,
  link,
}: {
  mergeRequestKey: string;
  authored: boolean;
  link: MergeRequestThreadLink | null;
}) {
  const { t, ru } = usePanelLanguage();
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
        <span className="text-foreground">{t("Watch")}</span>
        {t(": wake the agent on pipeline failures and comments")}
        {watching && link?.thread != null
          ? ru
            ? ` в треде «${link.thread.title}»`
            : ` in “${link.thread.title}”`
          : watching && state?.threadId == null
            ? t(missingThreadNote(authored, link))
            : ""}
      </label>
    </div>
  );
}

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

const ROW_META_CLASS = "shrink-0 text-xs text-subtle-foreground tabular-nums";

function quietClass(status: MergeRequestJob["status"]): string | false {
  return QUIET_JOB_STATUSES.includes(status) && "text-muted-foreground";
}

function JobItem({
  job,
  level,
  onOpenJob,
  controls,
}: {
  job: MergeRequestJob;
  level: number;
  onOpenJob: (jobId: number) => void;
  controls: JobControls | null;
}) {
  const { t, ru } = usePanelLanguage();
  const allowedFailure = job.allowFailure && job.status === "failed";
  return (
    <TreeItem
      id={`job:${job.id}`}
      level={level}
      label={`${job.name}, ${t(job.status)}${allowedFailure ? t(", allowed to fail") : ""}`}
      onActivate={() => onOpenJob(job.id)}
      className={cn(treeLevelTextClass(level), quietClass(job.status))}
    >
      <StatusGlyph status={job.status} />
      <span className="min-w-0 wrap-anywhere">{job.name}</span>
      {allowedFailure ? (
        <span className="min-w-0 shrink truncate text-xs text-subtle-foreground">
          {t("allowed to fail")}
        </span>
      ) : null}
      <span className={cn("ml-auto", ROW_META_CLASS)}>
        {formatDuration(job.durationSeconds, ru)}
      </span>
      {controls !== null ? (
        <JobRowAction
          job={job}
          busy={controls.busy}
          onRun={controls.onRun}
          onCancel={controls.onCancel}
        />
      ) : null}
    </TreeItem>
  );
}

function GroupItem({
  stageName,
  group,
  onOpenJob,
  controls,
}: {
  stageName: string;
  group: JobGroup;
  onOpenJob: (jobId: number) => void;
  controls: JobControls | null;
}) {
  const { t, ru } = usePanelLanguage();
  const [open, setOpen] = useState(() => groupOpenByDefault(group));
  const failed = group.jobs.filter(
    (job) => job.status === "failed" && !job.allowFailure,
  ).length;
  return (
    <TreeItem
      id={`group:${stageName}:${group.name}`}
      level={2}
      label={
        ru
          ? `${group.name}, заданий — ${group.jobs.length}, ${t(group.status)}`
          : `${group.name}, ${group.jobs.length} jobs, ${group.status}`
      }
      expanded={open}
      onExpandedChange={setOpen}
      className={cn(treeLevelTextClass(2), quietClass(group.status))}
      group={group.jobs.map((job) => (
        <JobItem
          key={job.id}
          job={job}
          level={3}
          onOpenJob={onOpenJob}
          controls={controls}
        />
      ))}
    >
      <StatusGlyph status={group.status} />
      <span className="min-w-0 wrap-anywhere">{group.name}</span>
      <span className={ROW_META_CLASS}>×{group.jobs.length}</span>
      {failed > 0 ? (
        <span className={cn("ml-auto", ROW_META_CLASS)}>
          {ru ? `Ошибок — ${failed}` : `${failed} failed`}
        </span>
      ) : null}
    </TreeItem>
  );
}

function StageItem({
  stage,
  onOpenJob,
  controls,
}: {
  stage: PipelineStage;
  onOpenJob: (jobId: number) => void;
  controls: JobControls | null;
}) {
  const { t, ru } = usePanelLanguage();
  const [open, setOpen] = useState(() => stageOpenByDefault(stage));
  const name = stage.name.length > 0 ? stage.name : t("Jobs");
  const summary = `${t(stage.status)}${
    stage.allowedFailures > 0
      ? ru
        ? ` · допустимых ошибок — ${stage.allowedFailures}`
        : ` · ${stage.allowedFailures} allowed to fail`
      : ""
  }${stage.hidden ? t(" · hidden") : ""}`;
  const jobs = ru
    ? `Заданий — ${stage.jobCount}`
    : `${stage.jobCount} ${stage.jobCount === 1 ? "job" : "jobs"}`;
  return (
    <TreeItem
      id={`stage:${stage.name}`}
      level={1}
      label={`${name}, ${summary}, ${jobs}`}
      expanded={open}
      onExpandedChange={setOpen}
      className={treeLevelTextClass(1)}
      group={stage.groups.map((group) =>
        group.jobs.length === 1 ? (
          <JobItem
            key={group.jobs[0]!.id}
            job={group.jobs[0]!}
            level={2}
            onOpenJob={onOpenJob}
            controls={controls}
          />
        ) : (
          <GroupItem
            key={group.name}
            stageName={stage.name}
            group={group}
            onOpenJob={onOpenJob}
            controls={controls}
          />
        ),
      )}
    >
      <StatusGlyph status={stage.status} />
      <span className="min-w-0 wrap-anywhere">{name}</span>
      <span className="min-w-0 truncate text-xs font-normal text-muted-foreground">
        {summary}
      </span>
      <span className={cn("ml-auto font-normal", ROW_META_CLASS)}>{jobs}</span>
    </TreeItem>
  );
}

export function PipelineStages({
  jobs,
  hiddenStages,
  onOpenJob,
  controls = null,
}: {
  jobs: readonly MergeRequestJob[];
  hiddenStages: readonly string[];
  onOpenJob: (jobId: number) => void;
  controls?: JobControls | null;
}) {
  const { t } = usePanelLanguage();
  const stages = groupPipelineJobs(jobs, hiddenStages);
  return (
    <TreeView label={t("Pipeline stages")} className="-mx-1">
      {stages.map((stage) => (
        <StageItem
          key={stage.name}
          stage={stage}
          onOpenJob={onOpenJob}
          controls={controls}
        />
      ))}
    </TreeView>
  );
}

function DescriptionSection({ mergeRequest }: { mergeRequest: MergeRequest }) {
  const { t } = usePanelLanguage();
  const [open, setOpen] = useState(true);
  const navigate = usePultNavigate();
  const description = mergeRequest.description;
  const truncated = description.length >= MERGE_REQUEST_DESCRIPTION_MAX_CHARS;
  return (
    <section aria-label={t("Description")}>
      <h3 className="mt-4 mb-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="-ml-0.5 flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <Icon
            name="ChevronRight"
            className={cn(
              "size-3 shrink-0 transition-transform motion-reduce:transition-none",
              open && "rotate-90",
            )}
          />
          {t("Description")}
        </button>
      </h3>
      {!open ? null : description.trim().length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("No description")}</p>
      ) : (
        <>
          <GitlabMarkdown
            body={description}
            mergeRequest={mergeRequest}
            size="compact"
          />
          {truncated ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {t("The description is cut short.")}{" "}
              <button
                type="button"
                className="text-foreground hover:underline"
                onClick={() => navigate.openUrl(mergeRequest.webUrl)}
              >
                {t("Open on site ↗")}
              </button>
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

function DetailSections({
  mergeRequest,
  detail,
  hiddenStages,
  confirmStages,
  now,
  onOpenJob,
  onOpenDiscussion,
}: {
  mergeRequest: MergeRequest;
  detail: Detail;
  hiddenStages: readonly string[];
  confirmStages: readonly string[];
  now: number;
  onOpenJob: (jobId: number) => void;
  onOpenDiscussion: (discussion: MergeRequestDiscussion) => void;
}) {
  const { t, ru } = usePanelLanguage();
  const approvals = detail.approvals;
  const [running, setRunning] = useState<MergeRequestJob | null>(null);
  const cancel = useMrDashboardMutation("cancelJob");
  const controls: JobControls = {
    busy: cancel.isPending,
    onRun: setRunning,
    onCancel: (job) => {
      cancel
        .mutate({ key: mergeRequest.key, jobId: job.id })
        .then(() =>
          toast.success(
            ru ? `Задание ${job.name} отменено` : `${job.name} canceled`,
          ),
        )
        .catch((error: unknown) => toast.error(errorText(error)));
    },
  };
  return (
    <>
      <div className="mt-4 mb-1.5 flex flex-wrap items-center gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">
          {t("Pipeline")}
        </h3>
        <div className="ml-auto">
          <PipelineActions mergeRequest={mergeRequest} jobs={detail.jobs} />
        </div>
      </div>
      {detail.jobs.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("No pipeline jobs")}</p>
      ) : (
        <PipelineStages
          jobs={detail.jobs}
          hiddenStages={hiddenStages}
          onOpenJob={onOpenJob}
          controls={controls}
        />
      )}
      {running !== null ? (
        <RunJobCard
          key={running.id}
          mergeRequest={mergeRequest}
          job={running}
          confirmStages={confirmStages}
          onClose={() => setRunning(null)}
        />
      ) : null}
      <SectionLabel>{t("Approvals")}</SectionLabel>
      <p className="text-sm">
        <span
          className="tabular-nums"
          aria-label={describeApprovals(approvals, ru)}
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
        {t("Unresolved discussions")} ({detail.discussions.length})
      </SectionLabel>
      {detail.discussions.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("None")}</p>
      ) : (
        <ul className="space-y-1.5">
          {detail.discussions.map((discussion) => (
            <li
              key={discussion.id}
              className="rounded-lg bg-muted/40 transition-colors hover:bg-state-hover"
            >
              <button
                type="button"
                onClick={() => onOpenDiscussion(discussion)}
                className="flex w-full min-w-0 flex-wrap items-center gap-1.5 rounded-t-lg px-2 pt-2 text-left text-xs text-muted-foreground"
              >
                <span className="min-w-0 font-medium wrap-anywhere text-foreground">
                  {discussion.author.name || discussion.author.username}
                </span>
                {discussion.position !== null ? (
                  <code className="min-w-0 font-mono wrap-anywhere text-subtle-foreground">
                    {discussion.position.path}:{discussion.position.line}
                  </code>
                ) : null}
                <span className="ml-auto shrink-0 tabular-nums">
                  {relativeTime(discussion.createdAt, now, ru)} ›
                </span>
              </button>
              <GitlabMarkdown
                body={discussion.body}
                mergeRequest={mergeRequest}
                size="compact"
                className="cursor-pointer px-2 pt-1 pb-2"
                onActivate={() => onOpenDiscussion(discussion)}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
