import {
  experimental_PultHttpError,
  experimental_PluginRpcRefusal,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import {
  areHostPathsEqual,
  getHostPathBasename,
  getHostPathComparisonKey,
} from "@pult/domain";
import { createAsyncTtlMemo } from "@pult/async-cache";
import {
  GIT_REPOSITORY_ROOTS_MAX_PATHS,
  gitHostContract,
  type GitRepositoryHead,
  type GitRepositoryRoot,
  type ThreadRepository,
  type ThreadRepositoryHead,
} from "../contract.js";
import { threadRepositoryId } from "../thread-repository-id.js";

const REPOSITORY_LIST_TTL_MS = 5_000;
const REPOSITORY_LIST_MAX_ENTRIES = 256;
const HOST_CALL_TIMEOUT_MS = 15_000;
const REPOSITORY_WORKTREE_PATH_LIMIT = 50;

export interface ThreadRepositoryCandidate {
  path: string;
  lastTouchedAt: number | null;
}

export interface ResolvedRootCandidate {
  candidate: ThreadRepositoryCandidate;
  root: GitRepositoryRoot | null;
}

export interface GroupedThreadRepository {
  path: string;
  isWorktree: boolean;
  worktreePaths: string[];
  lastTouchedAt: number | null;
}

function pathKey(path: string): string {
  return getHostPathComparisonKey(path) ?? path;
}

export function mergeRepositoryCandidates(
  folders: readonly string[],
  touched: readonly ThreadRepositoryCandidate[],
): ThreadRepositoryCandidate[] {
  const merged = new Map<string, ThreadRepositoryCandidate>();
  for (const candidate of touched) {
    const key = pathKey(candidate.path);
    const known = merged.get(key);
    if (
      known === undefined ||
      (known.lastTouchedAt ?? -1) < (candidate.lastTouchedAt ?? -1)
    ) {
      merged.set(key, candidate);
    }
  }
  for (const path of folders) {
    const key = pathKey(path);
    if (!merged.has(key)) merged.set(key, { path, lastTouchedAt: null });
  }
  return [...merged.values()];
}

export function groupRepositoryRoots(
  resolved: readonly ResolvedRootCandidate[],
  environmentPath: string | null,
): GroupedThreadRepository[] {
  const repositories = new Map<string, GroupedThreadRepository>();
  for (const { candidate, root } of resolved) {
    if (root === null) continue;
    if (
      environmentPath !== null &&
      areHostPathsEqual(environmentPath, root.toplevel)
    ) {
      continue;
    }
    const key = pathKey(root.toplevel);
    const known = repositories.get(key);
    if (known === undefined) {
      repositories.set(key, {
        path: root.toplevel,
        isWorktree: root.isLinkedWorktree,
        worktreePaths: root.worktreePaths,
        lastTouchedAt: candidate.lastTouchedAt,
      });
      continue;
    }
    if ((known.lastTouchedAt ?? -1) < (candidate.lastTouchedAt ?? -1)) {
      known.lastTouchedAt = candidate.lastTouchedAt;
    }
  }
  return [...repositories.values()];
}

export function sortThreadRepositories<
  T extends { name: string; path: string; lastTouchedAt: number | null },
>(repositories: readonly T[]): T[] {
  return [...repositories].sort(
    (left, right) =>
      (right.lastTouchedAt ?? -1) - (left.lastTouchedAt ?? -1) ||
      left.name.localeCompare(right.name) ||
      left.path.localeCompare(right.path),
  );
}

function isNotFound(error: unknown): boolean {
  return error instanceof experimental_PultHttpError && error.status === 404;
}

export interface ThreadRepositoryWorkspace {
  threadId: string;
  environmentId: string;
  hostId: string;
  path: string;
}

export interface ThreadRepositoryListing {
  environmentIsGitRepo: boolean;
  repositories: ThreadRepository[];
}

export function joinRepositoryHeads(
  repositories: readonly ThreadRepository[],
  heads: readonly GitRepositoryHead[],
): ThreadRepositoryHead[] {
  return repositories.map((repository) => {
    const head = heads.find((entry) =>
      areHostPathsEqual(entry.path, repository.path),
    );
    return {
      id: repository.id,
      path: repository.path,
      name: repository.name,
      projectId: repository.projectId,
      branch: head?.branch ?? null,
      remoteUrls: head?.remoteUrls ?? [],
    };
  });
}

export interface ThreadRepositories {
  listing(threadId: string): Promise<ThreadRepositoryListing>;
  heads(threadId: string): Promise<ThreadRepositoryHead[]>;
  list(threadId: string): Promise<ThreadRepository[]>;
  resolve(threadId: string, path: string): Promise<ThreadRepositoryWorkspace>;
  exists(threadId: string): Promise<boolean>;
  forget(threadId: string): void;
}

export function createThreadRepositories(
  pult: PultPluginApi,
): ThreadRepositories {
  const host = pult.hosts.experimental_client({ contract: gitHostContract });
  const memo = createAsyncTtlMemo<string, ThreadRepositoryListing>({
    ttlMs: () => REPOSITORY_LIST_TTL_MS,
    maxEntries: REPOSITORY_LIST_MAX_ENTRIES,
  });
  const headsMemo = createAsyncTtlMemo<string, ThreadRepositoryHead[]>({
    ttlMs: () => REPOSITORY_LIST_TTL_MS,
    maxEntries: REPOSITORY_LIST_MAX_ENTRIES,
  });

  async function threadEnvironment(threadId: string) {
    let thread;
    try {
      thread = await pult.sdk.threads.get({ threadId });
    } catch (error) {
      if (isNotFound(error)) {
        throw new experimental_PluginRpcRefusal({
          code: "not_found",
          message: `Thread not found: ${threadId}`,
        });
      }
      throw error;
    }
    if (thread.environmentId === null) return null;
    const environment = await pult.sdk.environments.get({
      environmentId: thread.environmentId,
    });
    return environment;
  }

  async function resolveRoots(
    hostId: string,
    candidates: readonly ThreadRepositoryCandidate[],
  ): Promise<ResolvedRootCandidate[]> {
    const resolved: ResolvedRootCandidate[] = [];
    for (
      let start = 0;
      start < candidates.length;
      start += GIT_REPOSITORY_ROOTS_MAX_PATHS
    ) {
      const batch = candidates.slice(start, start + GIT_REPOSITORY_ROOTS_MAX_PATHS);
      const result = await host.call(
        "repositoryRoots",
        { paths: batch.map((candidate) => candidate.path) },
        { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS },
      );
      batch.forEach((candidate, index) => {
        resolved.push({ candidate, root: result.roots[index]?.root ?? null });
      });
    }
    return resolved;
  }

  async function projectFor(
    hostId: string,
    worktreePaths: readonly string[],
  ): Promise<{ id: string; name: string } | null> {
    if (worktreePaths.length === 0) return null;
    try {
      const { project } = await pult.sdk.projects.git.resolveRepository({
        hostId,
        worktreePaths: worktreePaths.slice(0, REPOSITORY_WORKTREE_PATH_LIMIT),
      });
      return project;
    } catch {
      return null;
    }
  }

  async function load(threadId: string): Promise<ThreadRepositoryListing> {
    const environment = await threadEnvironment(threadId);
    if (environment === null) {
      return { environmentIsGitRepo: false, repositories: [] };
    }
    const environmentIsGitRepo = environment.isGitRepo;
    const [folders, touched] = await Promise.all([
      pult.sdk.threads
        .workspaceFolders({ threadId })
        .then((entries) => entries.map((entry) => entry.path))
        .catch((): string[] => []),
      pult.sdk.threads
        .touchedPaths({ threadId, activity: "changed" })
        .then((response) => response.paths)
        .catch((): ThreadRepositoryCandidate[] => []),
    ]);
    const candidates = mergeRepositoryCandidates(folders, touched);
    if (candidates.length === 0) return { environmentIsGitRepo, repositories: [] };
    const grouped = groupRepositoryRoots(
      await resolveRoots(environment.hostId, candidates),
      environment.path,
    );
    const repositories = await Promise.all(
      grouped.map(async (repository): Promise<ThreadRepository> => {
        const project = await projectFor(
          environment.hostId,
          repository.worktreePaths,
        );
        return {
          id: threadRepositoryId({ threadId, path: repository.path }),
          path: repository.path,
          name:
            getHostPathBasename(repository.path) ?? repository.path,
          projectId: project?.id ?? null,
          projectName: project?.name ?? null,
          hostId: environment.hostId,
          environmentId: environment.id,
          isWorktree: repository.isWorktree,
          lastTouchedAt: repository.lastTouchedAt,
        };
      }),
    );
    return {
      environmentIsGitRepo,
      repositories: sortThreadRepositories(repositories),
    };
  }

  function listing(threadId: string): Promise<ThreadRepositoryListing> {
    return memo.run(threadId, () => load(threadId));
  }

  async function loadHeads(threadId: string): Promise<ThreadRepositoryHead[]> {
    const listingResult = await listing(threadId);
    const repositories = listingResult.repositories.filter(
      (repository) => repository.lastTouchedAt !== null,
    );
    const hostId = repositories[0]?.hostId;
    if (hostId === undefined) return [];
    const heads: GitRepositoryHead[] = [];
    for (
      let start = 0;
      start < repositories.length;
      start += GIT_REPOSITORY_ROOTS_MAX_PATHS
    ) {
      const batch = repositories.slice(
        start,
        start + GIT_REPOSITORY_ROOTS_MAX_PATHS,
      );
      const result = await host
        .call(
          "repositoryHeads",
          { paths: batch.map((repository) => repository.path) },
          { hostId, timeoutMs: HOST_CALL_TIMEOUT_MS },
        )
        .catch(() => ({ heads: [] as GitRepositoryHead[] }));
      heads.push(...result.heads);
    }
    return joinRepositoryHeads(repositories, heads);
  }

  function heads(threadId: string): Promise<ThreadRepositoryHead[]> {
    return headsMemo.run(threadId, () => loadHeads(threadId));
  }

  return {
    listing,
    heads,
    list: async (threadId) => (await listing(threadId)).repositories,
    async resolve(threadId, path) {
      const { repositories } = await listing(threadId);
      const repository = repositories.find((entry) =>
        areHostPathsEqual(entry.path, path),
      );
      if (repository === undefined) {
        throw new experimental_PluginRpcRefusal({
          code: "not_found",
          message: `Repository is not part of thread ${threadId}: ${path}`,
        });
      }
      return {
        threadId,
        environmentId: repository.environmentId,
        hostId: repository.hostId,
        path: repository.path,
      };
    },
    async exists(threadId) {
      try {
        await pult.sdk.threads.get({ threadId });
        return true;
      } catch (error) {
        if (isNotFound(error)) return false;
        throw error;
      }
    },
    forget(threadId) {
      memo.invalidateWhere((key) => key === threadId);
      headsMemo.invalidateWhere((key) => key === threadId);
    },
  };
}
