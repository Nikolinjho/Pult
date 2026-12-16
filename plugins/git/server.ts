import { resolveEnvironmentMergeBaseBranch } from "@pult/domain";
import {
  experimental_PluginRpcRefusal,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import {
  GIT_SHOW_CHANGES_SETTING,
  GIT_SHOW_COMMIT_BUTTON_SETTING,
  gitFilesTag,
  gitRefsTag,
  gitStatusTag,
  gitThreadRepositoriesTag,
  gitViewedTag,
  parseGitPatchKey,
  type GitPatchKey,
  type GitPatchResult,
  type GitStatusRow,
} from "./contract.js";
import { gitRpcContract } from "./rpc-contract.js";
import { createGitCli } from "./server/cli.js";
import {
  createCoalescedInvalidator,
  tagsForEnvironmentChanges,
  type EnvironmentChangeKind,
} from "./server/invalidation.js";
import { createGitReads } from "./server/reads.js";
import { createReadGenerations } from "./server/generations.js";
import { createGitViewed } from "./server/viewed.js";
import { createCommitGuard } from "./server/commit-guard.js";
import { createThreadRepositories } from "./server/thread-repositories.js";
import { createMergeRequestProviders } from "./server/merge-request-providers.js";
import { createGitWorkspaces } from "./server/workspaces.js";
import { parseThreadRepositoryId } from "./thread-repository-id.js";

const DEFAULT_BRANCH_LIMIT = 50;
const THREAD_ENVIRONMENT_CACHE_LIMIT = 1024;
const ANCESTOR_CLIMB_LIMIT = 32;
const ANCESTOR_REFRESH_CHANGES = [
  "thread-created",
  "environment-changed",
  "parent-changed",
  "archived-changed",
  "thread-deleted",
] as const;

function patchGroupKey(key: GitPatchKey): string {
  return JSON.stringify([key.environmentId, key.target, key.ignoreWhitespace]);
}

export default function gitPlugin(pult: PultPluginApi): void {
  pult.settings.define({
    [GIT_SHOW_CHANGES_SETTING]: {
      type: "boolean",
      label: "Show Git changes above the composer",
      description: "Show changed files and the merge base above the composer.",
      default: true,
    },
    [GIT_SHOW_COMMIT_BUTTON_SETTING]: {
      type: "boolean",
      label: "Show Commit button",
      description: "Show Commit in the thread header and actions menu.",
      default: false,
    },
  });
  const watchedEnvironments = new Map<string, number>();
  const generations = createReadGenerations((environmentId) =>
    watchedEnvironments.has(environmentId),
  );
  const repositories = createThreadRepositories(pult);
  const mergeRequestProviders = createMergeRequestProviders(pult.sdk);
  const workspaces = createGitWorkspaces(pult, repositories);
  const reads = createGitReads(pult, workspaces, generations.freshness);
  const invalidator = createCoalescedInvalidator((tags) =>
    pult.rpc.experimental_invalidate(tags),
  );
  const viewed = createGitViewed(pult, workspaces, (environmentId) => {
    if (watchedEnvironments.has(environmentId))
      invalidator.invalidate(environmentId, [gitViewedTag(environmentId)]);
  });

  let stopEnvironmentEvents: (() => void) | null = null;
  const threadEnvironments = new Map<string, string | null>();
  const watchedThreads = new Map<string, number>();
  const threadParents = new Map<string, string | null>();

  function rememberParent(
    threadId: string,
    parentThreadId: string | null,
  ): void {
    if (
      !threadParents.has(threadId) &&
      threadParents.size >= THREAD_ENVIRONMENT_CACHE_LIMIT
    ) {
      const [oldest] = threadParents.keys();
      if (oldest !== undefined) threadParents.delete(oldest);
    }
    threadParents.set(threadId, parentThreadId);
  }

  async function parentOf(
    threadId: string,
    fresh: boolean,
  ): Promise<string | null | undefined> {
    if (!fresh && threadParents.has(threadId))
      return threadParents.get(threadId);
    try {
      const thread = await pult.sdk.threads.get({ threadId });
      if (stopEnvironmentEvents === null) return undefined;
      rememberParent(threadId, thread.parentThreadId);
      return thread.parentThreadId;
    } catch {
      return threadParents.get(threadId);
    }
  }

  async function ancestorsOf(
    threadId: string,
    fresh: boolean,
  ): Promise<string[] | null> {
    const ancestors: string[] = [];
    const visited = new Set<string>([threadId]);
    let current = threadId;
    for (let level = 0; level < ANCESTOR_CLIMB_LIMIT; level += 1) {
      const parent = await parentOf(current, fresh && level === 0);
      if (parent === undefined) return level === 0 ? null : ancestors;
      if (parent === null || visited.has(parent)) return ancestors;
      visited.add(parent);
      ancestors.push(parent);
      current = parent;
    }
    return ancestors;
  }

  async function refreshAncestors(
    threadId: string,
    changes: readonly string[],
    turnEnded: boolean,
  ): Promise<void> {
    if (watchedThreads.size === 0) return;
    const full =
      turnEnded ||
      ANCESTOR_REFRESH_CHANGES.some((kind) => changes.includes(kind));
    if (!full && !changes.includes("events-appended")) return;
    const affected = new Set<string>();
    const parentChanged = changes.includes("parent-changed");
    if (parentChanged && threadParents.has(threadId)) {
      for (const ancestor of (await ancestorsOf(threadId, false)) ?? []) {
        affected.add(ancestor);
      }
    }
    const known = await ancestorsOf(
      threadId,
      parentChanged || changes.includes("thread-created"),
    );
    if (known === null) {
      for (const watched of watchedThreads.keys()) affected.add(watched);
    } else {
      for (const ancestor of known) affected.add(ancestor);
    }
    if (changes.includes("thread-deleted")) threadParents.delete(threadId);
    for (const ancestor of affected) {
      if (ancestor !== threadId && watchedThreads.has(ancestor)) {
        threadRepositoriesChanged(ancestor, full);
      }
    }
  }

  function watchedRepositoryWorkspaces(threadId: string): string[] {
    return [...watchedEnvironments.keys()].filter(
      (workspaceId) =>
        parseThreadRepositoryId(workspaceId)?.threadId === threadId,
    );
  }

  function threadRepositoriesChanged(
    threadId: string,
    turnEnded: boolean,
  ): void {
    if (turnEnded) {
      repositories.forget(threadId);
      if (watchedThreads.has(threadId)) {
        pult.rpc.experimental_invalidate([gitThreadRepositoriesTag(threadId)]);
      }
    }
    for (const workspaceId of watchedRepositoryWorkspaces(threadId)) {
      environmentChanged(workspaceId, ["work-status-changed"]);
    }
  }

  function environmentChanged(
    environmentId: string,
    changes: readonly EnvironmentChangeKind[],
  ): void {
    const { tags, clearCaches, refsChanged } = tagsForEnvironmentChanges(
      environmentId,
      changes,
    );
    if (clearCaches) {
      generations.changed(environmentId, refsChanged);
      reads.clearCaches(environmentId);
    }
    if (watchedEnvironments.has(environmentId))
      invalidator.invalidate(environmentId, tags);
  }

  const servedStatus = new Map<string, string>();

  function statusRow(environmentId: string): Promise<GitStatusRow> {
    return reads
      .status(environmentId, { kind: "environment" }, "shared")
      .catch((error: unknown) => ({
        outcome: "failed" as const,
        message:
          error instanceof experimental_PluginRpcRefusal
            ? error.message
            : "Workspace status unavailable.",
      }));
  }

  function turnEnded(environmentId: string | null): void {
    if (environmentId === null || !watchedEnvironments.has(environmentId)) {
      return;
    }
    generations.changed(environmentId, false);
    reads.clearCaches(environmentId);
    const served = servedStatus.get(environmentId);
    void statusRow(environmentId).then((row) => {
      if (JSON.stringify(row) === served) return;
      invalidator.invalidate(environmentId, [
        gitStatusTag(environmentId),
        gitFilesTag(environmentId),
      ]);
    });
  }

  function threadTurnEnded(threadId: string): void {
    const known = threadEnvironments.get(threadId);
    if (known !== undefined) {
      turnEnded(known);
      return;
    }
    void pult.sdk.threads.get({ threadId }).then(
      (thread) => {
        if (stopEnvironmentEvents === null) return;
        if (threadEnvironments.size >= THREAD_ENVIRONMENT_CACHE_LIMIT) {
          const [oldest] = threadEnvironments.keys();
          if (oldest !== undefined) threadEnvironments.delete(oldest);
        }
        threadEnvironments.set(threadId, thread.environmentId);
        turnEnded(thread.environmentId);
      },
      () => undefined,
    );
  }

  function subscribeToChanges(): () => void {
    const stopThreads = pult.sdk.subscribe({
      event: "thread:changed",
      callback: (event) => {
        const threadId = event.id;
        if (threadId === undefined) return;
        if (
          event.changes.includes("environment-changed") ||
          event.changes.includes("thread-deleted")
        ) {
          threadEnvironments.delete(threadId);
          repositories.forget(threadId);
        }
        const status = event.metadata?.statusChange?.status;
        const ended =
          event.changes.includes("status-changed") &&
          (status === "idle" || status === "error");
        if (ended) threadTurnEnded(threadId);
        refreshAncestors(threadId, event.changes, ended).catch(() => undefined);
        if (ended || event.changes.includes("events-appended")) {
          threadRepositoriesChanged(threadId, ended);
        }
      },
    });
    const stopEnvironments = pult.sdk.subscribe({
      event: "environment:changed",
      callback: (event) => {
        if (event.id !== undefined) environmentChanged(event.id, event.changes);
      },
    });
    const stopHosts = pult.sdk.subscribe({
      event: "host:changed",
      callback: (event) => {
        if (
          event.id !== undefined &&
          event.changes.some(
            (change) =>
              change === "host-connected" || change === "host-disconnected",
          )
        ) {
          reads.clearHostCaches(event.id);
          generations.resetAll();
        }
        if (event.changes.includes("host-connected")) {
          for (const environmentId of watchedEnvironments.keys()) {
            invalidator.invalidate(environmentId, [
              gitStatusTag(environmentId),
              gitFilesTag(environmentId),
              gitRefsTag(environmentId),
            ]);
          }
        }
      },
    });
    return () => {
      stopThreads();
      stopEnvironments();
      stopHosts();
      threadEnvironments.clear();
      threadParents.clear();
    };
  }

  function watchThread(threadId: string, signal: AbortSignal): void {
    watchedThreads.set(threadId, (watchedThreads.get(threadId) ?? 0) + 1);
    stopEnvironmentEvents ??= subscribeToChanges();
    signal.addEventListener(
      "abort",
      () => {
        const count = (watchedThreads.get(threadId) ?? 1) - 1;
        if (count > 0) watchedThreads.set(threadId, count);
        else watchedThreads.delete(threadId);
        if (watchedThreads.size > 0 || watchedEnvironments.size > 0) return;
        stopEnvironmentEvents?.();
        stopEnvironmentEvents = null;
      },
      { once: true },
    );
  }

  function watchEnvironment(environmentId: string, signal: AbortSignal): void {
    watchedEnvironments.set(
      environmentId,
      (watchedEnvironments.get(environmentId) ?? 0) + 1,
    );
    stopEnvironmentEvents ??= subscribeToChanges();
    signal.addEventListener(
      "abort",
      () => {
        const count = (watchedEnvironments.get(environmentId) ?? 1) - 1;
        if (count > 0) {
          watchedEnvironments.set(environmentId, count);
          return;
        }
        watchedEnvironments.delete(environmentId);
        invalidator.forget(environmentId);
        generations.forget(environmentId);
        reads.clearCaches(environmentId);
        servedStatus.delete(environmentId);
        if (watchedEnvironments.size > 0 || watchedThreads.size > 0) return;
        stopEnvironmentEvents?.();
        stopEnvironmentEvents = null;
      },
      { once: true },
    );
  }

  async function workspaceDefaultBranch(
    environmentId: string,
  ): Promise<string | null> {
    const status = await reads
      .status(environmentId, { kind: "environment" }, "shared")
      .catch(() => null);
    return status?.outcome === "available"
      ? status.workspace.branch.defaultBranch
      : null;
  }

  const commitGuard = createCommitGuard(pult);
  pult.rpc.register(
    gitRpcContract,
    {
      threadRepositories: ({ threadId }) => repositories.listing(threadId),
      threadRepositoryHeads: async ({ threadId }) => ({
        repositories: await repositories.heads(threadId),
      }),
      mergeRequestDiffProviders: async () => ({
        pluginIds: await mergeRequestProviders.pluginIds(),
      }),
      commitGuard: (request, context) =>
        commitGuard(request, context.experimental_signal),
      async status({ keys }) {
        const results = await Promise.all(
          keys.map(
            async (environmentId): Promise<readonly [string, GitStatusRow]> => {
              const row = await statusRow(environmentId);
              servedStatus.set(environmentId, JSON.stringify(row));
              return [environmentId, row];
            },
          ),
        );
        return Object.fromEntries(results);
      },
      workspaceStatus: ({ environmentId, mergeBaseBranch }) =>
        reads.status(
          environmentId,
          {
            kind: "explicit",
            ...(mergeBaseBranch === undefined
              ? {}
              : { branch: mergeBaseBranch }),
          },
          "bypass",
        ),
      diff: ({ environmentId, target, maxDiffBytes, maxFileListBytes }) =>
        reads.diff(environmentId, target, {
          ...(maxDiffBytes === undefined ? {} : { maxDiffBytes }),
          ...(maxFileListBytes === undefined ? {} : { maxFileListBytes }),
        }),
      files: ({ environmentId, target, ignoreWhitespace }) => {
        return reads.files(environmentId, target, ignoreWhitespace, "shared");
      },
      async patches({ keys }) {
        const groups = new Map<string, { key: GitPatchKey; raw: string[] }>();
        const results: Record<string, GitPatchResult> = {};
        for (const raw of keys) {
          const key = parseGitPatchKey(raw);
          if (key === null) continue;
          const groupKey = patchGroupKey(key);
          const group = groups.get(groupKey);
          if (group === undefined) groups.set(groupKey, { key, raw: [raw] });
          else group.raw.push(raw);
        }
        await Promise.all(
          [...groups.values()].map(async ({ key, raw }) => {
            const keysByPath = new Map<string, string[]>();
            for (const entry of raw) {
              const parsed = parseGitPatchKey(entry);
              if (parsed === null) continue;
              keysByPath.set(parsed.path, [
                ...(keysByPath.get(parsed.path) ?? []),
                entry,
              ]);
            }
            const result = await reads.patches(
              key.environmentId,
              key.target,
              key.ignoreWhitespace,
              [...keysByPath.keys()],
              "shared",
            );
            if (result.outcome !== "available") {
              for (const entry of raw) results[entry] = result;
              return;
            }
            for (const patch of result.patches) {
              for (const entry of keysByPath.get(patch.path) ?? []) {
                results[entry] = { outcome: "available", patch };
              }
            }
          }),
        );
        return results;
      },
      fileSide: ({ environmentId, query }) =>
        reads.fileSide(environmentId, query),
      branches: ({ environmentId, query, limit, selectedBranch }) =>
        reads.branches({
          environmentId,
          limit: limit ?? DEFAULT_BRANCH_LIMIT,
          ...(query === undefined ? {} : { query }),
          ...(selectedBranch === undefined ? {} : { selectedBranch }),
        }),
      fetchRemoteBranches: ({ environmentId }) =>
        reads.fetchRemoteBranches(environmentId),
      viewed: ({ environmentId, target, paths }) =>
        viewed.list(environmentId, target, paths),
      markViewed: ({ environmentId, target, path, revision }) =>
        viewed.mark(environmentId, target, path, revision),
      clearViewed: ({ environmentId, target, path }) =>
        viewed.clear(environmentId, target, path),
      async setMergeBase({ environmentId, mergeBaseBranch }) {
        if (parseThreadRepositoryId(environmentId) !== null) {
          await workspaces.requireKnown(environmentId);
          const implicit = await workspaceDefaultBranch(environmentId);
          const persisted =
            mergeBaseBranch === null || mergeBaseBranch === implicit
              ? null
              : mergeBaseBranch;
          if (persisted !== (await workspaces.mergeBaseBranch(environmentId))) {
            await workspaces.setMergeBaseBranch(environmentId, persisted);
            reads.clearCaches(environmentId);
            pult.rpc.experimental_invalidate([gitStatusTag(environmentId)]);
          }
          return { ok: true as const };
        }
        const environment = await pult.sdk.environments.get({ environmentId });
        if (environment.status !== "ready" || environment.path === null) {
          return { ok: false as const, environmentStatus: environment.status };
        }
        const implicit = resolveEnvironmentMergeBaseBranch({
          mergeBaseBranch: null,
          baseBranch: environment.baseBranch,
          defaultBranch:
            (await workspaceDefaultBranch(environmentId)) ??
            environment.defaultBranch,
        });
        const persisted =
          mergeBaseBranch === null || mergeBaseBranch === implicit
            ? null
            : mergeBaseBranch;
        if (persisted !== environment.mergeBaseBranch) {
          await pult.sdk.environments.update({
            environmentId,
            mergeBaseBranch: persisted,
          });
          void statusRow(environmentId);
        }
        return { ok: true as const };
      },
      refresh({ environmentId }) {
        reads.clearCaches(environmentId);
        generations.reset(environmentId);
        pult.rpc.experimental_invalidate([
          gitStatusTag(environmentId),
          gitFilesTag(environmentId),
          gitRefsTag(environmentId),
        ]);
        return { ok: true as const };
      },
    },
    {
      experimental_discoverable: true,
      experimental_description:
        "Git status, changed files, diffs and Viewed marks for Pult environments.",
    },
  );

  for (const method of [
    "status",
    "files",
    "patches",
    "branches",
    "viewed",
  ] as const) {
    pult.rpc.experimental_whileWatched(method, (read, signal) => {
      if ("key" in read) {
        const environmentId =
          method === "patches"
            ? parseGitPatchKey(read.key)?.environmentId
            : read.key;
        if (environmentId !== undefined)
          watchEnvironment(environmentId, signal);
        return;
      }
      const input = read.input;
      if (
        typeof input === "object" &&
        input !== null &&
        !Array.isArray(input) &&
        typeof input.environmentId === "string"
      ) {
        watchEnvironment(input.environmentId, signal);
      }
    });
  }

  pult.rpc.experimental_whileWatched("threadRepositories", (read, signal) => {
    if ("key" in read) return;
    const input = read.input;
    if (
      typeof input === "object" &&
      input !== null &&
      !Array.isArray(input) &&
      typeof input.threadId === "string"
    ) {
      watchThread(input.threadId, signal);
    }
  });

  pult.cli.register(
    createGitCli(reads, viewed, repositories, pult, mergeRequestProviders),
  );
  pult.onDispose(() => {
    stopEnvironmentEvents?.();
    stopEnvironmentEvents = null;
    watchedEnvironments.clear();
    watchedThreads.clear();
    servedStatus.clear();
    invalidator.dispose();
  });
}
