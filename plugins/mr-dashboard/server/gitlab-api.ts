import { z } from "zod";
import {
  DISCUSSION_BODY_MAX_CHARS,
  MERGE_REQUEST_DESCRIPTION_MAX_CHARS,
  type ApprovalsDetail,
  type JobStatus,
  type MergeRequestDiscussion,
  type MergeRequestJob,
  type MergeRequestState,
  type MergeRequestUser,
  type PipelineStatus,
  type PipelineSummary,
} from "../contract.js";
import { encodeProjectPath, type GitlabClient } from "./gitlab-client.js";

const userSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  name: z.string().nullable().optional(),
});

const authorSchema = z
  .object({ username: z.string(), name: z.string().nullable().optional() })
  .nullable()
  .optional();

const pipelineSchema = z
  .object({
    id: z.number().int().positive(),
    status: z.string(),
    web_url: z.string(),
  })
  .nullable()
  .optional();

export const listMergeRequestSchema = z.object({
  iid: z.number().int().positive(),
  title: z.string(),
  description: z.string().nullable().optional(),
  state: z.string(),
  draft: z.boolean().optional(),
  work_in_progress: z.boolean().optional(),
  source_branch: z.string(),
  target_branch: z.string(),
  created_at: z.string().optional(),
  updated_at: z.string(),
  web_url: z.string(),
  author: authorSchema,
  has_conflicts: z.boolean().optional(),
  references: z.object({ full: z.string() }).optional(),
});
export type GitlabListMergeRequest = z.infer<typeof listMergeRequestSchema>;

const singleMergeRequestSchema = listMergeRequestSchema.extend({
  head_pipeline: pipelineSchema,
  pipeline: pipelineSchema,
});

const approvalsSchema = z.object({
  approvals_required: z.number().int().nonnegative().nullable().optional(),
  approvals_left: z.number().int().nonnegative().nullable().optional(),
  approved_by: z
    .array(z.object({ user: authorSchema }))
    .nullable()
    .optional(),
});

const positionSchema = z
  .object({
    new_path: z.string().nullable().optional(),
    new_line: z.number().int().nullable().optional(),
    old_path: z.string().nullable().optional(),
    old_line: z.number().int().nullable().optional(),
  })
  .nullable()
  .optional();

const noteSchema = z.object({
  id: z.number().int().positive(),
  body: z.string().nullable().optional(),
  author: authorSchema,
  created_at: z.string(),
  system: z.boolean().optional(),
  resolvable: z.boolean().optional(),
  resolved: z.boolean().optional(),
  position: positionSchema,
});

const discussionSchema = z.object({
  id: z.string(),
  notes: z.array(noteSchema),
});
export type GitlabDiscussion = z.infer<typeof discussionSchema>;

export const ACTIVITY_DISCUSSION_PAGES = 5;

export async function fetchDiscussions(
  client: GitlabClient,
  projectPath: string,
  iid: number,
): Promise<{ discussions: GitlabDiscussion[]; complete: boolean }> {
  const { items, complete } = await client.paginate(
    `${mergeRequestPath(projectPath, iid)}/discussions`,
    discussionSchema,
    { maxPages: ACTIVITY_DISCUSSION_PAGES },
  );
  return { discussions: items, complete };
}

const jobSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  stage: z.string().nullable().optional(),
  status: z.string(),
  duration: z.number().nullable().optional(),
  web_url: z.string(),
  allow_failure: z.boolean().optional(),
});

const createdNoteSchema = z.object({ id: z.number().int().positive() });

export interface GitlabViewer {
  id: number;
  username: string;
  name: string;
}

export interface MergeRequestEnrichment {
  pipeline: PipelineSummary | null;
  hasConflicts: boolean;
  state: MergeRequestState;
  updatedAt: string;
  title: string;
}

export function toUser(
  value:
    | { username: string; name?: string | null | undefined }
    | null
    | undefined,
): MergeRequestUser {
  if (value === null || value === undefined) return { username: "", name: "" };
  return { username: value.username, name: value.name ?? value.username };
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

export function normalizeState(
  state: string,
  draft: boolean,
): MergeRequestState {
  if (state === "merged") return "merged";
  if (state === "opened") return draft ? "draft" : "open";
  return "closed";
}

export function normalizePipelineStatus(status: string): PipelineStatus | null {
  switch (status) {
    case "success":
      return "success";
    case "failed":
      return "failed";
    case "running":
    case "canceling":
      return "running";
    case "created":
    case "waiting_for_resource":
    case "preparing":
    case "pending":
    case "scheduled":
      return "pending";
    case "canceled":
      return "canceled";
    case "skipped":
    case "manual":
      return "skipped";
    default:
      return null;
  }
}

export function normalizeJobStatus(status: string): JobStatus {
  switch (status) {
    case "success":
    case "failed":
    case "running":
    case "pending":
    case "canceled":
    case "skipped":
    case "manual":
    case "created":
      return status;
    case "canceling":
      return "running";
    case "waiting_for_resource":
    case "preparing":
    case "scheduled":
      return "pending";
    default:
      return "created";
  }
}

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function pipelineSummary(
  raw: z.infer<typeof pipelineSchema>,
): PipelineSummary | null {
  if (raw === null || raw === undefined) return null;
  const status = normalizePipelineStatus(raw.status);
  if (status === null || !isValidUrl(raw.web_url)) return null;
  return { id: raw.id, status, webUrl: raw.web_url };
}

export function projectPathOf(item: GitlabListMergeRequest): string | null {
  const reference = item.references?.full;
  if (reference !== undefined) {
    const bang = reference.lastIndexOf("!");
    if (bang > 0) return reference.slice(0, bang);
  }
  const match = item.web_url.match(
    /^https?:\/\/[^/]+\/(.+?)\/-\/merge_requests\/\d+/,
  );
  return match?.[1] ?? null;
}

export function descriptionOf(item: GitlabListMergeRequest): string {
  return truncate(item.description ?? "", MERGE_REQUEST_DESCRIPTION_MAX_CHARS);
}

export function createdAtOf(item: GitlabListMergeRequest): string {
  return item.created_at ?? item.updated_at;
}

export function authorOf(item: GitlabListMergeRequest): MergeRequestUser {
  return toUser(item.author);
}

export function isDraft(item: GitlabListMergeRequest): boolean {
  return item.draft === true || item.work_in_progress === true;
}

function mergeRequestPath(projectPath: string, iid: number): string {
  return `/projects/${encodeProjectPath(projectPath)}/merge_requests/${iid}`;
}

export async function fetchViewer(client: GitlabClient): Promise<GitlabViewer> {
  const user = await client.json("/user", userSchema);
  return {
    id: user.id,
    username: user.username,
    name: user.name ?? user.username,
  };
}

export type RelationQuery =
  | { relation: "authored"; state: "opened" }
  | { relation: "authored"; state: "merged"; updatedAfter: string }
  | { relation: "review"; reviewerId: number }
  | { relation: "assigned" };

export async function fetchRelation(
  client: GitlabClient,
  query: RelationQuery,
  maxPages?: number,
): Promise<{ items: GitlabListMergeRequest[]; complete: boolean }> {
  const params: Record<string, string | number> =
    query.relation === "authored"
      ? query.state === "opened"
        ? { scope: "created_by_me", state: "opened" }
        : {
            scope: "created_by_me",
            state: "merged",
            updated_after: query.updatedAfter,
          }
      : query.relation === "review"
        ? { scope: "all", state: "opened", reviewer_id: query.reviewerId }
        : { scope: "assigned_to_me", state: "opened" };
  return client.paginate("/merge_requests", listMergeRequestSchema, {
    query: { ...params, order_by: "updated_at", sort: "desc" },
    ...(maxPages === undefined ? {} : { maxPages }),
  });
}

export async function fetchSingleMergeRequest(
  client: GitlabClient,
  projectPath: string,
  iid: number,
): Promise<{
  item: GitlabListMergeRequest;
  enrichment: MergeRequestEnrichment;
}> {
  const detail = await client.json(
    mergeRequestPath(projectPath, iid),
    singleMergeRequestSchema,
  );
  return {
    item: detail,
    enrichment: {
      pipeline: pipelineSummary(detail.head_pipeline ?? detail.pipeline),
      hasConflicts: detail.has_conflicts === true,
      state: normalizeState(detail.state, isDraft(detail)),
      updatedAt: detail.updated_at,
      title: detail.title,
    },
  };
}

export async function fetchApprovals(
  client: GitlabClient,
  projectPath: string,
  iid: number,
  viewerUsername: string | null,
): Promise<ApprovalsDetail> {
  const approvals = await client.json(
    `${mergeRequestPath(projectPath, iid)}/approvals`,
    approvalsSchema,
  );
  const approvedBy = (approvals.approved_by ?? [])
    .map((entry) => entry.user)
    .filter((user) => user !== null && user !== undefined)
    .map(toUser);
  const given = approvedBy.length;
  const required =
    approvals.approvals_required ??
    (approvals.approvals_left === null || approvals.approvals_left === undefined
      ? 0
      : given + approvals.approvals_left);
  return {
    given,
    required,
    approvedBy,
    approvedByMe:
      viewerUsername !== null &&
      approvedBy.some((user) => user.username === viewerUsername),
  };
}

export async function fetchUnresolvedDiscussions(
  client: GitlabClient,
  projectPath: string,
  iid: number,
  mergeRequestWebUrl: string,
): Promise<{ discussions: MergeRequestDiscussion[]; complete: boolean }> {
  const { items, complete } = await client.paginate(
    `${mergeRequestPath(projectPath, iid)}/discussions`,
    discussionSchema,
    { maxPages: 5 },
  );
  const discussions: MergeRequestDiscussion[] = [];
  for (const discussion of items) {
    const first = discussion.notes[0];
    if (first === undefined || first.system === true) continue;
    const resolvable = discussion.notes.some(
      (note) => note.resolvable === true,
    );
    if (!resolvable) continue;
    const resolved = discussion.notes
      .filter((note) => note.resolvable === true)
      .every((note) => note.resolved === true);
    if (resolved) continue;
    const position = first.position;
    const path = position?.new_path ?? position?.old_path ?? null;
    const line = position?.new_line ?? position?.old_line ?? null;
    discussions.push({
      id: discussion.id,
      noteId: first.id,
      author: toUser(first.author),
      body: truncate(first.body ?? "", DISCUSSION_BODY_MAX_CHARS),
      createdAt: first.created_at,
      noteWebUrl: `${mergeRequestWebUrl}#note_${first.id}`,
      notesCount: discussion.notes.length,
      position:
        path !== null && path.length > 0 && line !== null && line > 0
          ? { path, line }
          : null,
    });
  }
  return { discussions, complete };
}

export async function fetchPipelineJobs(
  client: GitlabClient,
  projectPath: string,
  pipelineId: number,
): Promise<MergeRequestJob[]> {
  const { items } = await client.paginate(
    `/projects/${encodeProjectPath(projectPath)}/pipelines/${pipelineId}/jobs`,
    jobSchema,
    { maxPages: 3 },
  );
  return items
    .filter((job) => isValidUrl(job.web_url))
    .map(toJob)
    .sort((left, right) => left.id - right.id);
}

function toJob(job: z.infer<typeof jobSchema>): MergeRequestJob {
  return {
    id: job.id,
    name: job.name,
    stage: job.stage ?? "",
    status: normalizeJobStatus(job.status),
    durationSeconds:
      job.duration === null || job.duration === undefined
        ? null
        : Math.max(0, job.duration),
    webUrl: job.web_url,
    allowFailure: job.allow_failure === true,
  };
}

export async function fetchJob(
  client: GitlabClient,
  projectPath: string,
  jobId: number,
): Promise<MergeRequestJob> {
  return toJob(
    await client.json(
      `/projects/${encodeProjectPath(projectPath)}/jobs/${jobId}`,
      jobSchema,
    ),
  );
}

export async function fetchJobTraceTail(
  client: GitlabClient,
  projectPath: string,
  jobId: number,
  maxBytes: number,
): Promise<{ text: string; truncated: boolean }> {
  return client.textTail(
    `/projects/${encodeProjectPath(projectPath)}/jobs/${jobId}/trace`,
    maxBytes,
  );
}

export async function retryJob(
  client: GitlabClient,
  projectPath: string,
  jobId: number,
): Promise<MergeRequestJob> {
  return toJob(
    await client.json(
      `/projects/${encodeProjectPath(projectPath)}/jobs/${jobId}/retry`,
      jobSchema,
      { method: "POST" },
    ),
  );
}

export async function approveMergeRequest(
  client: GitlabClient,
  projectPath: string,
  iid: number,
): Promise<void> {
  await client.json(
    `${mergeRequestPath(projectPath, iid)}/approve`,
    z.unknown(),
    {
      method: "POST",
    },
  );
}

export async function replyToDiscussion(
  client: GitlabClient,
  projectPath: string,
  iid: number,
  discussionId: string,
  body: string,
): Promise<number> {
  const note = await client.json(
    `${mergeRequestPath(projectPath, iid)}/discussions/${encodeURIComponent(discussionId)}/notes`,
    createdNoteSchema,
    { method: "POST", body: { body } },
  );
  return note.id;
}

export async function resolveDiscussion(
  client: GitlabClient,
  projectPath: string,
  iid: number,
  discussionId: string,
  resolved: boolean,
): Promise<void> {
  await client.json(
    `${mergeRequestPath(projectPath, iid)}/discussions/${encodeURIComponent(discussionId)}`,
    z.unknown(),
    { method: "PUT", query: { resolved } },
  );
}

export interface DiscussionNote {
  id: number;
  discussionId: string;
  author: MergeRequestUser;
  body: string;
  createdAt: string;
  noteWebUrl: string;
  startsDiscussion: boolean;
  unresolved: boolean;
  position: { path: string; line: number } | null;
}

export async function fetchDiscussionNotes(
  client: GitlabClient,
  projectPath: string,
  iid: number,
  mergeRequestWebUrl: string,
): Promise<{ notes: DiscussionNote[]; complete: boolean }> {
  const { items, complete } = await client.paginate(
    `${mergeRequestPath(projectPath, iid)}/discussions`,
    discussionSchema,
    { maxPages: 5 },
  );
  const notes: DiscussionNote[] = [];
  for (const discussion of items) {
    const resolvable = discussion.notes.filter(
      (note) => note.resolvable === true,
    );
    const unresolved =
      resolvable.length > 0 && !resolvable.every((note) => note.resolved);
    discussion.notes.forEach((note, index) => {
      if (note.system === true) return;
      const path = note.position?.new_path ?? note.position?.old_path ?? null;
      const line = note.position?.new_line ?? note.position?.old_line ?? null;
      notes.push({
        id: note.id,
        discussionId: discussion.id,
        author: toUser(note.author),
        body: truncate(note.body ?? "", DISCUSSION_BODY_MAX_CHARS),
        createdAt: note.created_at,
        noteWebUrl: `${mergeRequestWebUrl}#note_${note.id}`,
        startsDiscussion: index === 0,
        unresolved,
        position:
          path !== null && path.length > 0 && line !== null && line > 0
            ? { path, line }
            : null,
      });
    });
  }
  notes.sort((left, right) => left.id - right.id);
  return { notes, complete };
}
