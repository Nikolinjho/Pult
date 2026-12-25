import { defineRpcContract } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  ENVIRONMENT_MERGE_REQUESTS_MAX_KEYS,
  MERGE_REQUESTS_TAG,
  SETTINGS_TAG,
  environmentMergeRequestTag,
  threadMergeRequestsTag,
  guideTag,
  mergeRequestTag,
  viewedTag,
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
    startThreadOnWatch: z.boolean(),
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

export const stageListSchema = z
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

export const hiddenStagesSchema = stageListSchema;
export const confirmStagesSchema = stageListSchema;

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
    hideMerged: z.boolean(),
    confirmStages: confirmStagesSchema,
  })
  .strict();
export type DisplaySettings = z.infer<typeof displaySettingsSchema>;

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  showOnThreadRows: true,
  openComments: "pult-diff",
  refreshIntervalMinutes: 2,
  hiddenStages: ["deploy", "verify"],
  collapseOlderThanDays: 30,
  hideMerged: false,
  confirmStages: ["deploy", "production", "release"],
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
    environment: z.string().min(1).nullable(),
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

export const mergeRequestOriginSchema = z.enum([
  "environment",
  "repository",
  "reference",
  "source",
]);
export type MergeRequestOrigin = z.infer<typeof mergeRequestOriginSchema>;

export const threadMergeRequestEntrySchema = z
  .object({
    mergeRequest: mergeRequestSchema,
    origins: z.array(mergeRequestOriginSchema).min(1),
    repositoryPath: z.string().min(1).nullable(),
    watch: watchStateSchema.nullable(),
  })
  .strict();
export type ThreadMergeRequestEntry = z.infer<
  typeof threadMergeRequestEntrySchema
>;

export const threadMergeRequestsSchema = z
  .object({
    threadId: z.string().min(1),
    environmentId: z.string().min(1).nullable(),
    mergeRequests: z.array(threadMergeRequestEntrySchema),
  })
  .strict();
export type ThreadMergeRequests = z.infer<typeof threadMergeRequestsSchema>;

export const threadMergeRequestBadgeSchema = z.discriminatedUnion("outcome", [
  z
    .object({
      outcome: z.literal("available"),
      mergeRequest: mergeRequestSchema,
      others: z.number().int().nonnegative(),
    })
    .strict(),
  z.object({ outcome: z.literal("absent") }).strict(),
  z.object({ outcome: z.literal("unknown") }).strict(),
]);
export type ThreadMergeRequestBadge = z.infer<
  typeof threadMergeRequestBadgeSchema
>;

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
  z
    .object({
      kind: z.literal("line"),
      newThread: z.literal(true).optional(),
      startLine: z.number().int().positive().optional(),
      path: z.string().min(1),
      side: z.enum(["old", "new"]),
      line: z.number().int().positive(),
      excerpt: z.string().max(20_000),
      question: nonBlankString.pipe(z.string().max(10_000)),
    })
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

export const JOB_VARIABLES_MAX = 50;
export const JOB_VARIABLE_VALUE_MAX_CHARS = 10_000;

export const jobVariableSchema = z
  .object({
    key: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be a variable name like KEY_1")
      .max(255),
    value: z.string().max(JOB_VARIABLE_VALUE_MAX_CHARS),
  })
  .strict();
export type JobVariable = z.infer<typeof jobVariableSchema>;

export const pipelineActionSchema = z.enum(["retry", "cancel", "run"]);
export type PipelineAction = z.infer<typeof pipelineActionSchema>;

export const CHANGES_MAX_FILES = 1000;
export const CHANGED_FILE_PATCH_MAX_CHARS = 400_000;

export const changedFileStatusSchema = z.enum([
  "added",
  "deleted",
  "renamed",
  "modified",
]);
export type ChangedFileStatus = z.infer<typeof changedFileStatusSchema>;

export const changedFileSchema = z
  .object({
    path: z.string().min(1),
    oldPath: z.string().min(1),
    status: changedFileStatusSchema,
    additions: z.number().int().nonnegative(),
    deletions: z.number().int().nonnegative(),
    patch: z.string().max(CHANGED_FILE_PATCH_MAX_CHARS),
    tooLarge: z.boolean(),
    fingerprint: z.string().min(1),
    viewed: z.boolean(),
    changedSinceViewed: z.boolean(),
  })
  .strict();
export type ChangedFile = z.infer<typeof changedFileSchema>;

export const viewedProgressSchema = z
  .object({
    viewed: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  })
  .strict();
export type ViewedProgress = z.infer<typeof viewedProgressSchema>;

export const mergeRequestChangesSchema = z
  .object({
    headSha: z.string().min(1).nullable(),
    files: z.array(changedFileSchema).max(CHANGES_MAX_FILES),
    complete: z.boolean(),
    progress: viewedProgressSchema,
  })
  .strict();
export type MergeRequestChanges = z.infer<typeof mergeRequestChangesSchema>;

export const GUIDE_DIFF_MAX_CHARS = 150_000;
export const GUIDE_STEPS_MAX = 30;
export const GUIDE_TEXT_MAX_CHARS = 2_000;

export const diffSideSchema = z.enum(["old", "new"]);
export type DiffSide = z.infer<typeof diffSideSchema>;

export const guideHunkSchema = z
  .object({ header: z.string(), patch: z.string() })
  .strict();
export type GuideHunk = z.infer<typeof guideHunkSchema>;

export const guideFileSchema = z
  .object({
    path: z.string().min(1),
    oldPath: z.string().min(1),
    hunks: z.array(guideHunkSchema).min(1),
  })
  .strict();
export type GuideFile = z.infer<typeof guideFileSchema>;

export const guideStepSchema = z
  .object({
    title: z.string().min(1).max(GUIDE_TEXT_MAX_CHARS),
    why: z.string().max(GUIDE_TEXT_MAX_CHARS),
    files: z.array(guideFileSchema).min(1),
  })
  .strict();
export type GuideStep = z.infer<typeof guideStepSchema>;

export const reviewGuideSchema = z
  .object({
    headSha: z.string().min(1),
    generatedAt: z.string().datetime(),
    generatedBy: z.string().min(1).nullable(),
    steps: z
      .array(guideStepSchema)
      .min(1)
      .max(GUIDE_STEPS_MAX + 1),
  })
  .strict();
export type ReviewGuide = z.infer<typeof reviewGuideSchema>;

export const guideStateSchema = z.discriminatedUnion("state", [
  z
    .object({ state: z.literal("none"), headSha: z.string().min(1).nullable() })
    .strict(),
  z
    .object({
      state: z.literal("generating"),
      headSha: z.string().min(1).nullable(),
      startedAt: z.string().datetime(),
      previous: reviewGuideSchema.nullable(),
    })
    .strict(),
  z
    .object({
      state: z.literal("ready"),
      headSha: z.string().min(1).nullable(),
      guide: reviewGuideSchema,
      stale: z.boolean(),
    })
    .strict(),
  z
    .object({
      state: z.literal("failed"),
      headSha: z.string().min(1).nullable(),
      message: z.string().min(1),
      previous: reviewGuideSchema.nullable(),
    })
    .strict(),
  z
    .object({
      state: z.literal("too_large"),
      headSha: z.string().min(1).nullable(),
      chars: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
      previous: reviewGuideSchema.nullable(),
    })
    .strict(),
]);
export type GuideState = z.infer<typeof guideStateSchema>;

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
        startThreadOnWatch: z.boolean(),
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
    experimental_description:
      "Update the supplied display settings and return the saved settings.",
    input: displaySettingsSchema.partial(),
    output: z.object({ display: displaySettingsSchema }).strict(),
  },
  dashboard: {
    experimental_description:
      "Cached merge requests for the relation filter, limited to applicationIds (null for every shown application) and ordered by sort: updated (newest activity first), created (newest first) or attention (merge requests that need you first, then newest activity). Merged requests follow the saved display filter unless includeHiddenMerged is true. Every merge request belongs to an application: its GitLab project. Also returns the shown applications, the needs-me count and sync state.",
    input: z
      .object({
        relation: relationFilterSchema,
        applicationIds: z.array(z.string().min(1)).max(500).nullable(),
        sort: sortSchema,
        includeHiddenMerged: z.boolean().optional(),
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
  threadMergeRequests: {
    experimental_description:
      "Merge requests from the environment's branch, repositories with completed file changes, and merge requests explicitly selected or successfully created in the thread. Forks and handoffs without their own matches use the source thread’s merge requests. Open and draft first, then merged and closed. Each entry includes its origin and watch state.",
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: threadMergeRequestsSchema,
    tags: ({ threadId }) => [
      threadMergeRequestsTag(threadId),
      MERGE_REQUESTS_TAG,
      SETTINGS_TAG,
    ],
  },
  threadMergeRequestBadges: {
    experimental_description:
      "The first merge request of each thread and how many more it has, from the last time the thread's merge requests were collected; unknown for threads never collected.",
    input: z
      .object({
        keys: z
          .array(z.string().min(1))
          .min(1)
          .max(ENVIRONMENT_MERGE_REQUESTS_MAX_KEYS),
      })
      .strict(),
    output: z.record(z.string(), threadMergeRequestBadgeSchema),
    keyTags: (key) => [
      threadMergeRequestsTag(key),
      MERGE_REQUESTS_TAG,
      SETTINGS_TAG,
    ],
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
      "For a selected line or range, send a question and excerpt with kind line. Set newThread to true with a null threadId to start a separate thread. Other tasks: start (work on or review it), discussion (fix a review comment, with its file and line) or job (fix a failed job, with a failure excerpt). threadId null uses the matching thread, or starts one in the application's project on the source branch. start with an existing thread sends nothing.",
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
  playJob: {
    experimental_description:
      "Run a manual job of the head pipeline with optional CI/CD variables. Jobs in a stage from the confirmStages display setting are refused unless confirm is true; the refusal names the environment and branch. Needs a token with api scope; GitLab's permission errors are returned as they are.",
    input: z
      .object({
        key: z.string().min(1),
        jobId: z.number().int().positive(),
        variables: z.array(jobVariableSchema).max(JOB_VARIABLES_MAX),
        confirm: z.boolean(),
      })
      .strict(),
    output: z.object({ job: jobSchema }).strict(),
  },
  cancelJob: {
    experimental_description:
      "Cancel a running, pending or created job. Needs a token with api scope.",
    input: z
      .object({ key: z.string().min(1), jobId: z.number().int().positive() })
      .strict(),
    output: z.object({ job: jobSchema }).strict(),
  },
  pipelineAction: {
    experimental_description:
      "Act on the merge request's head pipeline: retry (its failed and canceled jobs), cancel (its running jobs) or run (start a new merge request pipeline). Needs a token with api scope.",
    input: z
      .object({ key: z.string().min(1), action: pipelineActionSchema })
      .strict(),
    output: z.object({ pipeline: pipelineSummarySchema }).strict(),
  },
  changes: {
    experimental_description: `The merge request's changed files from GitLab's diffs API with their patches (at most ${CHANGES_MAX_FILES} files), each with the signed-in user's Viewed mark. A mark counts only while the file's diff is the one that was marked; after a push that changes the file, viewed is false and changedSinceViewed is true.`,
    input: keyInput,
    output: mergeRequestChangesSchema,
    tags: (input) => [mergeRequestTag(input.key), viewedTag(input.key)],
  },
  setViewed: {
    experimental_description:
      "Mark files of a merge request as viewed (or clear the marks) for the signed-in GitLab user. Marks are stored in Pult with the file's current diff fingerprint.",
    input: z
      .object({
        key: z.string().min(1),
        paths: z.array(z.string().min(1)).min(1).max(CHANGES_MAX_FILES),
        viewed: z.boolean(),
      })
      .strict(),
    output: z.object({ progress: viewedProgressSchema }).strict(),
  },
  viewedProgress: {
    experimental_description:
      "How many changed files of each merge request the signed-in user marked as viewed, from the last time its changes were read. null when its changes were never read.",
    input: z
      .object({
        keys: z.array(z.string().min(1)).min(1).max(WATCH_STATES_MAX_KEYS),
      })
      .strict(),
    output: z.record(z.string(), viewedProgressSchema.nullable()),
    keyTags: (key) => [viewedTag(key)],
  },
  guide: {
    experimental_description:
      "The review guide of a merge request: ordered reading steps, each with a title, why it comes at this point, and the files and hunks to read. Guides are cached per head commit; stale is true when the merge request got new commits since. Never starts generation.",
    input: keyInput,
    output: guideStateSchema,
    tags: (input) => [guideTag(input.key)],
  },
  generateGuide: {
    experimental_description: `Start generating the review guide with the default agent in a hidden helper thread, unless a guide for the current head commit exists (regenerate true replaces it). Returns at once with state generating; the guide RPC reports the result. Diffs over ${GUIDE_DIFF_MAX_CHARS} characters return too_large.`,
    input: z
      .object({ key: z.string().min(1), regenerate: z.boolean() })
      .strict(),
    output: guideStateSchema,
  },
  commentOnLine: {
    experimental_description:
      "Start a GitLab discussion on one line of the merge request's current diff. Supply headSha to reject comments after a push. side old comments on a removed line, new on an added or unchanged line. Needs a token with api scope.",
    input: z
      .object({
        key: z.string().min(1),
        path: z.string().min(1),
        oldPath: z.string().min(1),
        headSha: z.string().min(1).optional(),
        side: diffSideSchema,
        line: z.number().int().positive(),
        body: nonBlankString,
      })
      .strict(),
    output: z
      .object({
        discussionId: z.string().min(1),
        noteWebUrl: z.string().url(),
      })
      .strict(),
  },
});
