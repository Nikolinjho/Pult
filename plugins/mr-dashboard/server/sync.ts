import type { PluginLogger } from "@pult/plugin-sdk";
import {
  AUTHORED_MERGED_WINDOW_DAYS,
  type MergeRequestRelation,
  type Source,
  type SourceConnection,
  type SourceError,
  type SourceSyncError,
  type SyncResult,
} from "../contract.js";
import type {
  CachedMergeRequest,
  CachedRow,
  MergeRequestCache,
  MergeRequestChange,
} from "./cache.js";
import type { ConfigStore } from "./config-store.js";
import type { CredentialStore } from "./credentials.js";
import {
  authorOf,
  createdAtOf,
  descriptionOf,
  fetchApprovals,
  fetchRelation,
  fetchSingleMergeRequest,
  fetchUnresolvedDiscussions,
  fetchViewer,
  isDraft,
  normalizeState,
  projectPathOf,
  type GitlabListMergeRequest,
  type GitlabViewer,
  type RelationQuery,
} from "./gitlab-api.js";
import {
  createGitlabClient,
  isSourceRequestError,
  type FetchLike,
  type GitlabClient,
} from "./gitlab-client.js";
import {
  attentionReasons,
  priorUnresolvedFromOthers,
  unresolvedFromOthers,
  mergeRequestKey,
  parseMergeRequestKey,
  sortRelations,
} from "./model.js";

const ENRICH_CONCURRENCY = 4;

export type MergeRequestChangeListener = (
  changes: readonly MergeRequestChange[],
) => void;

export interface SourceSession {
  source: Source;
  client: GitlabClient;
  viewer: GitlabViewer;
}

export interface SyncEngine {
  syncAll(): Promise<SyncResult>;
  refreshActivePipelines(): Promise<void>;
  refreshMergeRequest(key: string): Promise<CachedMergeRequest | null>;
  session(sourceId: string): Promise<SourceSession>;
  client(sourceId: string): Promise<GitlabClient>;
  checkSource(sourceId: string): Promise<SourceConnection>;
  forgetSource(sourceId: string): void;
  isSyncing(): boolean;
  onChange(listener: MergeRequestChangeListener): () => void;
}

export interface SyncEngineOptions {
  config: ConfigStore;
  credentials: CredentialStore;
  cache: MergeRequestCache;
  fetch: FetchLike;
  log: PluginLogger;
  now: () => Date;
  timeoutMs?: number;
}

export function toSourceError(error: unknown): SourceError {
  if (isSourceRequestError(error))
    return { kind: error.kind, message: error.message };
  const message = error instanceof Error ? error.message : String(error);
  return {
    kind: "other",
    message: message.length > 0 ? message : "Unknown error",
  };
}

function isFatal(error: unknown): boolean {
  return (
    isSourceRequestError(error) &&
    (error.kind === "unreachable" ||
      error.kind === "unauthorized" ||
      error.kind === "credentials")
  );
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let failure: { error: unknown } | null = null;
  async function worker(): Promise<void> {
    while (failure === null && next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = await run(items[index]!);
      } catch (error) {
        failure ??= { error };
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  if (failure !== null) throw (failure as { error: unknown }).error;
  return results;
}

export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  const listeners = new Set<MergeRequestChangeListener>();
  let running: Promise<SyncResult> | null = null;
  const sourceGenerations = new Map<string, number>();

  function emit(changes: readonly MergeRequestChange[]): void {
    if (changes.length === 0) return;
    for (const listener of listeners) {
      try {
        listener(changes);
      } catch (error) {
        options.log.warn(
          `merge request change listener failed: ${toSourceError(error).message}`,
        );
      }
    }
  }

  async function findSource(sourceId: string): Promise<Source> {
    const config = await options.config.read();
    const source = config.sources.find((entry) => entry.id === sourceId);
    if (source === undefined) throw new Error(`Unknown source ${sourceId}`);
    return source;
  }

  async function openClient(source: Source): Promise<GitlabClient> {
    const token = await options.credentials.readToken(source);
    return createGitlabClient({
      host: source.host,
      token,
      fetch: options.fetch,
      ...(options.timeoutMs === undefined
        ? {}
        : { timeoutMs: options.timeoutMs }),
    });
  }

  async function openSession(source: Source): Promise<SourceSession> {
    const client = await openClient(source);
    const viewer = await fetchViewer(client);
    return { source, client, viewer };
  }

  async function recordConnected(sourceId: string, viewer: GitlabViewer) {
    await options.config.setSourceState(sourceId, (state) => ({
      ...state,
      connection: {
        state: "connected",
        user: { username: viewer.username, name: viewer.name },
        checkedAt: options.now().toISOString(),
      },
      viewer: { id: viewer.id, username: viewer.username },
    }));
  }

  async function recordError(sourceId: string, error: SourceError) {
    await options.config.setSourceState(sourceId, (state) => ({
      ...state,
      connection: {
        state: "error",
        error,
        checkedAt: options.now().toISOString(),
      },
    }));
  }

  async function connectedSession(source: Source): Promise<SourceSession> {
    try {
      const session = await openSession(source);
      await recordConnected(source.id, session.viewer);
      return session;
    } catch (error) {
      await recordError(source.id, toSourceError(error));
      throw error;
    }
  }

  async function buildRow(
    session: SourceSession,
    item: GitlabListMergeRequest,
    projectPath: string,
    relations: MergeRequestRelation[],
    previous: CachedRow | undefined,
  ): Promise<CachedRow> {
    const key = mergeRequestKey(session.source.id, projectPath, item.iid);
    const listState = normalizeState(item.state, isDraft(item));
    const prior = previous?.mergeRequest;
    const terminalUnchanged =
      prior !== undefined &&
      prior.updatedAt === item.updated_at &&
      (listState === "merged" || listState === "closed");
    let pipeline = prior?.pipeline ?? null;
    let hasConflicts = item.has_conflicts === true;
    let state = listState;
    let approvals = prior?.approvals ?? { given: 0, required: 0 };
    let unresolvedDiscussions = prior?.unresolvedDiscussions ?? 0;
    let fromOthers = priorUnresolvedFromOthers(prior);
    let discussionsCheckedFor = previous?.discussionsCheckedFor ?? null;
    if (!terminalUnchanged) {
      try {
        const single = await fetchSingleMergeRequest(
          session.client,
          projectPath,
          item.iid,
        );
        pipeline = single.enrichment.pipeline;
        hasConflicts = single.enrichment.hasConflicts;
        state = single.enrichment.state;
      } catch (error) {
        if (isFatal(error)) throw error;
        options.log.debug(
          `could not read ${key}: ${toSourceError(error).message}`,
        );
      }
      try {
        const detail = await fetchApprovals(
          session.client,
          projectPath,
          item.iid,
          session.viewer.username,
        );
        approvals = { given: detail.given, required: detail.required };
      } catch (error) {
        if (isFatal(error)) throw error;
      }
      if (discussionsCheckedFor !== item.updated_at) {
        try {
          const { discussions } = await fetchUnresolvedDiscussions(
            session.client,
            projectPath,
            item.iid,
            item.web_url,
          );
          unresolvedDiscussions = discussions.length;
          fromOthers = unresolvedFromOthers(
            discussions,
            session.viewer.username,
          );
          discussionsCheckedFor = item.updated_at;
        } catch (error) {
          if (isFatal(error)) throw error;
        }
      }
    }
    const sorted = sortRelations(relations);
    return {
      discussionsCheckedFor,
      mergeRequest: {
        key,
        sourceId: session.source.id,
        projectPath,
        iid: item.iid,
        webUrl: item.web_url,
        title: item.title,
        description: descriptionOf(item),
        author: authorOf(item),
        state,
        sourceBranch: item.source_branch,
        targetBranch: item.target_branch,
        createdAt: createdAtOf(item),
        updatedAt: item.updated_at,
        relations: sorted,
        pipeline,
        hasConflicts,
        approvals,
        unresolvedDiscussions,
        attention: attentionReasons({
          state,
          relations: sorted,
          pipeline,
          hasConflicts,
          unresolvedFromOthers: fromOthers,
        }),
      },
    };
  }

  async function syncSource(source: Source): Promise<{
    count: number;
    error: SourceSyncError | null;
  }> {
    const generation = sourceGenerations.get(source.id) ?? 0;
    try {
      const session = await connectedSession(source);
      const since = new Date(
        options.now().getTime() - AUTHORED_MERGED_WINDOW_DAYS * 86_400_000,
      ).toISOString();
      const queries: [MergeRequestRelation, RelationQuery][] = [
        ["authored", { relation: "authored", state: "opened" }],
        [
          "authored",
          { relation: "authored", state: "merged", updatedAfter: since },
        ],
        ["review", { relation: "review", reviewerId: session.viewer.id }],
        ["assigned", { relation: "assigned" }],
      ];
      const found = new Map<
        string,
        {
          item: GitlabListMergeRequest;
          projectPath: string;
          relations: Set<MergeRequestRelation>;
        }
      >();
      let complete = true;
      for (const [relation, query] of queries) {
        const page = await fetchRelation(session.client, query);
        complete &&= page.complete;
        for (const item of page.items) {
          const projectPath = projectPathOf(item);
          if (projectPath === null) continue;
          const key = mergeRequestKey(source.id, projectPath, item.iid);
          const entry = found.get(key);
          if (entry === undefined)
            found.set(key, {
              item,
              projectPath,
              relations: new Set([relation]),
            });
          else entry.relations.add(relation);
        }
      }
      const previous = options.cache.rowsForSource(source.id);
      const rows = await mapLimit(
        [...found.values()],
        ENRICH_CONCURRENCY,
        (entry) =>
          buildRow(
            session,
            entry.item,
            entry.projectPath,
            [...entry.relations],
            previous.get(
              mergeRequestKey(source.id, entry.projectPath, entry.item.iid),
            ),
          ),
      );
      if ((sourceGenerations.get(source.id) ?? 0) !== generation)
        return { count: 0, error: null };
      const changes = complete
        ? options.cache.replaceSource(source.id, rows)
        : options.cache.upsert(rows);
      await options.config.setSourceState(source.id, (state) => ({
        ...state,
        lastSyncedAt: options.now().toISOString(),
      }));
      emit(changes);
      return { count: rows.length, error: null };
    } catch (error) {
      const sourceError = toSourceError(error);
      await recordError(source.id, sourceError);
      options.log.warn(
        `sync failed for ${source.host}: ${sourceError.message}`,
      );
      return {
        count: 0,
        error: { sourceId: source.id, host: source.host, error: sourceError },
      };
    }
  }

  async function runSyncAll(): Promise<SyncResult> {
    const config = await options.config.read();
    let total = 0;
    const errors: SourceSyncError[] = [];
    for (const source of config.sources) {
      const result = await syncSource(source);
      total += result.count;
      if (result.error !== null) errors.push(result.error);
    }
    return { sources: config.sources.length, mergeRequests: total, errors };
  }

  async function refreshRow(
    session: SourceSession,
    row: CachedRow,
  ): Promise<CachedRow> {
    const current = row.mergeRequest;
    const single = await fetchSingleMergeRequest(
      session.client,
      current.projectPath,
      current.iid,
    );
    let approvals = current.approvals;
    try {
      const detail = await fetchApprovals(
        session.client,
        current.projectPath,
        current.iid,
        session.viewer.username,
      );
      approvals = { given: detail.given, required: detail.required };
    } catch (error) {
      if (isFatal(error)) throw error;
    }
    let unresolvedDiscussions = current.unresolvedDiscussions;
    let fromOthers = priorUnresolvedFromOthers(current);
    let discussionsCheckedFor = row.discussionsCheckedFor;
    if (discussionsCheckedFor !== single.item.updated_at) {
      const { discussions } = await fetchUnresolvedDiscussions(
        session.client,
        current.projectPath,
        current.iid,
        current.webUrl,
      );
      unresolvedDiscussions = discussions.length;
      fromOthers = unresolvedFromOthers(discussions, session.viewer.username);
      discussionsCheckedFor = single.item.updated_at;
    }
    const state = single.enrichment.state;
    return {
      discussionsCheckedFor,
      mergeRequest: {
        ...current,
        title: single.item.title,
        description: descriptionOf(single.item),
        state,
        updatedAt: single.item.updated_at,
        pipeline: single.enrichment.pipeline,
        hasConflicts: single.enrichment.hasConflicts,
        approvals,
        unresolvedDiscussions,
        attention: attentionReasons({
          state,
          relations: current.relations,
          pipeline: single.enrichment.pipeline,
          hasConflicts: single.enrichment.hasConflicts,
          unresolvedFromOthers: fromOthers,
        }),
      },
    };
  }

  return {
    syncAll() {
      if (running !== null) return running;
      running = runSyncAll().finally(() => {
        running = null;
      });
      return running;
    },
    async refreshActivePipelines() {
      const active = options.cache.withActivePipelines();
      const bySource = new Map<string, CachedMergeRequest[]>();
      for (const mergeRequest of active) {
        const list = bySource.get(mergeRequest.sourceId) ?? [];
        list.push(mergeRequest);
        bySource.set(mergeRequest.sourceId, list);
      }
      for (const [sourceId, mergeRequests] of bySource) {
        let session: SourceSession;
        try {
          session = await openSession(await findSource(sourceId));
        } catch (error) {
          options.log.debug(
            `pipeline refresh skipped for ${sourceId}: ${toSourceError(error).message}`,
          );
          continue;
        }
        const rows: CachedRow[] = [];
        for (const mergeRequest of mergeRequests) {
          const row = options.cache.get(mergeRequest.key);
          if (row === null) continue;
          try {
            rows.push(await refreshRow(session, row));
          } catch (error) {
            if (isFatal(error)) break;
          }
        }
        emit(options.cache.upsert(rows));
      }
    },
    async refreshMergeRequest(key) {
      const parsed = parseMergeRequestKey(key);
      if (parsed === null) return null;
      const row = options.cache.get(key);
      if (row === null) return null;
      const session = await openSession(await findSource(parsed.sourceId));
      const next = await refreshRow(session, row);
      emit(options.cache.upsert([next]));
      return next.mergeRequest;
    },
    async session(sourceId) {
      return openSession(await findSource(sourceId));
    },
    async client(sourceId) {
      return openClient(await findSource(sourceId));
    },
    async checkSource(sourceId) {
      const source = await findSource(sourceId);
      try {
        await connectedSession(source);
      } catch {}
      return (await options.config.sourceState(sourceId)).connection;
    },
    forgetSource(sourceId) {
      sourceGenerations.set(
        sourceId,
        (sourceGenerations.get(sourceId) ?? 0) + 1,
      );
      emit(options.cache.deleteSource(sourceId));
    },
    isSyncing() {
      return running !== null;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
