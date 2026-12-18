import {
  areHostPathsEqual,
  isHostPathWithin,
  isValidGitBranchName,
} from "@pult/domain";
import {
  cliCommand,
  defineCli,
  experimental_PluginRpcRefusal,
  PluginCliError,
  type PluginCliResult,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import type { GitFileSideQuery, WorkspaceDiffTarget } from "../contract.js";
import type { GitReads } from "./reads.js";
import type { GitViewed } from "./viewed.js";
import type { ThreadRepositories } from "./thread-repositories.js";
import {
  matchesMergeRequestRef,
  type MergeRequestProviders,
  type ProviderMergeRequest,
} from "./merge-request-providers.js";
import type { InternalDoNotUseMergeRequestDiff as MergeRequestDiff } from "@pult/plugin-sdk";
import { BRANCH_LIST_LIMIT_MAX } from "pult-environment-provider-host/git-types";

const JSON_OPTION = {
  type: "boolean",
  description: "Print machine-readable JSON output",
} as const;

const ENVIRONMENT_POSITIONAL = [
  {
    name: "environment-id",
    description:
      "Environment, or repository id from repos, whose workspace to read (or use --thread)",
  },
] as const;

const WORKSPACE_OPTIONS = {
  thread: {
    type: "string",
    description:
      "Read the thread's workspace: its environment, or a repository it works in (including the git environments of its descendant threads) when the environment is not a git repository",
  },
  repo: {
    type: "string",
    description:
      "With --thread, the repository path to read, including a descendant thread's environment (default: the most recently touched one). A path on several hosts needs a repository id from repos instead",
  },
} as const;

const TARGET_OPTIONS = {
  target: {
    type: "enum",
    values: ["uncommitted", "branch_committed", "all", "commit"],
    required: true,
    description: "Diff target: uncommitted, branch_committed, all, or commit",
  },
  "merge-base-branch": {
    type: "string",
    description: "Branch-based target base",
  },
  sha: { type: "string", description: "Commit target SHA" },
} as const;

const DIFF_TARGET_OPTIONS = {
  ...TARGET_OPTIONS,
  target: {
    type: "enum",
    values: ["uncommitted", "branch_committed", "all", "commit", "mr"],
    required: true,
    description:
      "Diff target: uncommitted, branch_committed, all, commit, or mr (a merge request of the thread, from its GitLab source; needs --thread)",
  },
  mr: {
    type: "string",
    description:
      "With --target mr, the merge request: !iid, group/project!iid, its URL or its key (default: the one of --repo, else the thread's first)",
  },
} as const;

const DEFAULT_BRANCH_LIMIT = 50;

export function pickMergeRequest(
  mergeRequests: readonly ProviderMergeRequest[],
  options: { mr?: string | undefined; repo?: string | undefined },
): ProviderMergeRequest | null {
  if (options.mr !== undefined) {
    const ref = options.mr;
    return (
      mergeRequests.find((entry) => matchesMergeRequestRef(entry, ref)) ?? null
    );
  }
  if (options.repo !== undefined) {
    const repo = options.repo;
    return (
      mergeRequests.find(
        (entry) =>
          entry.repositoryPath !== null &&
          (areHostPathsEqual(entry.repositoryPath, repo) ||
            isHostPathWithin({
              rootPath: entry.repositoryPath,
              candidatePath: repo,
            })),
      ) ?? null
    );
  }
  return mergeRequests[0] ?? null;
}

export function formatMergeRequestDiff(diff: MergeRequestDiff): string {
  return diff.files
    .map((file) => {
      const oldName =
        file.status === "added" ? "/dev/null" : `a/${file.oldPath}`;
      const newName =
        file.status === "deleted" ? "/dev/null" : `b/${file.path}`;
      const body = file.tooLarge
        ? "(diff too large to show)\n"
        : file.patch.endsWith("\n") || file.patch.length === 0
          ? file.patch
          : `${file.patch}\n`;
      return `diff --git a/${file.oldPath} b/${file.path}\n--- ${oldName}\n+++ ${newName}\n${body}`;
    })
    .join("");
}

function print(...values: (string | null | undefined | false)[]) {
  return {
    exitCode: 0,
    stdout: values
      .filter((value): value is string => typeof value === "string")
      .map((value) => `${value}\n`)
      .join(""),
  };
}

function json(value: unknown) {
  return print(JSON.stringify(value, null, 2));
}

function fail(message: string): never {
  throw new PluginCliError(message, { code: "invalid_value" });
}

function branchName(value: string): string {
  if (!isValidGitBranchName(value)) fail(`Invalid git branch name: ${value}`);
  return value;
}

function withCoreErrors<Input extends { options: object }>(
  run: (input: Input) => Promise<PluginCliResult>,
) {
  return async (input: Input): Promise<PluginCliResult> => {
    try {
      return await run(input);
    } catch (error) {
      if (!(error instanceof PluginCliError)) throw error;
      const hint = error.hint === undefined ? {} : { hint: error.hint };
      const envelope = {
        ok: false,
        error: { code: error.code, message: error.message, ...hint },
      };
      const wantsJson = "json" in input.options && input.options.json === true;
      return {
        exitCode: error.exitCode,
        stderr: `Error: ${error.message}\n${error.hint === undefined ? "" : `${error.hint}\n`}`,
        ...(wantsJson
          ? { stdout: `${JSON.stringify(envelope, null, 2)}\n` }
          : {}),
      };
    }
  };
}

function buildTarget(options: {
  target: "uncommitted" | "branch_committed" | "all" | "commit";
  "merge-base-branch"?: string | undefined;
  sha?: string | undefined;
}): WorkspaceDiffTarget {
  const mergeBaseBranch = options["merge-base-branch"];
  switch (options.target) {
    case "uncommitted":
      if (mergeBaseBranch !== undefined || options.sha !== undefined) {
        fail(
          "--target uncommitted cannot be combined with --merge-base-branch or --sha.",
        );
      }
      return { type: "uncommitted" };
    case "branch_committed":
    case "all":
      if (!mergeBaseBranch) {
        fail(
          `--merge-base-branch is required when --target ${options.target} is used.`,
        );
      }
      if (options.sha !== undefined) {
        fail(`--target ${options.target} cannot be combined with --sha.`);
      }
      return {
        type: options.target,
        mergeBaseBranch: branchName(mergeBaseBranch),
      };
    case "commit":
      if (!options.sha) fail("--sha is required when --target commit is used.");
      if (mergeBaseBranch !== undefined) {
        fail("--target commit cannot be combined with --merge-base-branch.");
      }
      return { type: "commit", sha: options.sha };
  }
}

function buildFileSideQuery(options: {
  target: "uncommitted" | "branch_committed" | "all" | "commit";
  path: string;
  side: "old" | "new";
  "merge-base-ref"?: string | undefined;
  sha?: string | undefined;
}): GitFileSideQuery {
  const common = { path: options.path, side: options.side };
  const mergeBaseRef = options["merge-base-ref"];
  switch (options.target) {
    case "uncommitted":
      if (mergeBaseRef !== undefined || options.sha !== undefined) {
        fail(
          "--target uncommitted cannot be combined with --merge-base-ref or --sha.",
        );
      }
      return { ...common, target: "uncommitted" };
    case "branch_committed":
    case "all":
      if (!mergeBaseRef) {
        fail(
          `--merge-base-ref is required when --target ${options.target} is used.`,
        );
      }
      if (options.sha !== undefined) {
        fail(`--target ${options.target} cannot be combined with --sha.`);
      }
      return { ...common, target: options.target, mergeBaseRef };
    case "commit":
      if (!options.sha) fail("--sha is required when --target commit is used.");
      if (mergeBaseRef !== undefined) {
        fail("--target commit cannot be combined with --merge-base-ref.");
      }
      return { ...common, target: "commit", sha: options.sha };
  }
}

function unavailableMessage(
  result:
    | { outcome: "not_applicable"; message: string }
    | { outcome: "unavailable"; failure: { message: string } },
): string {
  return result.outcome === "not_applicable"
    ? result.message
    : result.failure.message;
}

const REFUSAL_CLI_ERRORS: Readonly<
  Partial<
    Record<
      experimental_PluginRpcRefusal["code"],
      { code: string; message: string }
    >
  >
> = {
  not_found: {
    code: "environment_not_found",
    message: "Environment not found",
  },
  conflict: {
    code: "environment_not_ready",
    message: "Environment unavailable",
  },
};

function httpErrorBody(
  error: unknown,
): { code: string; message: string } | null {
  if (typeof error !== "object" || error === null || !("body" in error)) {
    return null;
  }
  const body = error.body;
  return typeof body === "object" &&
    body !== null &&
    "code" in body &&
    typeof body.code === "string" &&
    "message" in body &&
    typeof body.message === "string"
    ? { code: body.code, message: body.message }
    : null;
}

function toCliError(error: unknown): never {
  if (error instanceof experimental_PluginRpcRefusal) {
    const mapped = REFUSAL_CLI_ERRORS[error.code];
    throw new PluginCliError(mapped?.message ?? error.message, {
      code: mapped?.code ?? error.code,
    });
  }
  const body = httpErrorBody(error);
  if (body !== null)
    throw new PluginCliError(body.message, { code: body.code });
  throw error;
}

function guarded<Args extends unknown[], Result>(
  read: (...args: Args) => Promise<Result>,
): (...args: Args) => Promise<Result> {
  return (...args) => read(...args).catch(toCliError);
}

export function createGitCli(
  gitReads: GitReads,
  gitViewed: GitViewed,
  repositories: ThreadRepositories,
  pult: PultPluginApi,
  mergeRequestProviders: MergeRequestProviders,
) {
  const reads = {
    status: guarded(gitReads.status),
    diff: guarded(gitReads.diff),
    files: guarded(gitReads.files),
    patches: guarded(gitReads.patches),
    fileSide: guarded(gitReads.fileSide),
    branches: guarded(gitReads.branches),
  };
  const viewed = {
    list: guarded(gitViewed.list),
    mark: guarded(gitViewed.mark),
    clear: guarded(gitViewed.clear),
  };
  async function threadWorkspace(
    threadId: string,
    repo: string | undefined,
  ): Promise<string> {
    const thread = await pult.sdk.threads.get({ threadId }).catch(toCliError);
    if (repo === undefined && thread.environmentId !== null) {
      const environment = await pult.sdk.environments
        .get({ environmentId: thread.environmentId })
        .catch(toCliError);
      if (environment.isGitRepo) return environment.id;
    }
    const listed = await repositories.list(threadId).catch(toCliError);
    if (repo === undefined) {
      const latest = listed.find((entry) => entry.origin.kind === "thread");
      if (latest === undefined) {
        throw new PluginCliError(
          `Thread ${threadId} works in no git repository.`,
          { code: "repository_not_found" },
        );
      }
      return latest.id;
    }
    const exact = listed.filter((entry) => areHostPathsEqual(entry.path, repo));
    const candidates =
      exact.length > 0
        ? exact
        : listed.filter((entry) =>
            isHostPathWithin({ rootPath: entry.path, candidatePath: repo }),
          );
    const match = candidates[0];
    if (match === undefined) {
      throw new PluginCliError(
        `Thread ${threadId} does not work in a repository at ${repo}.`,
        {
          code: "repository_not_found",
          hint: `Run pult git repos ${threadId} to list its repositories.`,
        },
      );
    }
    if (new Set(candidates.map((entry) => entry.hostId)).size > 1) {
      throw new PluginCliError(
        `${repo} matches ${candidates.length} repositories on several hosts of thread ${threadId}: ${candidates
          .map((entry) => `${entry.id} (host ${entry.hostId})`)
          .join(
            ", ",
          )}. Pass one of these repository ids in place of an environment id.`,
        {
          code: "repository_ambiguous",
          hint: `Run pult git repos ${threadId} to see the ids.`,
        },
      );
    }
    return match.id;
  }

  async function workspaceId(
    positional: string | undefined,
    options: { thread?: string | undefined; repo?: string | undefined },
  ): Promise<string> {
    if (positional !== undefined) {
      if (options.thread !== undefined || options.repo !== undefined) {
        fail("Pass an environment id or --thread, not both.");
      }
      return positional;
    }
    if (options.thread === undefined) {
      if (options.repo !== undefined) fail("--repo needs --thread.");
      fail("Pass an environment id or --thread.");
    }
    return threadWorkspace(options.thread, options.repo);
  }

  async function mergeRequestDiff(
    positional: string | undefined,
    options: {
      thread?: string | undefined;
      repo?: string | undefined;
      mr?: string | undefined;
      "merge-base-branch"?: string | undefined;
      sha?: string | undefined;
      json?: boolean | undefined;
    },
  ): Promise<PluginCliResult> {
    if (positional !== undefined || options.thread === undefined) {
      fail(
        "--target mr reads a thread's merge request: pass --thread instead of an environment id.",
      );
    }
    if (
      options["merge-base-branch"] !== undefined ||
      options.sha !== undefined
    ) {
      fail("--target mr cannot be combined with --merge-base-branch or --sha.");
    }
    const threadId = options.thread;
    const mergeRequests =
      await mergeRequestProviders.threadMergeRequests(threadId);
    if (mergeRequests.length === 0) {
      throw new PluginCliError(`Thread ${threadId} has no merge requests.`, {
        code: "merge_request_not_found",
        hint: `Run pult mr thread ${threadId} to see how merge requests are found.`,
      });
    }
    const mergeRequest = pickMergeRequest(mergeRequests, options);
    if (mergeRequest === null) {
      throw new PluginCliError(
        options.mr === undefined
          ? `No merge request of thread ${threadId} is in ${options.repo ?? "that repository"}.`
          : `Thread ${threadId} has no merge request ${options.mr}.`,
        {
          code: "merge_request_not_found",
          hint: `Its merge requests: ${mergeRequests.map((entry) => entry.reference).join(", ")}.`,
        },
      );
    }
    const diff = await mergeRequestProviders.diff(
      mergeRequest.providerId,
      mergeRequest.key,
    );
    if (options.json === true) return json({ mergeRequest, diff });
    const additions = diff.files.reduce((sum, file) => sum + file.additions, 0);
    const deletions = diff.files.reduce((sum, file) => sum + file.deletions, 0);
    const patch = formatMergeRequestDiff(diff);
    return print(
      `${mergeRequest.reference} ${mergeRequest.title}`,
      mergeRequest.webUrl,
      `${diff.files.length} files changed, ${additions} insertions(+), ${deletions} deletions(-)`,
      patch.length > 0 && patch,
      !diff.complete &&
        "(only the first files of this merge request are shown)",
    );
  }

  async function currentRevision(
    environmentId: string,
    target: WorkspaceDiffTarget,
    path: string,
  ): Promise<string> {
    const result = await reads.files(environmentId, target, false, "bypass");
    if (result.outcome !== "available") {
      throw new PluginCliError(
        `Diff files unavailable: ${unavailableMessage(result)}`,
      );
    }
    const file = result.files.find((entry) => entry.path === path);
    if (file === undefined) {
      throw new PluginCliError(`${path} is not a changed file in this diff.`);
    }
    return file.revision;
  }

  return defineCli({
    name: "git",
    summary:
      "Read git status, changed files and diffs of environments and thread repositories",
    description:
      "Runs git on the environment's machine. Pass an environment id, or --thread to read the thread's environment or, when it is not a git repository, a repository the thread works in. Mark files Viewed the way the Diff tab does.",
    commands: {
      repos: cliCommand({
        summary: "List git repositories a thread works in",
        description:
          "Lists explicitly selected checkouts and worktrees outside the thread's environment, repositories with completed file changes, and the git environments of descendant threads (marked child, with the owning threads and the branch). Recently changed repositories appear first. Use a listed path with --repo, or its id in place of an environment id.",
        positionals: [
          {
            name: "thread-id",
            description: "Thread to inspect",
            required: true,
          },
        ] as const,
        options: { json: JSON_OPTION },
        run: withCoreErrors(async ({ positionals, options }) => {
          const listed = await repositories
            .list(positionals["thread-id"])
            .catch(toCliError);
          if (options.json) return json({ repositories: listed });
          if (listed.length === 0) return print("No repositories.");
          return print(
            ...listed.map((repository) =>
              [
                repository.projectName ?? repository.name,
                repository.path,
                repository.isWorktree ? "worktree" : "checkout",
                repository.id,
                ...(repository.origin.kind === "child"
                  ? [
                      "child",
                      repository.origin.threads
                        .map((owner) => owner.title ?? owner.id)
                        .join(", "),
                      repository.branchName ?? "-",
                    ]
                  : []),
              ].join("\t"),
            ),
          );
        }),
      }),
      status: cliCommand({
        summary: "Show an environment's workspace status",
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          "merge-base-branch": {
            type: "string",
            description: "Include merge-base status",
          },
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          const mergeBaseBranch = options["merge-base-branch"];
          const result = await reads.status(
            await workspaceId(positionals["environment-id"], options),
            {
              kind: "explicit",
              ...(mergeBaseBranch === undefined
                ? {}
                : { branch: branchName(mergeBaseBranch) }),
            },
            "bypass",
          );
          if (options.json) return json(result);
          if (result.outcome !== "available") {
            return print(`Status unavailable: ${unavailableMessage(result)}`);
          }
          const status = result.workspace;
          const mergeBase = status.mergeBase;
          return print(
            `State: ${status.workingTree.state}`,
            `Branch: ${status.branch.currentBranch ?? "(detached)"}`,
            `Default branch: ${status.branch.defaultBranch}`,
            `Changed files: ${status.workingTree.fileCount}`,
            status.workingTree.lineStatsComplete
              ? `Insertions: +${status.workingTree.insertions}`
              : "Line stats: unavailable for untracked files",
            status.workingTree.lineStatsComplete &&
              `Deletions: -${status.workingTree.deletions}`,
            mergeBase && `Merge base: ${mergeBase.mergeBaseBranch}`,
            mergeBase &&
              !mergeBase.squashMergeCheckComplete &&
              "Squash-merge check incomplete; counts may include already-merged commits.",
            mergeBase && `Ahead: ${mergeBase.aheadCount}`,
            mergeBase && `Behind: ${mergeBase.behindCount}`,
          );
        }),
      }),
      branches: cliCommand({
        summary: "List branches available in an environment",
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          query: { type: "string", description: "Branch-name filter" },
          limit: {
            type: "integer",
            min: 1,
            max: BRANCH_LIST_LIMIT_MAX,
            description: "Maximum local and remote branches",
          },
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          const environmentId = await workspaceId(
            positionals["environment-id"],
            options,
          );
          await gitReads
            .fetchRemoteBranches(environmentId)
            .catch(() => undefined);
          const result = await reads.branches({
            environmentId,
            limit: options.limit ?? DEFAULT_BRANCH_LIMIT,
            ...(options.query === undefined ? {} : { query: options.query }),
          });
          if (options.json) return json(result);
          return print(
            "Local branches:",
            ...result.branches.map((branch) => `  ${branch}`),
            result.branches.length === 0 && "  (none)",
            result.branchesTruncated && "  (truncated)",
            "Remote branches:",
            ...result.remoteBranches.map((branch) => `  ${branch}`),
            result.remoteBranches.length === 0 && "  (none)",
            result.remoteBranchesTruncated && "  (truncated)",
          );
        }),
      }),
      diff: cliCommand({
        summary: "Show an environment's git diff",
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          ...DIFF_TARGET_OPTIONS,
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          if (options.target === "mr") {
            return mergeRequestDiff(positionals["environment-id"], options);
          }
          if (options.mr !== undefined) fail("--mr needs --target mr.");
          const result = await reads.diff(
            await workspaceId(positionals["environment-id"], options),
            buildTarget({ ...options, target: options.target }),
          );
          if (options.json) return json(result);
          if (result.outcome !== "available") {
            return print(`Diff unavailable: ${unavailableMessage(result)}`);
          }
          const { diff } = result;
          return print(
            diff.files.trim().length > 0 && diff.files.trimEnd(),
            diff.shortstat.trim().length > 0 && diff.shortstat.trim(),
            diff.diff.length > 0 && diff.diff,
            diff.truncated && "(diff truncated)",
          );
        }),
      }),
      files: cliCommand({
        summary: "List changed files in an environment",
        aliases: ["diff-files"],
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          ...TARGET_OPTIONS,
          "ignore-whitespace": {
            type: "boolean",
            description: "Hide whitespace-only changes (git -w)",
          },
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          const result = await reads.files(
            await workspaceId(positionals["environment-id"], options),
            buildTarget(options),
            options["ignore-whitespace"],
            "bypass",
          );
          if (options.json) {
            return json(
              result.outcome === "available"
                ? {
                    outcome: result.outcome,
                    files: result.files,
                    shortstat: result.shortstat,
                    mergeBaseRef: result.mergeBaseRef,
                    initialPatches: result.initialPatches,
                    truncated: result.truncated,
                  }
                : result,
            );
          }
          if (result.outcome !== "available") {
            return print(
              `Diff files unavailable: ${unavailableMessage(result)}`,
            );
          }
          return print(
            ...result.files.map((file) => {
              const path = file.previousPath
                ? `${file.previousPath} -> ${file.path}`
                : file.path;
              const stats = file.binary
                ? "binary"
                : `+${file.additions} -${file.deletions}`;
              return `${file.changeKind}\t${stats}\t${file.origin}\t${file.loadMode}\t${path}`;
            }),
            result.shortstat.trim().length > 0 && result.shortstat.trim(),
            result.truncated && "(additional changed files omitted)",
          );
        }),
      }),
      file: cliCommand({
        summary: "Read one side of a changed environment file",
        aliases: ["diff-file"],
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          target: TARGET_OPTIONS.target,
          path: {
            type: "string",
            required: true,
            description: "Repository-relative file path",
          },
          side: {
            type: "enum",
            values: ["old", "new"],
            required: true,
            description: "File side: old or new",
          },
          "merge-base-ref": {
            type: "string",
            description: "Resolved merge-base SHA",
          },
          sha: TARGET_OPTIONS.sha,
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          const side = await reads.fileSide(
            await workspaceId(positionals["environment-id"], options),
            buildFileSideQuery(options),
          );
          if (side.outcome === "unavailable") {
            throw new PluginCliError(side.message, { code: side.code });
          }
          const result = side.file;
          if (options.json) return json(result);
          if (result.contentEncoding === "base64") {
            return print(
              `Binary file: ${result.path}`,
              `Encoding: ${result.contentEncoding}`,
              `Size: ${result.sizeBytes} bytes`,
              result.mimeType && `MIME type: ${result.mimeType}`,
              result.content,
            );
          }
          return print(result.content);
        }),
      }),
      patch: cliCommand({
        summary: "Fetch patches for selected changed files",
        aliases: ["diff-patch"],
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          ...TARGET_OPTIONS,
          path: {
            type: "string",
            repeatable: true,
            description: "Changed file path (repeatable)",
          },
          "ignore-whitespace": {
            type: "boolean",
            description: "Hide whitespace-only changes (git -w)",
          },
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          if (options.path.length === 0) fail("Provide at least one --path.");
          const result = await reads.patches(
            await workspaceId(positionals["environment-id"], options),
            buildTarget(options),
            options["ignore-whitespace"],
            options.path,
            "bypass",
          );
          if (options.json) return json(result);
          if (result.outcome !== "available") {
            return print(
              `Diff patches unavailable: ${unavailableMessage(result)}`,
            );
          }
          return print(
            ...result.patches.flatMap((patch) => [
              `File: ${patch.path}`,
              patch.patch,
              patch.truncated ? "(patch truncated)" : null,
            ]),
          );
        }),
      }),
      "viewed list": cliCommand({
        summary: "List files marked Viewed",
        aliases: ["diff-viewed list"],
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          ...TARGET_OPTIONS,
          path: {
            type: "string",
            repeatable: true,
            description: "Limit to a changed path; repeat up to 500 times",
          },
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          const result = await viewed.list(
            await workspaceId(positionals["environment-id"], options),
            buildTarget(options),
            options.path.length > 0 ? options.path : undefined,
          );
          if (options.json) return json(result);
          if (result.files.length === 0)
            return print("No files marked Viewed.");
          return print(
            ...result.files.map((file) => `${file.revision}\t${file.path}`),
          );
        }),
      }),
      "viewed mark": cliCommand({
        summary: "Mark a changed file Viewed at its current revision",
        aliases: ["diff-viewed mark"],
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          ...TARGET_OPTIONS,
          path: {
            type: "string",
            required: true,
            description: "Changed file path",
          },
          revision: {
            type: "string",
            description:
              "Revision to mark (default: the file's current revision from files)",
          },
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          const environmentId = await workspaceId(
            positionals["environment-id"],
            options,
          );
          const target = buildTarget(options);
          const revision =
            options.revision ??
            (await currentRevision(environmentId, target, options.path));
          const result = await viewed.mark(
            environmentId,
            target,
            options.path,
            revision,
          );
          return options.json ? json(result) : print("Viewed state updated.");
        }),
      }),
      "viewed unmark": cliCommand({
        summary: "Clear Viewed for one file",
        aliases: ["diff-viewed unmark"],
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          ...TARGET_OPTIONS,
          path: {
            type: "string",
            required: true,
            description: "Changed file path",
          },
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          const result = await viewed.clear(
            await workspaceId(positionals["environment-id"], options),
            buildTarget(options),
            options.path,
          );
          return options.json ? json(result) : print("Viewed state updated.");
        }),
      }),
      "viewed clear": cliCommand({
        summary: "Clear Viewed for every file in the diff target",
        aliases: ["diff-viewed clear"],
        positionals: ENVIRONMENT_POSITIONAL,
        options: {
          ...WORKSPACE_OPTIONS,
          ...TARGET_OPTIONS,
          json: JSON_OPTION,
        },
        run: withCoreErrors(async ({ positionals, options }) => {
          const result = await viewed.clear(
            await workspaceId(positionals["environment-id"], options),
            buildTarget(options),
            undefined,
          );
          return options.json ? json(result) : print("Viewed state updated.");
        }),
      }),
    },
  });
}
