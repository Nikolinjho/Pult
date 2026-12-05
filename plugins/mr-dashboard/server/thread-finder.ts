export interface ThreadOnBranch {
  id: string;
  branchName: string | null;
  parentThreadId: string | null;
  updatedAt: number;
}

export interface ThreadFinderOptions {
  listThreads: (projectId: string) => Promise<ThreadOnBranch[]>;
  now: () => number;
  ttlMs?: number;
}

const DEFAULT_TTL_MS = 30_000;

export function pickThreadForBranch(
  threads: readonly ThreadOnBranch[],
  branch: string,
): string | null {
  const matching = threads
    .filter((thread) => thread.branchName === branch)
    .sort(
      (left, right) =>
        Number(left.parentThreadId !== null) -
          Number(right.parentThreadId !== null) ||
        right.updatedAt - left.updatedAt,
    );
  return matching[0]?.id ?? null;
}

export function createThreadFinder(options: ThreadFinderOptions) {
  const ttl = options.ttlMs ?? DEFAULT_TTL_MS;
  const cached = new Map<
    string,
    { at: number; threads: Promise<ThreadOnBranch[]> }
  >();

  function threadsOf(projectId: string): Promise<ThreadOnBranch[]> {
    const entry = cached.get(projectId);
    if (entry !== undefined && options.now() - entry.at < ttl)
      return entry.threads;
    const threads = options.listThreads(projectId);
    cached.set(projectId, { at: options.now(), threads });
    threads.catch(() => cached.delete(projectId));
    return threads;
  }

  return {
    async find(projectId: string, branch: string): Promise<string | null> {
      return pickThreadForBranch(await threadsOf(projectId), branch);
    },
    invalidate(): void {
      cached.clear();
    },
  };
}
