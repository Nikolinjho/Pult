/**
 * The plugin RPC a merge request plugin implements so the Diff tab can show
 * a thread's merge requests next to its local changes. Only Pult's bundled
 * git and MR dashboard plugins use it; see docs/api_to_audit.md.
 *
 * The provider registers this contract with `experimental_discoverable`, and
 * the consumer finds it with
 * `pult.sdk.plugins.experimental_discoverRpc({ method: internal_DO_NOT_USE_MERGE_REQUEST_DIFF_DISCOVERY_METHOD })`.
 * The provider invalidates {@link internal_DO_NOT_USE_mergeRequestDiffTags}
 * when its merge requests, diffs or Viewed marks change.
 */
import { z } from "zod";
import { defineRpcContract } from "./rpc-contract.js";

/** The method a consumer passes to `experimental_discoverRpc` to find providers. */
export const internal_DO_NOT_USE_MERGE_REQUEST_DIFF_DISCOVERY_METHOD =
  "internal_DO_NOT_USE_threadMergeRequests";

/** At most this many files come back from one merge request diff. */
export const internal_DO_NOT_USE_MERGE_REQUEST_DIFF_MAX_FILES = 1000;

/** Read tags the provider invalidates. */
export const internal_DO_NOT_USE_mergeRequestDiffTags = {
  /** Every thread's merge request list. */
  mergeRequests: "merge-requests",
  /** The provider's settings, which change which merge requests resolve. */
  settings: "settings",
  /** One thread's merge request list. */
  thread: (threadId: string) => `thread-merge-requests:${threadId}`,
  /** One merge request's diff. */
  mergeRequest: (key: string) => `merge-request:${key}`,
  /** One merge request's Viewed marks. */
  viewed: (key: string) => `viewed:${key}`,
} as const;

export const internal_DO_NOT_USE_threadMergeRequestSchema = z
  .object({
    /** Opaque, stable id of the merge request within its provider. */
    key: z.string().min(1),
    /** Project-qualified reference, such as `group/app!7`. */
    reference: z.string().min(1),
    iid: z.number().int().positive(),
    title: z.string(),
    state: z.enum(["open", "draft", "merged", "closed"]),
    /** Waiting on the viewer: a review request, failed pipeline, conflicts or unresolved threads. */
    needsAttention: z.boolean(),
    /** Its head pipeline is running. */
    pipelineRunning: z.boolean(),
    webUrl: z.string().min(1),
    sourceBranch: z.string(),
    targetBranch: z.string(),
    /** Host path of the thread's repository it was found in, or null when found only by reference. */
    repositoryPath: z.string().min(1).nullable(),
    isInherited: z.boolean().default(false),
  })
  .strict();
export type InternalDoNotUseThreadMergeRequest = z.infer<
  typeof internal_DO_NOT_USE_threadMergeRequestSchema
>;

export const internal_DO_NOT_USE_mergeRequestDiffFileSchema = z
  .object({
    path: z.string().min(1),
    oldPath: z.string().min(1),
    status: z.enum(["added", "modified", "deleted", "renamed"]),
    additions: z.number().int().nonnegative(),
    deletions: z.number().int().nonnegative(),
    /** The file's hunks, empty when `tooLarge`. */
    patch: z.string(),
    tooLarge: z.boolean(),
    /** Changes whenever the file's diff changes; a Viewed mark is kept per fingerprint. */
    fingerprint: z.string().min(1),
    viewed: z.boolean(),
    /** Viewed before and changed by a later push. */
    changedSinceViewed: z.boolean(),
  })
  .strict();
export type InternalDoNotUseMergeRequestDiffFile = z.infer<
  typeof internal_DO_NOT_USE_mergeRequestDiffFileSchema
>;

export const internal_DO_NOT_USE_mergeRequestDiffSchema = z
  .object({
    headSha: z.string().min(1).nullable(),
    files: z
      .array(internal_DO_NOT_USE_mergeRequestDiffFileSchema)
      .max(internal_DO_NOT_USE_MERGE_REQUEST_DIFF_MAX_FILES),
    /** False when the provider returned only the first files. */
    complete: z.boolean(),
  })
  .strict();
export type InternalDoNotUseMergeRequestDiff = z.infer<
  typeof internal_DO_NOT_USE_mergeRequestDiffSchema
>;

export const internal_DO_NOT_USE_mergeRequestDiffContract = defineRpcContract({
  internal_DO_NOT_USE_threadMergeRequests: {
    experimental_description:
      "Every merge request of a thread: open and draft first, then merged and closed, newest first within each.",
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: z
      .object({
        mergeRequests: z.array(internal_DO_NOT_USE_threadMergeRequestSchema),
      })
      .strict(),
    tags: ({ threadId }) => [
      internal_DO_NOT_USE_mergeRequestDiffTags.thread(threadId),
      internal_DO_NOT_USE_mergeRequestDiffTags.mergeRequests,
      internal_DO_NOT_USE_mergeRequestDiffTags.settings,
    ],
  },
  internal_DO_NOT_USE_mergeRequestDiff: {
    experimental_description:
      "The changed files of one merge request with their hunks and the viewer's Viewed marks.",
    input: z.object({ key: z.string().min(1) }).strict(),
    output: internal_DO_NOT_USE_mergeRequestDiffSchema,
    tags: ({ key }) => [
      internal_DO_NOT_USE_mergeRequestDiffTags.mergeRequest(key),
      internal_DO_NOT_USE_mergeRequestDiffTags.viewed(key),
    ],
  },
  internal_DO_NOT_USE_setMergeRequestDiffViewed: {
    experimental_description:
      "Mark files of a merge request Viewed, or clear the marks, in the same store the provider's own views use.",
    input: z
      .object({
        key: z.string().min(1),
        paths: z
          .array(z.string().min(1))
          .min(1)
          .max(internal_DO_NOT_USE_MERGE_REQUEST_DIFF_MAX_FILES),
        viewed: z.boolean(),
      })
      .strict(),
    output: z.object({ ok: z.literal(true) }).strict(),
  },
});
