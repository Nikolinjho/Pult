import { defineRpcContract } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  ENVIRONMENT_MERGE_REQUESTS_MAX_KEYS,
  MERGE_REQUESTS_TAG,
  SETTINGS_TAG,
  environmentMergeRequestTag,
  mergeRequestTag,
  watchTag,
} from "./read-contract.js";

export const MERGE_REQUEST_DESCRIPTION_MAX_CHARS = 20_000;
export const DISCUSSION_BODY_MAX_CHARS = 10_000;
export const JOB_TRACE_TAIL_MAX_BYTES = 64 * 1024;
export const WATCH_STATES_MAX_KEYS = 200;
export const FAST_REFRESH_INTERVAL_MS = 30_000;
export const AUTHORED_MERGED_WINDOW_DAYS = 7;

const nonBlankString = z
  .string()
  .refine((value) => value.trim().length > 0, "must not be blank");

export const sourceKindSchema = z.enum(["gitlab"]);
export type SourceKind = z.infer<typeof sourceKindSchema>;

export const sourceAuthSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("token") }).strict(),
  z
    .object({
      mode: z.literal("keychain"),
      service: nonBlankString,
      account: nonBlankString.nullable(),
    })
    .strict(),
]);
export type SourceAuth = z.infer<typeof sourceAuthSchema>;

export const sourceSchema = z
  .object({
    id: z.string().min(1),
    kind: sourceKindSchema,
    host: z.string().url(),
    auth: sourceAuthSchema,
  })
  .strict();
export type Source = z.infer<typeof sourceSchema>;

export const sourceErrorKindSchema = z.enum([
  "credentials",
  "unreachable",
  "unauthorized",
  "forbidden",
  "not_found",
  "other",
]);
export type SourceErrorKind = z.infer<typeof sourceErrorKindSchema>;

export const sourceErrorSchema = z
  .object({ kind: sourceErrorKindSchema, message: z.string().min(1) })
  .strict();
export type SourceError = z.infer<typeof sourceErrorSchema>;

export const userSchema = z
  .object({ username: z.string(), name: z.string() })
  .strict();
export type MergeRequestUser = z.infer<typeof userSchema>;

export const sourceConnectionSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("unknown") }).strict(),
  z
    .object({
      state: z.literal("connected"),
      user: userSchema,
      checkedAt: z.string().datetime(),
    })
    .strict(),
  z
    .object({
      state: z.literal("error"),
      error: sourceErrorSchema,
      checkedAt: z.string().datetime(),
    })
    .strict(),
]);
export type SourceConnection = z.infer<typeof sourceConnectionSchema>;

export const sourceStatusSchema = sourceSchema
  .extend({
    hasToken: z.boolean(),
    connection: sourceConnectionSchema,
    lastSyncedAt: z.string().datetime().nullable(),
  })
  .strict();
export type SourceStatus = z.infer<typeof sourceStatusSchema>;

export const applicationOriginSchema = z.enum([
  "project",
  "extra",
  "discovered",
]);
export type ApplicationOrigin = z.infer<typeof applicationOriginSchema>;

export const applicationSchema = z
  .object({
    id: z.string().min(1),
    sourceId: z.string().min(1),
    projectPath: z.string().min(1),
    name: z.string().min(1),
    projectId: z.string().nullable(),
    origin: applicationOriginSchema,
    showInDashboard: z.boolean(),
    watchByDefault: z.boolean(),
  })
  .strict();
export type Application = z.infer<typeof applicationSchema>;

export const openCommentsSchema = z.enum(["pult-diff", "source-site"]);
export type OpenComments = z.infer<typeof openCommentsSchema>;

export const REFRESH_INTERVAL_MINUTES = [2, 5, 15] as const;
export const refreshIntervalMinutesSchema = z.union([
  z.literal(2),
  z.literal(5),
  z.literal(15),
]);
export type RefreshIntervalMinutes = z.infer<
  typeof refreshIntervalMinutesSchema
>;

export const HIDDEN_STAGES_MAX = 50;
export const STAGE_NAME_MAX_CHARS = 100;
export const COLLAPSE_OLDER_THAN_DAYS_MAX = 3650;

export const hiddenStagesSchema = z
  .array(
    z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .max(STAGE_NAME_MAX_CHARS)
      .refine((value) => !value.includes(","), "must not contain a comma"),
  )
  .max(HIDDEN_STAGES_MAX)
  .transform((stages) => [...new Set(stages)]);

export const collapseOlderThanDaysSchema = z
  .number()
  .int()
  .min(0)
  .max(COLLAPSE_OLDER_THAN_DAYS_MAX);

export const displaySettingsSchema = z
  .object({
    showOnThreadRows: z.boolean(),
    openComments: openCommentsSchema,
    refreshIntervalMinutes: refreshIntervalMinutesSchema,
    hiddenStages: hiddenStagesSchema,
    collapseOlderThanDays: collapseOlderThanDaysSchema,
  })
  .strict();
export type DisplaySettings = z.infer<typeof displaySettingsSchema>;

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  showOnThreadRows: true,
  openComments: "pult-diff",
  refreshIntervalMinutes: 2,
  hiddenStages: ["deploy", "verify"],
  collapseOlderThanDays: 30,
};

export const sortSchema = z.enum(["updated", "created", "attention"]);
export type MergeRequestSort = z.infer<typeof sortSchema>;

export const relationSchema = z.enum(["authored", "review", "assigned"]);
export type MergeRequestRelation = z.infer<typeof relationSchema>;

export const relationFilterSchema = z.enum([
  "all",
  "mine",
  "review",
  "assigned",
]);
export type MergeRequestRelationFilter = z.infer<typeof relationFilterSchema>;

export const mergeRequestStateSchema = z.enum([
  "open",
  "draft",
  "merged",
  "closed",
]);
export type MergeRequestState = z.infer<typeof mergeRequestStateSchema>;

export const pipelineStatusSchema = z.enum([
  "success",
  "failed",
  "running",
  "pending",
  "canceled",
  "skipped",
]);
export type PipelineStatus = z.infer<typeof pipelineStatusSchema>;

export const pipelineSummarySchema = z
  .object({
    id: z.number().int().positive(),
    status: pipelineStatusSchema,
    webUrl: z.string().url(),
  })
  .strict();
export type PipelineSummary = z.infer<typeof pipelineSummarySchema>;

export const attentionReasonSchema = z.enum([
  "review_requested",
  "pipeline_failed",
  "conflicts",
  "unresolved_discussions",
]);
export type AttentionReason = z.infer<typeof attentionReasonSchema>;

export const needsMeSummarySchema = z
  .object({
    count: z.number().int().nonnegative(),
    review: z.number().int().nonnegative(),
    failedPipelines: z.number().int().nonnegative(),
    conflicts: z.number().int().nonnegative(),
    unresolvedDiscussions: z.number().int().nonnegative(),
  })
  .strict();
export type NeedsMeSummary = z.infer<typeof needsMeSummarySchema>;

export const mergeRequestSchema = z
  .object({
    key: z.string().min(1),
    sourceId: z.string().min(1),
    applicationId: z.string().min(1),
    projectPath: z.string().min(1),
    iid: z.number().int().positive(),
    webUrl: z.string().url(),
    title: z.string(),
    description: z.string().max(MERGE_REQUEST_DESCRIPTION_MAX_CHARS),
    author: userSchema,
    state: mergeRequestStateSchema,
    sourceBranch: z.string(),
    targetBranch: z.string(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    relations: z.array(relationSchema),
    pipeline: pipelineSummarySchema.nullable(),
    hasConflicts: z.boolean(),
    approvals: z
      .object({
        given: z.number().int().nonnegative(),
        required: z.number().int().nonnegative(),
      })
      .strict(),
    unresolvedDiscussions: z.number().int().nonnegative(),
    attention: z.array(attentionReasonSchema),
  })
  .strict();
export type MergeRequest = z.infer<typeof mergeRequestSchema>;

export const jobStatusSchema = z.enum([
  "created",
  "pending",
  "running",
  "success",
  "failed",
  "canceled",
  "skipped",
  "manual",
]);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export const jobSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string(),
    stage: z.string(),
    status: jobStatusSchema,
    durationSeconds: z.number().nonnegative().nullable(),
    webUrl: z.string().url(),
    allowFailure: z.boolean(),
  })
  .strict();
export type MergeRequestJob = z.infer<typeof jobSchema>;

export const discussionPositionSchema = z
  .object({ path: z.string().min(1), line: z.number().int().positive() })
  .strict();
export type DiscussionPosition = z.infer<typeof discussionPositionSchema>;

export const discussionSchema = z
  .object({
    id: z.string().min(1),
    noteId: z.number().int().positive(),
    author: userSchema,
    body: z.string().max(DISCUSSION_BODY_MAX_CHARS),
    createdAt: z.string().datetime({ offset: true }),
    noteWebUrl: z.string().url(),
    notesCount: z.number().int().positive(),
    position: discussionPositionSchema.nullable(),
  })
  .strict();
export type MergeRequestDiscussion = z.infer<typeof discussionSchema>;

export const ACTIVITY_ENTRIES_MAX = 500;
export const ACTIVITY_REPLIES_MAX = 50;
export const ACTIVITY_COMMITS_MAX = 50;
export const ACTIVITY_EVENT_TEXT_MAX_CHARS = 500;

export const activityFilterSchema = z.enum(["all", "comments", "history"]);
export type ActivityFilter = z.infer<typeof activityFilterSchema>;

export const activityEventKindSchema = z.enum([
  "commits",
  "approved",
  "unapproved",
  "draft",
  "ready",
  "merged",
  "closed",
  "reopened",
  "title",
  "description",
  "reviewers",
  "assignees",
  "branch",
  "resolved",
  "other",
]);
export type ActivityEventKind = z.infer<typeof activityEventKindSchema>;

export const activityNoteSchema = z
  .object({
    id: z.number().int().positive(),
    author: userSchema,
    body: z.string().max(DISCUSSION_BODY_MAX_CHARS),
    createdAt: z.string().datetime({ offset: true }),
    noteWebUrl: z.string().url(),
  })
  .strict();
export type ActivityNote = z.infer<typeof activityNoteSchema>;

export const activityCommitSchema = z
  .object({ sha: z.string().min(1).max(40), title: z.string() })
  .strict();
export type ActivityCommit = z.infer<typeof activityCommitSchema>;

export const activityCommentSchema = z
  .object({
    type: z.literal("comment"),
    id: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
    note: activityNoteSchema,
    replies: z.array(activityNoteSchema).max(ACTIVITY_REPLIES_MAX),
    repliesCount: z.number().int().nonnegative(),
    resolvable: z.boolean(),
    resolved: z.boolean(),
    position: discussionPositionSchema.nullable(),
  })
  .strict();
export type ActivityComment = z.infer<typeof activityCommentSchema>;

export const activityEventSchema = z
  .object({
    type: z.literal("event"),
    id: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
    kind: activityEventKindSchema,
    author: userSchema,
    text: z.string().max(ACTIVITY_EVENT_TEXT_MAX_CHARS),
    commits: z.array(activityCommitSchema).max(ACTIVITY_COMMITS_MAX),
    noteWebUrl: z.string().url(),
  })
  .strict();
export type ActivityEvent = z.infer<typeof activityEventSchema>;

export const activityEntrySchema = z.discriminatedUnion("type", [
  activityCommentSchema,
  activityEventSchema,
]);
export type ActivityEntry = z.infer<typeof activityEntrySchema>;

export const activitySchema = z
  .object({
    entries: z.array(activityEntrySchema).max(ACTIVITY_ENTRIES_MAX),
    complete: z.boolean(),
  })
  .strict();
export type MergeRequestActivity = z.infer<typeof activitySchema>;

export const approvalsDetailSchema = z
  .object({
    given: z.number().int().nonnegative(),
    required: z.number().int().nonnegative(),
    approvedBy: z.array(userSchema),
    approvedByMe: z.boolean(),
  })
  .strict();
export type ApprovalsDetail = z.infer<typeof approvalsDetailSchema>;

export const mergeRequestDetailSchema = z
  .object({
    mergeRequest: mergeRequestSchema,
    jobs: z.array(jobSchema),
    approvals: approvalsDetailSchema,
    discussions: z.array(discussionSchema),
  })
  .strict();
export type MergeRequestDetail = z.infer<typeof mergeRequestDetailSchema>;

export const jobTraceSchema = z
  .object({
    job: jobSchema,
    tail: z.string(),
    truncated: z.boolean(),
    failedLines: z.array(z.number().int().nonnegative()),
  })
  .strict();
export type JobTrace = z.infer<typeof jobTraceSchema>;

export const watchStateSchema = z
  .object({
    watching: z.boolean(),
    threadId: z.string().min(1).nullable(),
    updatedAt: z.string().datetime().nullable(),
  })
  .strict();
export type WatchState = z.infer<typeof watchStateSchema>;

export const environmentMergeRequestSchema = z.discriminatedUnion("outcome", [
  z
    .object({
      outcome: z.literal("available"),
      mergeRequest: mergeRequestSchema,
    })
    .strict(),
  z.object({ outcome: z.literal("absent") }).strict(),
]);
export type EnvironmentMergeRequest = z.infer<
  typeof environmentMergeRequestSchema
>;

export const threadMergeRequestSchema = z
  .object({
    threadId: z.string().min(1),
    environmentId: z.string().min(1).nullable(),
    mergeRequest: mergeRequestSchema.nullable(),
    watch: watchStateSchema.nullable(),
  })
  .strict();
export type ThreadMergeRequest = z.infer<typeof threadMergeRequestSchema>;

export const sourceSyncErrorSchema = z
  .object({
    sourceId: z.string().min(1),
    host: z.string(),
    error: sourceErrorSchema,
  })
  .strict();
export type SourceSyncError = z.infer<typeof sourceSyncErrorSchema>;

export const dashboardSchema = z
  .object({
    mergeRequests: z.array(mergeRequestSchema),
    applications: z.array(applicationSchema),
    needsMeCount: z.number().int().nonnegative(),
    lastSyncedAt: z.string().datetime().nullable(),
    syncing: z.boolean(),
    sourceErrors: z.array(sourceSyncErrorSchema),
    hasSources: z.boolean(),
  })
  .strict();
export type Dashboard = z.infer<typeof dashboardSchema>;

export const settingsViewSchema = z
  .object({
    sources: z.array(sourceStatusSchema),
    applications: z.array(applicationSchema),
    display: displaySettingsSchema,
  })
  .strict();
export type SettingsView = z.infer<typeof settingsViewSchema>;

export const syncResultSchema = z
  .object({
    sources: z.number().int().nonnegative(),
    mergeRequests: z.number().int().nonnegative(),
    errors: z.array(sourceSyncErrorSchema),
  })
  .strict();
export type SyncResult = z.infer<typeof syncResultSchema>;

export const mergeRequestThreadSchema = z
  .object({
    threadId: z.string().min(1),
    title: z.string(),
    environmentId: z.string().min(1),
  })
  .strict();
export type MergeRequestThread = z.infer<typeof mergeRequestThreadSchema>;

export const mergeRequestThreadLinkSchema = z
  .object({
    thread: mergeRequestThreadSchema.nullable(),
    projectId: z.string().nullable(),
  })
  .strict();
export type MergeRequestThreadLink = z.infer<
  typeof mergeRequestThreadLinkSchema
>;

export const agentRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("start") }).strict(),
  z
    .object({ kind: z.literal("discussion"), discussionId: z.string().min(1) })
    .strict(),
  z
    .object({ kind: z.literal("job"), jobId: z.number().int().positive() })
    .strict(),
]);
export type AgentRequest = z.infer<typeof agentRequestSchema>;

export const agentResultSchema = z
  .object({
    threadId: z.string().min(1),
    started: z.boolean(),
    sent: z.boolean(),
  })
  .strict();
export type AgentResult = z.infer<typeof agentResultSchema>;

export const DISCUSSION_DIFF_MAX_BYTES = 2 * 1024 * 1024;

export const discussionDiffSchema = z.discriminatedUnion("outcome", [
  z
    .object({
      outcome: z.literal("available"),
      path: z.string().min(1),
      patch: z.string(),
    })
    .strict(),
  z.object({ outcome: z.literal("not_changed") }).strict(),
  z
    .object({ outcome: z.literal("unavailable"), message: z.string().min(1) })
    .strict(),
]);
export type DiscussionDiff = z.infer<typeof discussionDiffSchema>;

const keyInput = z.object({ key: z.string().min(1) }).strict();
const okSchema = z.object({ ok: z.literal(true) }).strict();

export const mrDashboardRpcContract = defineRpcContract({
  settings: {
    experimental_description:
      "Sources with their connection status, applications (from Pult projects, added paths and every GitLab project with a synced merge request) and display settings.",
    input: z.null(),
    output: settingsViewSchema,
    tags: () => [SETTINGS_TAG],
  },
  saveSource: {
    experimental_description:
      "Create (sourceId null) or update a source. token null keeps the stored token; a string replaces it. Checks the connection before returning.",
    input: z
      .object({
        sourceId: z.string().min(1).nullable(),
        kind: sourceKindSchema,
        host: nonBlankString,
        auth: sourceAuthSchema,
        token: z.string().nullable(),
      })
      .strict(),
    output: z.object({ source: sourceStatusSchema }).strict(),
  },
  removeSource: {
    input: z.object({ sourceId: z.string().min(1) }).strict(),
    output: okSchema,
  },
  checkSource: {
    experimental_description:
      "Read the signed-in user from the source now and store the connection status.",
    input: z.object({ sourceId: z.string().min(1) }).strict(),
    output: z.object({ source: sourceStatusSchema }).strict(),
  },
  setApplication: {
    input: z
      .object({
        applicationId: z.string().min(1),
        showInDashboard: z.boolean(),
        watchByDefault: z.boolean(),
      })
      .strict(),
    output: z.object({ application: applicationSchema }).strict(),
  },
  addApplicationPath: {
    experimental_description:
      "Add a project path (group/sub/project) on a source as an extra application.",
    input: z
      .object({ sourceId: z.string().min(1), projectPath: nonBlankString })
      .strict(),
    output: z.object({ application: applicationSchema }).strict(),
  },
  removeApplicationPath: {
    experimental_description:
      "Remove an added application path. Applications from Pult projects or from synced merge requests cannot be removed; hide them instead.",
    input: z.object({ applicationId: z.string().min(1) }).strict(),
    output: okSchema,
  },
  setDisplay: {
    input: displaySettingsSchema,
    output: z.object({ display: displaySettingsSchema }).strict(),
  },
  dashboard: {
    experimental_description:
      "Cached merge requests for the relation filter, limited to applicationIds (null for every shown application) and ordered by sort: updated (newest activity first), created (newest first) or attention (merge requests that need you first, then newest activity). Every merge request belongs to an application: its GitLab project. Also returns the shown applications, the needs-me count and sync state.",
    input: z
      .object({
        relation: relationFilterSchema,
        applicationIds: z.array(z.string().min(1)).max(500).nullable(),
        sort: sortSchema,
      })
      .strict(),
    output: dashboardSchema,
    tags: () => [MERGE_REQUESTS_TAG, SETTINGS_TAG],
  },
  needsMeCount: {
    experimental_description:
      "Open merge requests in shown applications that need the signed-in user now: review requested, or authored with a failed pipeline, conflicts or unresolved threads started by others. Merge requests in Older (no activity for longer than the display setting) are left out. count is the number of merge requests; the other fields count them by reason, so one merge request can appear in several. The nav rail badge shows this count.",
    input: z.null(),
    output: needsMeSummarySchema,
    tags: () => [MERGE_REQUESTS_TAG, SETTINGS_TAG],
  },
  mergeRequest: {
    experimental_description:
      "Live detail of one merge request: head pipeline jobs, approvals and unresolved discussions.",
    input: keyInput,
    output: mergeRequestDetailSchema,
    tags: (input) => [mergeRequestTag(input.key)],
  },
  activity: {
    experimental_description:
      "The merge request's history like GitLab's Activity, oldest first: comment threads (resolved and unresolved, with their replies) and events from GitLab system notes (pushed commits with short SHAs and titles, approvals, draft and ready, merged, closed and reopened, title and description edits, reviewer and assignee changes, branch updates). filter comments keeps only threads, history only events. Reads at most the first 500 discussions; complete is false when the merge request has more.",
    input: z
      .object({ key: z.string().min(1), filter: activityFilterSchema })
      .strict(),
    output: activitySchema,
    tags: (input) => [mergeRequestTag(input.key)],
  },
  jobTrace: {
    experimental_description:
      "The bounded tail of a job log with the indices of failure lines.",
    input: z
      .object({ key: z.string().min(1), jobId: z.number().int().positive() })
      .strict(),
    output: jobTraceSchema,
  },
  retryJob: {
    input: z
      .object({ key: z.string().min(1), jobId: z.number().int().positive() })
      .strict(),
    output: z.object({ job: jobSchema }).strict(),
  },
  approve: {
    input: keyInput,
    output: z.object({ approvals: approvalsDetailSchema }).strict(),
  },
  replyToDiscussion: {
    input: z
      .object({
        key: z.string().min(1),
        discussionId: z.string().min(1),
        body: nonBlankString,
      })
      .strict(),
    output: z
      .object({
        noteId: z.number().int().positive(),
        noteWebUrl: z.string().url(),
      })
      .strict(),
  },
  resolveDiscussion: {
    input: z
      .object({
        key: z.string().min(1),
        discussionId: z.string().min(1),
        resolved: z.boolean(),
      })
      .strict(),
    output: okSchema,
  },
  watchStates: {
    experimental_description:
      "Watch state of each merge request key, with the thread that receives its updates.",
    input: z
      .object({
        keys: z.array(z.string().min(1)).min(1).max(WATCH_STATES_MAX_KEYS),
      })
      .strict(),
    output: z.record(z.string(), watchStateSchema),
    keyTags: (key) => [watchTag(key)],
  },
  setWatch: {
    input: z
      .object({
        key: z.string().min(1),
        watching: z.boolean(),
        threadId: z.string().min(1).nullable(),
      })
      .strict(),
    output: watchStateSchema,
  },
  mergeRequestForBranch: {
    experimental_description:
      "The cached merge request whose source branch is the branch in an application of the Pult project, preferring open ones.",
    input: z
      .object({ projectId: z.string().min(1), branch: z.string().min(1) })
      .strict(),
    output: z.object({ mergeRequest: mergeRequestSchema.nullable() }).strict(),
    tags: () => [MERGE_REQUESTS_TAG, SETTINGS_TAG],
  },
  environmentMergeRequests: {
    experimental_description:
      "The merge request for each environment's current branch in its application, keyed by environment id.",
    input: z
      .object({
        keys: z
          .array(z.string().min(1))
          .min(1)
          .max(ENVIRONMENT_MERGE_REQUESTS_MAX_KEYS),
      })
      .strict(),
    output: z.record(z.string(), environmentMergeRequestSchema),
    keyTags: (key) => [
      environmentMergeRequestTag(key),
      MERGE_REQUESTS_TAG,
      SETTINGS_TAG,
    ],
  },
  mergeRequestForThread: {
    experimental_description:
      "The merge request of a thread's environment, as its row badge and composer segment show it, with its watch state.",
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: threadMergeRequestSchema,
    tags: () => [MERGE_REQUESTS_TAG, SETTINGS_TAG],
  },
  mergeRequestThreads: {
    experimental_description:
      "For each merge request key, the newest thread whose environment is on the merge request's source branch in a Pult project of its application, and that project.",
    input: z
      .object({
        keys: z.array(z.string().min(1)).min(1).max(WATCH_STATES_MAX_KEYS),
      })
      .strict(),
    output: z.record(z.string(), mergeRequestThreadLinkSchema),
    keyTags: (key) => [mergeRequestTag(key), MERGE_REQUESTS_TAG],
  },
  askAgent: {
    experimental_description:
      "Send a merge request task to a thread's agent: start (work on or review it), discussion (fix a review comment, with its file and line) or job (fix a failed job, with a failure excerpt). threadId null uses the matching thread, or starts one in the application's project on the source branch. start with an existing thread sends nothing.",
    input: z
      .object({
        key: z.string().min(1),
        threadId: z.string().min(1).nullable(),
        request: agentRequestSchema,
      })
      .strict(),
    output: agentResultSchema,
  },
  discussionDiff: {
    experimental_description:
      "The patch of one file in an environment, compared with the merge request's target branch, read through the Git plugin. not_changed when the file has no changes there.",
    input: z
      .object({
        key: z.string().min(1),
        environmentId: z.string().min(1),
        path: z.string().min(1),
      })
      .strict(),
    output: discussionDiffSchema,
  },
  sync: {
    experimental_description:
      "Sync every relation of every source now and resolve when the cache is current.",
    input: z.null(),
    output: syncResultSchema,
  },
});
