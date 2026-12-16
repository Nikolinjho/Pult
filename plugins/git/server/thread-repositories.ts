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
  type ThreadRepositoryOwner,
} from "../contract.js";
import {
  parseThreadRepositoryId,
  threadRepositoryId,
} from "../thread-repository-id.js";

const REPOSITORY_LIST_TTL_MS = 5_000;
const REPOSITORY_LIST_MAX_ENTRIES = 256;
const HOST_CALL_TIMEOUT_MS = 15_000;
const REPOSITORY_WORKTREE_PATH_LIMIT = 50;
export const MAX_DESCENDANT_THREADS = 200;
const DESCENDANT_PAGE_SIZE = 100;
export const DESCENDANT_LOAD_CONCURRENCY = 8;

type Environment = Awaited<
  ReturnType<PultPluginApi["sdk"]["environments"]["get"]>
>;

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

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await run(items[index]!);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return results;
}

export interface DescendantThread {
  id: string;
  title: string | null;
  environmentId: string | null;
  updatedAt: number;
}

export async function listDescendants(
  pult: PultPluginApi,
  threadId: string,
  limit: number,
): Promise<DescendantThread[]> {
  const visited = new Set<string>([threadId]);
  const found: DescendantThread[] = [];
  const queue = [threadId];
  for (
    let index = 0;
    index < queue.length && found.length < limit;
    index += 1
  ) {
    const parentThreadId = queue[index]!;
    for (let offset = 0; found.length < limit;) {
      const page = await pult.sdk.threads.list({
        parentThreadId,
        includeHidden: true,
        limit: DESCENDANT_PAGE_SIZE,
        offset,
      });
      for (const thread of page) {
        if (found.length >= limit) break;
        if (thread.originKind !== null || visited.has(thread.id)) continue;
        visited.add(thread.id);
        found.push({
          id: thread.id,
          title: thread.title ?? thread.titleFallback ?? null,
          environmentId: thread.environmentId,
          updatedAt: thread.updatedAt,
        });
        queue.push(thread.id);
      }
      if (page.length < DESCENDANT_PAGE_SIZE) break;
      offset += page.length;
    }
  }
  return found;
}

export interface OwnEnvironment {
  hostId: string;
  path: string;
  gitEntry: ThreadRepository | null;
}

function repositoryKey(entry: { hostId: string; path: string }): string {
  return `${entry.hostId}\u0000${pathKey(entry.path)}`;
}

function isEnvironmentEntry(entry: ThreadRepository): boolean {
  return parseThreadRepositoryId(entry.id) === null;
}

function owners(entry: ThreadRepository): ThreadRepositoryOwner[] {
  return entry.origin.kind === "child" ? entry.origin.threads : [];
}

function latest(left: number | null, right: number | null): number | null {
  if (left === null) return right;
  if (right === null) return left;
  return Math.max(left, right);
}

function mergeOwners(
  left: ThreadRepository,
  right: ThreadRepository,
): ThreadRepository {
  const threads = [...owners(left)];
  for (const owner of owners(right)) {
    if (!threads.some((known) => known.id === owner.id)) threads.push(owner);
  }
  const preferred =
    !isEnvironmentEntry(left) && isEnvironmentEntry(right) ? right : left;
  const [first, ...rest] = threads;
  return {
    ...preferred,
    lastTouchedAt: latest(left.lastTouchedAt, right.lastTouchedAt),
    origin:
      first === undefined
        ? preferred.origin
        : { kind: "child", threads: [first, ...rest] },
  };
}

export function mergeChildEntries(
  own: readonly ThreadRepository[],
  children: readonly ThreadRepository[],
  ownEnvironment: OwnEnvironment | null,
): ThreadRepository[] {
  const ownEnvironmentKey =
    ownEnvironment === null ? null : repositoryKey(ownEnvironment);
  const merged = new Map<string, ThreadRepository>();
  for (const entry of children) {
    const key = repositoryKey(entry);
    if (key === ownEnvironmentKey) continue;
    const known = merged.get(key);
    merged.set(key, known === undefined ? entry : mergeOwners(known, entry));
  }
  const remaining: ThreadRepository[] = [];
  for (const entry of own) {
    const key = repositoryKey(entry);
    const child = merged.get(key);
    if (child === undefined) {
      remaining.push(entry);
    } else if (isEnvironmentEntry(child)) {
      merged.set(key, {
        ...child,
        lastTouchedAt: latest(child.lastTouchedAt, entry.lastTouchedAt),
      });
    } else {
      remaining.push(entry);
      merged.delete(key);
    }
  }
  const childEntries = sortThreadRepositories([...merged.values()]);
  const lead =
    childEntries.length > 0 &&
    ownEnvironment !== null &&
    ownEnvironment.gitEntry !== null
      ? [ownEnvironment.gitEntry]
      : [];
  return [...lead, ...sortThreadRepositories(remaining), ...childEntries];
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

interface OwnThreadListing {
  environment: Environment | null;
  updatedAt: number | null;
  environmentIsGitRepo: boolean;
  repositories: ThreadRepository[];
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
  const fullMemo = createAsyncTtlMemo<string, ThreadRepositoryListing>({
    ttlMs: () => REPOSITORY_LIST_TTL_MS,
    maxEntries: REPOSITORY_LIST_MAX_ENTRIES,
  });
  const ownMemo = createAsyncTtlMemo<string, OwnThreadListing>({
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
    return { environment, updatedAt: thread.updatedAt };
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
      const batch = candidates.slice(
        start,
        start + GIT_REPOSITORY_ROOTS_MAX_PATHS,
      );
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

  async function loadOwn(threadId: string): Promise<OwnThreadListing> {
    const located = await threadEnvironment(threadId);
    if (located === null) {
      return {
        environment: null,
        updatedAt: null,
        environmentIsGitRepo: false,
        repositories: [],
      };
    }
    return loadOwnIn(threadId, located.environment, located.updatedAt);
  }

  async function loadOwnIn(
    threadId: string,
    environment: Environment,
    updatedAt: number | null,
  ): Promise<OwnThreadListing> {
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
    if (candidates.length === 0) {
      return { environment, updatedAt, environmentIsGitRepo, repositories: [] };
    }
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
          name: getHostPathBasename(repository.path) ?? repository.path,
          projectId: project?.id ?? null,
          projectName: project?.name ?? null,
          hostId: environment.hostId,
          environmentId: environment.id,
          isWorktree: repository.isWorktree,
          lastTouchedAt: repository.lastTouchedAt,
          branchName: null,
          origin: { kind: "thread" },
        };
      }),
    );
    return {
      environment,
      updatedAt,
      environmentIsGitRepo,
      repositories: sortThreadRepositories(repositories),
    };
  }

  function ownListing(threadId: string): Promise<OwnThreadListing> {
    return ownMemo.run(threadId, () => loadOwn(threadId));
  }

  async function projectName(projectId: string): Promise<string | null> {
    try {
      return (await pult.sdk.projects.get({ projectId })).name;
    } catch {
      return null;
    }
  }

  async function environmentEntry(
    environment: Environment & { path: string },
    origin: ThreadRepository["origin"],
    lastTouchedAt: number | null,
  ): Promise<ThreadRepository> {
    return {
      id: environment.id,
      path: environment.path,
      name: getHostPathBasename(environment.path) ?? environment.path,
      projectId: environment.projectId,
      projectName: await projectName(environment.projectId),
      hostId: environment.hostId,
      environmentId: environment.id,
      isWorktree: environment.isWorktree,
      lastTouchedAt,
      branchName: environment.branchName || null,
      origin,
    };
  }

  async function environmentOrNull(
    environmentId: string,
  ): Promise<Environment | null> {
    try {
      return await pult.sdk.environments.get({ environmentId });
    } catch (error) {
      if (isNotFound(error)) {
        pult.log.debug(
          `Skipped deleted descendant environment ${environmentId}`,
        );
      } else {
        pult.log.warn(
          `Skipped descendant environment ${environmentId}: ${String(error)}`,
        );
      }
      return null;
    }
  }

  async function childPathEntries(
    owner: DescendantThread,
    environment: Environment,
  ): Promise<ThreadRepository[]> {
    const listed = await ownMemo.run(owner.id, () =>
      loadOwnIn(owner.id, environment, owner.updatedAt),
    );
    return listed.repositories.map((entry) => ({
      ...entry,
      origin: {
        kind: "child",
        threads: [{ id: owner.id, title: owner.title }],
      },
    }));
  }

  async function descendantEntries(
    threadId: string,
    ownEnvironmentId: string | null,
  ): Promise<ThreadRepository[]> {
    let descendants: DescendantThread[];
    try {
      descendants = await listDescendants(
        pult,
        threadId,
        MAX_DESCENDANT_THREADS,
      );
    } catch (error) {
      pult.log.warn(
        `Listed thread ${threadId} without descendants: ${String(error)}`,
      );
      return [];
    }
    const byEnvironment = new Map<string, DescendantThread[]>();
    for (const descendant of descendants) {
      const { environmentId } = descendant;
      if (environmentId === null || environmentId === ownEnvironmentId)
        continue;
      const known = byEnvironment.get(environmentId);
      if (known === undefined) byEnvironment.set(environmentId, [descendant]);
      else known.push(descendant);
    }
    const entries = await mapWithConcurrency(
      [...byEnvironment],
      DESCENDANT_LOAD_CONCURRENCY,
      async ([environmentId, threads]) => {
        const environment = await environmentOrNull(environmentId);
        if (environment === null) return [];
        const [first, ...rest] = threads.map(
          (thread): ThreadRepositoryOwner => ({
            id: thread.id,
            title: thread.title,
          }),
        );
        const { path } = environment;
        if (environment.isGitRepo && path !== null && first !== undefined) {
          return [
            await environmentEntry(
              { ...environment, path },
              { kind: "child", threads: [first, ...rest] },
              Math.max(...threads.map((thread) => thread.updatedAt)),
            ),
          ];
        }
        const entries: ThreadRepository[] = [];
        for (const thread of threads) {
          entries.push(
            ...(await childPathEntries(thread, environment).catch(
              (error: unknown): ThreadRepository[] => {
                pult.log.warn(
                  `Skipped repositories of descendant thread ${thread.id}: ${String(error)}`,
                );
                return [];
              },
            )),
          );
        }
        return entries;
      },
    );
    return entries.flat();
  }

  async function load(
    threadId: string,
    ownWithoutChildren: boolean,
  ): Promise<ThreadRepositoryListing> {
    const located = await threadEnvironment(threadId);
    const children = await descendantEntries(
      threadId,
      located?.environment.id ?? null,
    );
    if (located === null) {
      return {
        environmentIsGitRepo: false,
        repositories: mergeChildEntries([], children, null),
      };
    }
    const { environment } = located;
    const environmentIsGitRepo = environment.isGitRepo;
    if (children.length === 0 && environmentIsGitRepo && !ownWithoutChildren) {
      return { environmentIsGitRepo, repositories: [] };
    }
    const own = await ownMemo.run(threadId, () =>
      loadOwnIn(threadId, environment, located.updatedAt),
    );
    if (children.length === 0) {
      return { environmentIsGitRepo, repositories: own.repositories };
    }
    const path = environment.path;
    if (path === null) {
      return {
        environmentIsGitRepo,
        repositories: mergeChildEntries(own.repositories, children, null),
      };
    }
    const gitEntry = environmentIsGitRepo
      ? await environmentEntry(
          { ...environment, path },
          { kind: "thread" },
          own.updatedAt,
        )
      : null;
    return {
      environmentIsGitRepo,
      repositories: mergeChildEntries(own.repositories, children, {
        hostId: environment.hostId,
        path,
        gitEntry,
      }),
    };
  }

  function listing(threadId: string): Promise<ThreadRepositoryListing> {
    return memo.run(threadId, () => load(threadId, false));
  }

  async function list(threadId: string): Promise<ThreadRepository[]> {
    const listed = await fullMemo.run(threadId, () => load(threadId, true));
    return listed.repositories;
  }

  async function loadHeads(threadId: string): Promise<ThreadRepositoryHead[]> {
    const listingResult = await ownListing(threadId);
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
    list,
    async resolve(threadId, path) {
      const { repositories } = await ownListing(threadId);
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
      fullMemo.invalidateWhere((key) => key === threadId);
      ownMemo.invalidateWhere((key) => key === threadId);
      headsMemo.invalidateWhere((key) => key === threadId);
    },
  };
}
