import { defineRpcContract } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  gitBranchNameSchema,
  gitGuardDecisionSchema,
  gitGuardRequestSchema,
  isValidGitBranchName,
} from "@pult/domain";
import {
  GIT_DIFF_MAX_DIFF_BYTES,
  GIT_DIFF_MAX_FILE_LIST_BYTES,
  GIT_PATCHES_MAX_KEYS,
  GIT_STATUS_MAX_KEYS,
  GIT_VIEWED_MAX_PATHS,
  gitDiffResultSchema,
  gitFileSideQuerySchema,
  gitFileSideResultSchema,
  gitFilesResultSchema,
  gitFilesTag,
  gitPatchResultSchema,
  gitRefsTag,
  gitStatusResultSchema,
  gitStatusRowSchema,
  gitStatusTag,
  gitThreadRepositoriesTag,
  gitViewedFileSchema,
  threadRepositoryHeadSchema,
  threadRepositorySchema,
  gitViewedTag,
  workspaceDiffTargetSchema,
} from "./contract.js";
import {
  BRANCH_LIST_LIMIT_MAX,
  BRANCH_LIST_QUERY_MAX_LENGTH,
  gitBranchOptionsSchema,
} from "pult-environment-provider-host/git-types";

const gitDiffQuerySchema = workspaceDiffTargetSchema.refine(
  (target) =>
    !("mergeBaseBranch" in target) ||
    isValidGitBranchName(target.mergeBaseBranch),
  { message: "Invalid git branch name" },
);

const environmentInputSchema = z
  .object({ environmentId: z.string().min(1) })
  .strict();

export const gitRpcContract = defineRpcContract({
  threadRepositories: {
    experimental_description:
      "Git repositories a thread works in outside its environment, most recently changed first, and whether the thread's environment is itself a git repository. Includes explicitly selected project or path mentions and repositories with completed file changes, marked origin thread, plus environments and repositories of the thread's descendants, marked origin child with their owner threads and listed after the thread's own entries, most recently active first. When descendant entries exist and the thread's environment is a git repository, that environment leads the thread's own entries. Each id works as environmentId in every other method.",
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: z
      .object({
        environmentIsGitRepo: z.boolean(),
        repositories: z.array(threadRepositorySchema),
      })
      .strict(),
    tags: ({ threadId }) => [gitThreadRepositoriesTag(threadId)],
  },
  threadRepositoryHeads: {
    experimental_description:
      "The current branch and remote URLs (origin first) of repositories with completed file changes in the thread. A host that cannot answer reports no branch and no remotes.",
    input: z.object({ threadId: z.string().min(1) }).strict(),
    output: z
      .object({ repositories: z.array(threadRepositoryHeadSchema) })
      .strict(),
    tags: ({ threadId }) => [gitThreadRepositoriesTag(threadId)],
  },
  mergeRequestDiffProviders: {
    experimental_description:
      "Ids of loaded plugins that answer the internal merge request diff contract, so the Diff tab can show a thread's merge requests.",
    input: z.object({}).strict(),
    output: z.object({ pluginIds: z.array(z.string().min(1)) }).strict(),
  },
  status: {
    experimental_description:
      "Git status of each environment's workspace, keyed by environment id. Branch comparison uses the environment's merge base.",
    input: z
      .object({
        keys: z.array(z.string().min(1)).min(1).max(GIT_STATUS_MAX_KEYS),
      })
      .strict(),
    output: z.record(z.string(), gitStatusRowSchema),
    keyTags: (key) => [gitStatusTag(key)],
  },
  workspaceStatus: {
    experimental_description:
      "Git status of one environment's workspace, compared with mergeBaseBranch when given.",
    input: environmentInputSchema
      .extend({ mergeBaseBranch: gitBranchNameSchema.optional() })
      .strict(),
    output: gitStatusResultSchema,
    tags: ({ environmentId }) => [gitStatusTag(environmentId)],
  },
  diff: {
    experimental_description:
      "The unified diff, file list and shortstat for one environment and target.",
    input: environmentInputSchema
      .extend({
        target: gitDiffQuerySchema,
        maxDiffBytes: z
          .number()
          .int()
          .min(1)
          .max(GIT_DIFF_MAX_DIFF_BYTES)
          .optional(),
        maxFileListBytes: z
          .number()
          .int()
          .min(1)
          .max(GIT_DIFF_MAX_FILE_LIST_BYTES)
          .optional(),
      })
      .strict(),
    output: gitDiffResultSchema,
    tags: ({ environmentId }) => [gitFilesTag(environmentId)],
  },
  files: {
    experimental_description:
      "Changed files with per-file line counts for one environment and target, with patches for small files.",
    input: environmentInputSchema
      .extend({
        target: gitDiffQuerySchema,
        ignoreWhitespace: z.boolean(),
      })
      .strict(),
    output: gitFilesResultSchema,
    tags: ({ environmentId }) => [gitFilesTag(environmentId)],
  },
  patches: {
    experimental_description:
      "One file's patch per key. Build keys with the contract's gitPatchKey from a files entry's path and revision.",
    input: z
      .object({
        keys: z.array(z.string().min(1)).min(1).max(GIT_PATCHES_MAX_KEYS),
      })
      .strict(),
    output: z.record(z.string(), gitPatchResultSchema),
    keyTags: () => [],
  },
  fileSide: {
    experimental_description:
      "The old or new side of one changed file, for expanding diff context.",
    input: environmentInputSchema
      .extend({ query: gitFileSideQuerySchema })
      .strict(),
    output: gitFileSideResultSchema,
  },
  branches: {
    experimental_description:
      "Local and remote branches to compare an environment against.",
    input: environmentInputSchema
      .extend({
        query: z.string().max(BRANCH_LIST_QUERY_MAX_LENGTH).optional(),
        limit: z.number().int().min(1).max(BRANCH_LIST_LIMIT_MAX).optional(),
        selectedBranch: gitBranchNameSchema.optional(),
      })
      .strict(),
    output: gitBranchOptionsSchema,
    tags: ({ environmentId }) => [gitRefsTag(environmentId)],
  },
  fetchRemoteBranches: {
    experimental_description:
      "Start a background fetch of origin, or of the only remote when there is no origin, for an environment's repository, at most once every 30 seconds per repository. Refreshed branches arrive through branches.",
    input: environmentInputSchema,
    output: z.object({ ok: z.literal(true) }).strict(),
  },
  viewed: {
    experimental_description:
      "Files marked Viewed for an environment and diff target.",
    input: environmentInputSchema
      .extend({
        target: gitDiffQuerySchema,
        paths: z
          .array(z.string().min(1).max(4096))
          .max(GIT_VIEWED_MAX_PATHS)
          .optional(),
      })
      .strict(),
    output: z.object({ files: z.array(gitViewedFileSchema) }).strict(),
    tags: ({ environmentId }) => [gitViewedTag(environmentId)],
  },
  markViewed: {
    experimental_description:
      "Mark a file Viewed at a revision returned by files.",
    input: environmentInputSchema
      .extend({
        target: gitDiffQuerySchema,
        path: z.string().min(1).max(4096),
        revision: z.string().min(1).max(1024),
      })
      .strict(),
    output: z.object({ ok: z.literal(true) }).strict(),
  },
  clearViewed: {
    experimental_description:
      "Clear one file's Viewed mark, or every mark for the target.",
    input: environmentInputSchema
      .extend({
        target: gitDiffQuerySchema,
        path: z.string().min(1).max(4096).optional(),
      })
      .strict(),
    output: z.object({ ok: z.literal(true) }).strict(),
  },
  setMergeBase: {
    experimental_description:
      "Compare an environment against a branch, or null for its default.",
    input: environmentInputSchema
      .extend({ mergeBaseBranch: gitBranchNameSchema.nullable() })
      .strict(),
    output: z.discriminatedUnion("ok", [
      z.object({ ok: z.literal(true) }).strict(),
      z
        .object({
          ok: z.literal(false),
          environmentStatus: z.enum([
            "creating",
            "provisioning",
            "ready",
            "error",
            "destroyed",
          ]),
        })
        .strict(),
    ]),
  },
  commitGuard: {
    experimental_description:
      "Decide whether an agent's commit, merge or push that targets a repository's default branch may run. The project whose checkout or environment on the thread's machine is one of worktreePaths supplies the Commits to the default branch setting; a repository no project uses gets Ask, unless the guard marks it temporary, in which case the command runs. Ask shows a card in the calling thread. The pult git guard on agent PATH calls this before running git.",
    input: gitGuardRequestSchema,
    output: gitGuardDecisionSchema,
  },
  refresh: {
    experimental_description:
      "Drop an environment's cached git reads and refresh every view of them, for example after a commit.",
    input: environmentInputSchema,
    output: z.object({ ok: z.literal(true) }).strict(),
  },
});
