import type Database from "better-sqlite3";
import type {
  Application,
  MergeRequest,
  MergeRequestOrigin,
  ThreadMergeRequestEntry,
} from "../contract.js";
import { remoteProjectPath } from "./applications.js";
import type { CachedMergeRequest } from "./cache.js";
import { mergeRequestKey, preferredForBranch } from "./model.js";
import {
  THREAD_REFERENCES_MAX,
  completedItemText,
  parseMergeRequestReferences,
  referenceId,
  type MergeRequestReference,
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

export interface RepositoryHead {
  path: string;
  branch: string | null;
  remoteUrls: readonly string[];
}

export interface ThreadEventPage {
  seq: number;
  item: unknown;
}

export interface FoundMergeRequest {
  key: string;
  origins: MergeRequestOrigin[];
  repositoryPath: string | null;
}

export interface ThreadScanState {
  scannedSeq: number;
  references: MergeRequestReference[];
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

function isReference(value: unknown): value is MergeRequestReference {
  if (typeof value !== "object" || value === null) return false;
  const kind: unknown = Reflect.get(value, "kind");
  const iid: unknown = Reflect.get(value, "iid");
  if (typeof iid !== "number" || !Number.isSafeInteger(iid) || iid <= 0)
    return false;
  if (kind === "bare") return true;
  const sourceId: unknown = Reflect.get(value, "sourceId");
  return (
    kind === "project" &&
    typeof Reflect.get(value, "projectPath") === "string" &&
    (sourceId === null || typeof sourceId === "string")
  );
}

const ORIGINS: readonly MergeRequestOrigin[] = [
  "environment",
  "repository",
  "reference",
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
      const found = parseJson(row.found);
      return {
        scannedSeq: row.scanned_seq,
        references: Array.isArray(references)
          ? references.filter(isReference)
          : [],
        found: Array.isArray(found) ? found.filter(isFound) : [],
      };
    },
    write(threadId, state, now) {
      upsert.run({
        threadId,
        scannedSeq: state.scannedSeq,
        refs: JSON.stringify(state.references),
        found: JSON.stringify(state.found),
        updatedAt: now.toISOString(),
      });
    },
  };
}

export function mergeReferences(
  known: readonly MergeRequestReference[],
  added: readonly MergeRequestReference[],
): MergeRequestReference[] {
  const byId = new Map(known.map((reference) => [referenceId(reference), reference]));
  for (const reference of added) {
    byId.delete(referenceId(reference));
    byId.set(referenceId(reference), reference);
  }
  return [...byId.values()].slice(-THREAD_REFERENCES_MAX);
}

export async function scanThreadReferences(input: {
  afterSeq: number;
  sources: readonly ReferenceSource[];
  listEvents: (afterSeq: number) => Promise<readonly ThreadEventPage[]>;
}): Promise<{ scannedSeq: number; references: MergeRequestReference[] }> {
  let afterSeq = input.afterSeq;
  const references: MergeRequestReference[] = [];
  for (let page = 0; page < EVENT_PAGES_PER_SCAN; page += 1) {
    const rows = await input.listEvents(afterSeq);
    for (const row of rows) {
      afterSeq = Math.max(afterSeq, row.seq);
      const text = completedItemText(row.item);
      if (text.length === 0) continue;
      references.push(...parseMergeRequestReferences(text, input.sources));
    }
    if (rows.length < EVENT_PAGE_SIZE) break;
  }
  return { scannedSeq: afterSeq, references };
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

export function resolveReferenceKeys(
  references: readonly MergeRequestReference[],
  applications: readonly Pick<Application, "sourceId" | "projectPath">[],
  sources: readonly ReferenceSource[],
  bareProjects: readonly ApplicationTarget[],
): string[] {
  const keys: string[] = [];
  for (const reference of references) {
    if (reference.kind === "bare") {
      const only = bareProjects.length === 1 ? bareProjects[0] : undefined;
      if (only !== undefined)
        keys.push(mergeRequestKey(only.sourceId, only.projectPath, reference.iid));
      continue;
    }
    if (reference.sourceId !== null) {
      keys.push(
        mergeRequestKey(reference.sourceId, reference.projectPath, reference.iid),
      );
      continue;
    }
    const lower = reference.projectPath.toLowerCase();
    const matching = applications.filter(
      (application) => application.projectPath.toLowerCase() === lower,
    );
    const target =
      matching.length === 1
        ? matching[0]
        : matching.length === 0 && sources.length === 1
          ? { sourceId: sources[0]!.id, projectPath: reference.projectPath }
          : undefined;
    if (target !== undefined)
      keys.push(mergeRequestKey(target.sourceId, target.projectPath, reference.iid));
  }
  return [...new Set(keys)];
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
  threadEnvironment: (
    threadId: string,
  ) => Promise<{ environmentId: string; projectId: string; branchName: string | null; path: string | null } | null>;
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

  async function run(threadId: string): Promise<CollectedThreadMergeRequests> {
    const [sources, applications, environment, heads] = await Promise.all([
      options.sources(),
      options.applications(),
      options.threadEnvironment(threadId),
      options.repositoryHeads(threadId).catch((): RepositoryHead[] => []),
    ]);
    const previous = options.store.read(threadId);
    const scan = await scanThreadReferences({
      afterSeq: previous?.scannedSeq ?? 0,
      sources,
      listEvents: (afterSeq) => options.listEvents(threadId, afterSeq),
    });
    const references = mergeReferences(previous?.references ?? [], scan.references);
    const found = new Map<string, FoundMergeRequest>();
    const projects: ApplicationTarget[] = [];
    if (environment !== null) {
      const targets = applications
        .filter((application) => application.projectId === environment.projectId)
        .map((application) => ({
          sourceId: application.sourceId,
          projectPath: application.projectPath,
        }));
      projects.push(...targets);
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
      projects.push(...targets);
      if (head.branch === null) continue;
      const preferred = preferredForBranch(options.byBranch(targets, head.branch));
      if (preferred !== null) addFound(found, preferred.key, "repository", head.path);
    }
    const uniqueProjects = [
      ...new Map(
        projects.map((target) => [
          `${target.sourceId}:${target.projectPath.toLowerCase()}`,
          target,
        ]),
      ).values(),
    ];
    for (const key of resolveReferenceKeys(
      references,
      applications,
      sources,
      uniqueProjects,
    )) {
      const repository = heads.find((head) =>
        repositoryTargets(head, sources).some(
          (target) =>
            key.startsWith(`${target.sourceId}:`) &&
            key
              .slice(target.sourceId.length + 1, key.lastIndexOf("!"))
              .toLowerCase() === target.projectPath.toLowerCase(),
        ),
      );
      addFound(found, key, "reference", repository?.path ?? null);
    }
    const foundList = [...found.values()];
    if (
      previous === null ||
      previous.scannedSeq !== scan.scannedSeq ||
      !sameFound(previous.found, foundList)
    ) {
      options.store.write(
        threadId,
        { scannedSeq: scan.scannedSeq, references, found: foundList },
        options.now(),
      );
      if (previous === null || !sameFound(previous.found, foundList))
        options.onChanged(threadId);
    }
    return {
      environmentId: environment?.environmentId ?? null,
      entries: await resolveEntries(foundList),
    };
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

