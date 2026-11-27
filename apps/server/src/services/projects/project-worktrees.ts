import { areHostPathsEqual } from "@pult/domain";
import type { WorkSessionDeps } from "../../types.js";
import { callHostOnlineRpc } from "../hosts/online-rpc.js";

const WORKTREE_LIST_TIMEOUT_MS = 3_000;
const WORKTREE_LIST_CACHE_TTL_MS = 15_000;

export interface ProjectWorktree {
  path: string;
  branchName: string | null;
}

interface CachedWorktreeList {
  expiresAt: number;
  worktrees: Promise<ProjectWorktree[]>;
}

const worktreeListCaches = new WeakMap<
  object,
  Map<string, CachedWorktreeList>
>();

function worktreeListCache(deps: WorkSessionDeps) {
  let cache = worktreeListCaches.get(deps.db);
  if (cache === undefined) {
    cache = new Map();
    worktreeListCaches.set(deps.db, cache);
  }
  return cache;
}

async function fetchProjectWorktrees(
  deps: WorkSessionDeps,
  args: { hostId: string; sourcePath: string },
): Promise<ProjectWorktree[]> {
  if (!deps.hub.hasDaemonForHost(args.hostId)) {
    throw new Error("Host daemon is not connected");
  }
  const result = await callHostOnlineRpc(deps, {
    hostId: args.hostId,
    timeoutMs: WORKTREE_LIST_TIMEOUT_MS,
    command: { type: "host.list_git_worktrees", path: args.sourcePath },
  });
  return result.worktrees.filter(
    (worktree) => !areHostPathsEqual(worktree.path, args.sourcePath),
  );
}

export function listProjectWorktrees(
  deps: WorkSessionDeps,
  args: { hostId: string; sourcePath: string },
): Promise<ProjectWorktree[]> {
  const cache = worktreeListCache(deps);
  const key = `${args.hostId}\u0000${args.sourcePath}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (cached !== undefined && cached.expiresAt > now) {
    return cached.worktrees;
  }
  const worktrees = fetchProjectWorktrees(deps, args).catch(
    (): ProjectWorktree[] => [],
  );
  cache.set(key, { expiresAt: now + WORKTREE_LIST_CACHE_TTL_MS, worktrees });
  return worktrees;
}

export async function findProjectWorktree(
  deps: WorkSessionDeps,
  args: { hostId: string; sourcePath: string; worktreePath: string },
): Promise<ProjectWorktree | null> {
  const worktrees = await listProjectWorktrees(deps, args);
  return (
    worktrees.find((worktree) =>
      areHostPathsEqual(worktree.path, args.worktreePath),
    ) ?? null
  );
}
