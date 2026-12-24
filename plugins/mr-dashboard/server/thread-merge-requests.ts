import type Database from "better-sqlite3";
import type {
  Application,
  MergeRequest,
  MergeRequestOrigin,
  ThreadMergeRequestEntry,
} from "../contract.js";
import { remoteProjectPath } from "./applications.js";
import type { CachedMergeRequest } from "./cache.js";
import { parseMergeRequestKey, preferredForBranch } from "./model.js";
import {
  THREAD_REFERENCES_MAX,
  threadMergeRequestKeys,
  type ReferenceSource,
} from "./thread-references.js";

export const THREAD_MIGRATIONS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS thread_merge_requests (
     thread_id TEXT PRIMARY KEY,
     scanned_seq INTEGER NOT NULL,
     refs TEXT NOT NULL,
     found TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
];

export const EVENT_PAGE_SIZE = 100;
const EVENT_PAGES_PER_SCAN = 50;
const REFERENCE_RULES_VERSION = 2;

export interface RepositoryHead {
  path: string;
  branch: string | null;
  remoteUrls: readonly string[];
}

export interface ThreadEventPage {
  seq: number;
  type: string;
  data: unknown;
}

export interface FoundMergeRequest {
  key: string;
  origins: MergeRequestOrigin[];
  repositoryPath: string | null;
}

export interface ThreadScanState {
  scannedSeq: number;
  referenceKeys: string[];
  found: FoundMergeRequest[];
}

export interface ThreadMergeRequestStore {
  read(threadId: string): ThreadScanState | null;
  write(threadId: string, state: ThreadScanState, now: Date): void;
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

const ORIGINS: readonly MergeRequestOrigin[] = [
  "environment",
  "repository",
  "reference",
  "source",
];

function isFound(value: unknown): value is FoundMergeRequest {
  if (typeof value !== "object" || value === null) return false;
  const origins: unknown = Reflect.get(value, "origins");
  const repositoryPath: unknown = Reflect.get(value, "repositoryPath");
  return (
    typeof Reflect.get(value, "key") === "string" &&
    Array.isArray(origins) &&
    origins.every((origin) => ORIGINS.includes(origin as MergeRequestOrigin)) &&
    (repositoryPath === null || typeof repositoryPath === "string")
  );
}

export function createThreadMergeRequestStore(
  db: Database.Database,
): ThreadMergeRequestStore {
  const select = db.prepare<[string], { scanned_seq: number; refs: string; found: string }>(
    "SELECT scanned_seq, refs, found FROM thread_merge_requests WHERE thread_id = ?",
  );
  const upsert = db.prepare(
    `INSERT INTO thread_merge_requests (thread_id, scanned_seq, refs, found, updated_at)
     VALUES (@threadId, @scannedSeq, @refs, @found, @updatedAt)
     ON CONFLICT(thread_id) DO UPDATE SET
       scanned_seq = excluded.scanned_seq,
       refs = excluded.refs,
       found = excluded.found,
       updated_at = excluded.updated_at`,
  );
  return {
    read(threadId) {
      const row = select.get(threadId);
      if (row === undefined) return null;
      const references = parseJson(row.refs);
      if (typeof references !== "object" || references === null) return null;
      const keys: unknown = Reflect.get(references, "keys");
      if (!Array.isArray(keys)) return null;
      const found = parseJson(row.found);
      return {
        scannedSeq:
          Reflect.get(references, "rulesVersion") === REFERENCE_RULES_VERSION
            ? row.scanned_seq
            : 0,
        referenceKeys: keys.filter(
          (key): key is string => typeof key === "string" && parseMergeRequestKey(key) !== null,
        ),
        found: Array.isArray(found) ? found.filter(isFound) : [],
      };
    },
    write(threadId, state, now) {
      upsert.run({
        threadId,
        scannedSeq: state.scannedSeq,
        refs: JSON.stringify({
          rulesVersion: REFERENCE_RULES_VERSION,
          keys: state.referenceKeys,
        }),
        found: JSON.stringify(state.found),
        updatedAt: now.toISOString(),
      });
    },
  };
}

async function scanThreadReferences(input: {
  afterSeq: number;
  sources: readonly ReferenceSource[];
  listEvents: (afterSeq: number) => Promise<readonly ThreadEventPage[]>;
}): Promise<{ scannedSeq: number; referenceKeys: string[] }> {
  let afterSeq = input.afterSeq;
  const keys = new Set<string>();
  for (let page = 0; page < EVENT_PAGES_PER_SCAN; page += 1) {
    const rows = await input.listEvents(afterSeq);
    for (const row of rows) {
      afterSeq = Math.max(afterSeq, row.seq);
      for (const key of threadMergeRequestKeys(row.type, row.data, input.sources)) {
        keys.delete(key);
        keys.add(key);
      }
    }
    if (rows.length < EVENT_PAGE_SIZE) break;
  }
  return { scannedSeq: afterSeq, referenceKeys: [...keys].slice(-THREAD_REFERENCES_MAX) };
}

export interface ApplicationTarget {
  sourceId: string;
  projectPath: string;
}

export function repositoryTargets(
  head: RepositoryHead,
  sources: readonly ReferenceSource[],
): ApplicationTarget[] {
  const targets = new Map<string, ApplicationTarget>();
  for (const remote of head.remoteUrls) {
    for (const source of sources) {
      let projectPath: string | null;
      try {
        projectPath = remoteProjectPath(remote, source);
      } catch {
        projectPath = null;
      }
      if (projectPath === null) continue;
      targets.set(`${source.id}:${projectPath.toLowerCase()}`, {
        sourceId: source.id,
        projectPath,
      });
    }
  }
  return [...targets.values()];
}

const STATE_RANK: Record<MergeRequest["state"], number> = {
  open: 0,
  draft: 0,
  merged: 1,
  closed: 2,
};

export function orderThreadMergeRequests<
  T extends { mergeRequest: Pick<MergeRequest, "state" | "updatedAt"> },
>(entries: readonly T[]): T[] {
  return [...entries].sort(
    (left, right) =>
      STATE_RANK[left.mergeRequest.state] - STATE_RANK[right.mergeRequest.state] ||
      Date.parse(right.mergeRequest.updatedAt) -
        Date.parse(left.mergeRequest.updatedAt),
  );
}

export function addFound(
  found: Map<string, FoundMergeRequest>,
  key: string,
  origin: MergeRequestOrigin,
  repositoryPath: string | null,
): void {
  const known = found.get(key);
  if (known === undefined) {
    found.set(key, { key, origins: [origin], repositoryPath });
    return;
  }
  if (!known.origins.includes(origin)) known.origins.push(origin);
  if (known.repositoryPath === null && repositoryPath !== null)
    known.repositoryPath = repositoryPath;
}

export interface ThreadMergeRequestCollectorOptions {
  store: ThreadMergeRequestStore;
  sources: () => Promise<readonly ReferenceSource[]>;
  applications: () => Promise<readonly Application[]>;
  threadContext: (threadId: string) => Promise<{
    sourceThreadId: string | null;
    environment: {
      environmentId: string;
      projectId: string;
      branchName: string | null;
      path: string | null;
    } | null;
  } | null>;
  repositoryHeads: (threadId: string) => Promise<readonly RepositoryHead[]>;
  listEvents: (threadId: string, afterSeq: number) => Promise<readonly ThreadEventPage[]>;
  byBranch: (targets: readonly ApplicationTarget[], branch: string) => CachedMergeRequest[];
  lookup: (key: string) => Promise<MergeRequest | null>;
  onChanged: (threadId: string) => void;
  now: () => Date;
}

export interface CollectedThreadMergeRequests {
  environmentId: string | null;
  entries: Omit<ThreadMergeRequestEntry, "watch">[];
}

function sameFound(
  left: readonly FoundMergeRequest[],
  right: readonly FoundMergeRequest[],
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function createThreadMergeRequestCollector(
  options: ThreadMergeRequestCollectorOptions,
) {
  const running = new Map<string, Promise<CollectedThreadMergeRequests>>();

  async function resolveEntries(
    found: readonly FoundMergeRequest[],
  ): Promise<Omit<ThreadMergeRequestEntry, "watch">[]> {
    const entries = await Promise.all(
      found.map(async (entry) => {
        const mergeRequest = await options.lookup(entry.key);
        return mergeRequest === null
          ? null
          : {
              mergeRequest,
              origins: ORIGINS.filter((origin) => entry.origins.includes(origin)),
              repositoryPath: entry.repositoryPath,
            };
      }),
    );
    return orderThreadMergeRequests(
      entries.filter((entry): entry is NonNullable<typeof entry> => entry !== null),
    );
  }

  async function discover(
    threadId: string,
    visited: Set<string>,
  ): Promise<{ environmentId: string | null; found: FoundMergeRequest[] }> {
    visited.add(threadId);
    const [sources, applications, context, heads] = await Promise.all([
      options.sources(),
      options.applications(),
      options.threadContext(threadId),
      options.repositoryHeads(threadId).catch((): RepositoryHead[] => []),
    ]);
    if (context === null) return { environmentId: null, found: [] };
    const { environment, sourceThreadId } = context;
    const previous = options.store.read(threadId);
    const scan = await scanThreadReferences({
      afterSeq: previous?.scannedSeq ?? 0,
      sources,
      listEvents: (afterSeq) => options.listEvents(threadId, afterSeq),
    });
    const keys = new Set(previous?.referenceKeys ?? []);
    for (const key of scan.referenceKeys) {
      keys.delete(key);
      keys.add(key);
    }
    const referenceKeys = [...keys].slice(-THREAD_REFERENCES_MAX);
    const found = new Map<string, FoundMergeRequest>();
    if (environment !== null) {
      const targets = applications
        .filter((application) => application.projectId === environment.projectId)
        .map((application) => ({
          sourceId: application.sourceId,
          projectPath: application.projectPath,
        }));
      if (environment.branchName !== null) {
        const preferred = preferredForBranch(
          options.byBranch(targets, environment.branchName),
        );
        if (preferred !== null)
          addFound(found, preferred.key, "environment", environment.path);
      }
    }
    for (const head of heads) {
      const targets = repositoryTargets(head, sources);
      if (head.branch === null) continue;
      const preferred = preferredForBranch(options.byBranch(targets, head.branch));
      if (preferred !== null) addFound(found, preferred.key, "repository", head.path);
    }
    for (const key of referenceKeys) addFound(found, key, "reference", null);
    if (environment === null && found.size === 0) {
      for (const entry of previous?.found ?? []) {
        if (entry.origins.includes("environment"))
          addFound(found, entry.key, "environment", null);
      }
    }
    if (found.size === 0 && sourceThreadId && !visited.has(sourceThreadId)) {
      const source =
        options.store.read(sourceThreadId) ??
        (await discover(sourceThreadId, visited));
      for (const entry of source.found)
        addFound(found, entry.key, "source", null);
    }
    const foundList = [...found.values()];
    if (
      previous === null ||
      previous.scannedSeq !== scan.scannedSeq ||
      !sameFound(previous.found, foundList)
    ) {
      options.store.write(
        threadId,
        { scannedSeq: scan.scannedSeq, referenceKeys, found: foundList },
        options.now(),
      );
      if (previous === null || !sameFound(previous.found, foundList))
        options.onChanged(threadId);
    }
    return {
      environmentId: environment?.environmentId ?? null,
      found: foundList,
    };
  }

  async function run(threadId: string): Promise<CollectedThreadMergeRequests> {
    const { environmentId, found } = await discover(threadId, new Set());
    return { environmentId, entries: await resolveEntries(found) };
  }

  return {
    collect(threadId: string): Promise<CollectedThreadMergeRequests> {
      const known = running.get(threadId);
      if (known !== undefined) return known;
      const promise = run(threadId).finally(() => running.delete(threadId));
      running.set(threadId, promise);
      return promise;
    },
    async remembered(
      threadId: string,
    ): Promise<Omit<ThreadMergeRequestEntry, "watch">[] | null> {
      const state = options.store.read(threadId);
      if (state === null) return null;
      return resolveEntries(state.found);
    },
  };
}

