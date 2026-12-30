import type { PluginLogger } from "@pult/plugin-sdk";
import type {
  Application,
  MergeRequestJob,
  PipelineSummary,
  WatchState,
} from "../contract.js";
import type { CachedMergeRequest, MergeRequestCache } from "./cache.js";
import {
  fetchDiscussionNotes,
  fetchJobTraceTail,
  fetchPipelineJobs,
  fetchSingleMergeRequest,
  type DiscussionNote,
} from "./gitlab-api.js";
import { isOlderThan, reportedFailedJobs } from "../merge-request-view.js";
import { isReadyToMerge, parseMergeRequestKey } from "./model.js";
import { cleanJobLog } from "./job-log.js";
import type { SourceSession, SyncEngine } from "./sync.js";
import {
  boundedExcerpt,
  renderWatchMessage,
  type WatchEvent,
} from "./watch-message.js";
import type { WatchStartReason } from "./agent-prompts.js";
import type {
  StartedThreadStore,
  WatchFacts,
  WatchFactsStore,
  WatchStore,
} from "./watch-store.js";

const EXCERPT_FETCH_BYTES = 16 * 1024;

export type DeliveryOutcome = "delivered" | "thread_missing";

export type LinkedThreadState = "missing" | "archived" | "busy" | "idle";

export interface WatchEngineOptions {
  watches: WatchStore;
  facts: WatchFactsStore;
  cache: MergeRequestCache;
  session: (sourceId: string) => Promise<SourceSession>;
  applications: () => Promise<Application[]>;
  hiddenStages: () => Promise<string[]>;
  findThread: (projectId: string, branch: string) => Promise<string | null>;
  deliver: (threadId: string, text: string) => Promise<DeliveryOutcome>;
  startedThreads: StartedThreadStore;
  startThread: (input: {
    projectId: string;
    mergeRequest: CachedMergeRequest;
    reasons: readonly WatchStartReason[];
    attempt: number;
    update: string;
  }) => Promise<string>;
  threadState: (threadId: string) => Promise<LinkedThreadState>;
  archiveThread: (threadId: string) => Promise<void>;
  collapseOlderThanDays: () => Promise<number>;
  onWatchChanged: (key: string) => void;
  now: () => number;
  log: PluginLogger;
}

type WatchSubject = Pick<
  CachedMergeRequest,
  "sourceBranch" | "relations" | "state" | "updatedAt"
>;

interface Snapshot {
  key: string;
  sourceId: string;
  projectPath: string;
  iid: number;
  webUrl: string;
  state: CachedMergeRequest["state"];
  updatedAt: string;
  pipeline: PipelineSummary | null;
  hasConflicts: boolean;
  sourceBranch: string;
  readyToMerge: boolean | null;
}

export interface WatchEngine {
  handleChanges(
    changes: readonly {
      key: string;
      previous: CachedMergeRequest | null;
      next: CachedMergeRequest | null;
    }[],
  ): void;
  evaluate(
    key: string,
    previous: CachedMergeRequest | null,
    next: CachedMergeRequest | null,
  ): Promise<WatchEvent[]>;
  baseline(key: string): Promise<void>;
  ensureThread(key: string): Promise<void>;
  threadIdle(threadId: string): Promise<void>;
  effectiveStates(keys: readonly string[]): Promise<Record<string, WatchState>>;
  idle(): Promise<void>;
}

function startReasons(events: readonly WatchEvent[]): WatchStartReason[] {
  const reasons: WatchStartReason[] = [];
  if (events.some((event) => event.kind === "pipeline_failed"))
    reasons.push("pipeline");
  if (events.some((event) => event.kind === "conflicts"))
    reasons.push("conflicts");
  return reasons;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function maxNoteId(notes: readonly DiscussionNote[], fallback: number): number {
  return notes.reduce((max, note) => Math.max(max, note.id), fallback);
}

export function createWatchEngine(options: WatchEngineOptions): WatchEngine {
  const chains = new Map<string, Promise<unknown>>();

  function serialized<T>(key: string, run: () => Promise<T>): Promise<T> {
    const previous = chains.get(key) ?? Promise.resolve();
    const next = previous.then(run, run);
    const settled = next.catch(() => undefined);
    chains.set(key, settled);
    void settled.then(() => {
      if (chains.get(key) === settled) chains.delete(key);
    });
    return next;
  }

  async function applicationFor(
    sourceId: string,
    projectPath: string,
  ): Promise<Application | null> {
    const id = `${sourceId}:${projectPath}`;
    return (await options.applications()).find((app) => app.id === id) ?? null;
  }

  async function threadFor(
    app: Application,
    branch: string,
  ): Promise<string | null> {
    if (app.projectId === null) return null;
    try {
      return await options.findThread(app.projectId, branch);
    } catch (error) {
      options.log.debug(
        `could not list threads of ${app.projectId}: ${message(error)}`,
      );
      return null;
    }
  }

  function canStartThread(app: Application, subject: WatchSubject): boolean {
    return (
      app.projectId !== null &&
      subject.relations.includes("authored") &&
      subject.state !== "merged" &&
      subject.state !== "closed"
    );
  }

  async function startsThreads(
    app: Application,
    subject: WatchSubject,
  ): Promise<boolean> {
    return (
      app.startThreadOnWatch &&
      canStartThread(app, subject) &&
      !isOlderThan(
        subject,
        await options.collapseOlderThanDays(),
        options.now(),
      )
    );
  }

  async function resolveState(
    key: string,
    subject: WatchSubject | null,
  ): Promise<WatchState> {
    const stored = await options.watches.get(key);
    const parsed = parseMergeRequestKey(key);
    if (parsed === null || subject === null) return stored;
    const explicit = stored.updatedAt !== null;
    if (explicit && (!stored.watching || stored.threadId !== null))
      return stored;
    const app = await applicationFor(parsed.sourceId, parsed.projectPath);
    if (explicit)
      return {
        ...stored,
        threadId:
          app === null ? null : await threadFor(app, subject.sourceBranch),
      };
    if (app === null || !app.watchByDefault) return stored;
    const threadId = await threadFor(app, subject.sourceBranch);
    if (threadId !== null) return { watching: true, threadId, updatedAt: null };
    return (await startsThreads(app, subject))
      ? { watching: true, threadId: null, updatedAt: null }
      : stored;
  }

  async function threadRequestedByWatch(key: string): Promise<boolean> {
    const stored = await options.watches.get(key);
    if (!stored.watching || stored.updatedAt === null) return false;
    if (stored.threadId === null) return true;
    const started = await options.startedThreads.get(key);
    return (
      started !== null &&
      started.requestedByWatch &&
      started.threadId === stored.threadId
    );
  }

  async function projectToStartIn(
    mergeRequest: CachedMergeRequest,
    reasons: readonly WatchStartReason[],
  ): Promise<string | null> {
    if (reasons.length === 0) return null;
    const app = await applicationFor(
      mergeRequest.sourceId,
      mergeRequest.projectPath,
    );
    if (app === null) return null;
    const starts = (await threadRequestedByWatch(mergeRequest.key))
      ? canStartThread(app, mergeRequest)
      : await startsThreads(app, mergeRequest);
    return starts ? app.projectId : null;
  }

  function snapshotOf(mergeRequest: CachedMergeRequest): Snapshot {
    return {
      key: mergeRequest.key,
      sourceId: mergeRequest.sourceId,
      projectPath: mergeRequest.projectPath,
      iid: mergeRequest.iid,
      webUrl: mergeRequest.webUrl,
      state: mergeRequest.state,
      updatedAt: mergeRequest.updatedAt,
      pipeline: mergeRequest.pipeline,
      hasConflicts: mergeRequest.hasConflicts,
      sourceBranch: mergeRequest.sourceBranch,
      readyToMerge: isReadyToMerge(mergeRequest),
    };
  }

  async function freshSnapshot(
    session: SourceSession,
    key: string,
    projectPath: string,
    iid: number,
  ): Promise<Snapshot> {
    const single = await fetchSingleMergeRequest(
      session.client,
      projectPath,
      iid,
    );
    return {
      key,
      sourceId: session.source.id,
      projectPath,
      iid,
      webUrl: single.item.web_url,
      state: single.enrichment.state,
      updatedAt: single.item.updated_at,
      pipeline: single.enrichment.pipeline,
      hasConflicts: single.enrichment.hasConflicts,
      sourceBranch: single.item.source_branch,
      readyToMerge: single.enrichment.state === "open" ? null : false,
    };
  }

  function factsFrom(
    snapshot: Snapshot,
    lastNoteId: number,
    notesCheckedFor: string | null,
  ): WatchFacts {
    return {
      lastFailedPipelineId:
        snapshot.pipeline?.status === "failed" ? snapshot.pipeline.id : null,
      lastNoteId,
      notesCheckedFor,
      hasConflicts: snapshot.hasConflicts,
      merged: snapshot.state === "merged",
      readyToMerge: snapshot.readyToMerge,
    };
  }

  async function failedPipelineEvent(
    session: SourceSession,
    snapshot: Snapshot,
    pipeline: PipelineSummary,
  ): Promise<WatchEvent> {
    let failedJobs: MergeRequestJob[] = [];
    let onlyHiddenStages = false;
    let excerpt: { job: MergeRequestJob; text: string } | null = null;
    try {
      const report = reportedFailedJobs(
        await fetchPipelineJobs(
          session.client,
          snapshot.projectPath,
          pipeline.id,
        ),
        await options.hiddenStages(),
      );
      failedJobs = report.jobs;
      onlyHiddenStages = report.onlyHiddenStages;
      const first = failedJobs[0];
      if (first !== undefined) {
        const trace = await fetchJobTraceTail(
          session.client,
          snapshot.projectPath,
          first.id,
          EXCERPT_FETCH_BYTES,
        );
        excerpt = {
          job: first,
          text: boundedExcerpt(cleanJobLog(trace.text)),
        };
      }
    } catch (error) {
      options.log.debug(
        `could not read failed jobs of ${snapshot.key}: ${message(error)}`,
      );
    }
    return {
      kind: "pipeline_failed",
      pipeline,
      failedJobs,
      onlyHiddenStages,
      excerpt,
    };
  }

  async function runEvaluation(
    key: string,
    previous: CachedMergeRequest | null,
    next: CachedMergeRequest | null,
  ): Promise<WatchEvent[]> {
    const parsed = parseMergeRequestKey(key);
    if (parsed === null) return [];
    const state = await resolveState(key, next ?? previous);
    if (!state.watching) return [];
    const session = await options.session(parsed.sourceId);
    const snapshot =
      next !== null
        ? snapshotOf(next)
        : await freshSnapshot(session, key, parsed.projectPath, parsed.iid);
    const facts = await options.facts.get(key);
    const notesChanged = facts?.notesCheckedFor !== snapshot.updatedAt;
    const notes = notesChanged
      ? (
          await fetchDiscussionNotes(
            session.client,
            parsed.projectPath,
            parsed.iid,
            snapshot.webUrl,
          )
        ).notes
      : [];

    if (facts === null) {
      const cutoff = previous?.updatedAt ?? null;
      const baseline = previous === null ? snapshot : snapshotOf(previous);
      const seen =
        cutoff === null
          ? notes
          : notes.filter(
              (note) => Date.parse(note.createdAt) <= Date.parse(cutoff),
            );
      const lastNoteId = maxNoteId(seen, 0);
      const baselineFacts = factsFrom(baseline, lastNoteId, cutoff);
      if (previous === null) {
        await options.facts.set(key, {
          ...baselineFacts,
          notesCheckedFor: snapshot.updatedAt,
        });
        return [];
      }
      await options.facts.set(key, baselineFacts);
      return deliverEvents(
        session,
        state,
        snapshot,
        previous,
        next,
        baselineFacts,
        notes,
      );
    }
    return deliverEvents(
      session,
      state,
      snapshot,
      previous,
      next,
      facts,
      notes,
    );
  }

  async function deliverEvents(
    session: SourceSession,
    state: WatchState,
    snapshot: Snapshot,
    previous: CachedMergeRequest | null,
    next: CachedMergeRequest | null,
    facts: WatchFacts,
    notes: readonly DiscussionNote[],
  ): Promise<WatchEvent[]> {
    const events: WatchEvent[] = [];
    const pipeline = snapshot.pipeline;
    if (
      pipeline !== null &&
      pipeline.status === "failed" &&
      pipeline.id > (facts.lastFailedPipelineId ?? 0)
    )
      events.push(await failedPipelineEvent(session, snapshot, pipeline));
    const fresh = notes.filter(
      (note) =>
        note.id > facts.lastNoteId &&
        note.author.username !== session.viewer.username,
    );
    if (fresh.length > 0) events.push({ kind: "notes", notes: fresh });
    if (
      snapshot.hasConflicts &&
      !facts.hasConflicts &&
      snapshot.state !== "merged"
    )
      events.push({ kind: "conflicts" });
    if (snapshot.readyToMerge === true && facts.readyToMerge === false)
      events.push({ kind: "ready_to_merge" });
    if (snapshot.state === "merged" && !facts.merged)
      events.push({ kind: "merged" });

    const updated: WatchFacts = {
      lastFailedPipelineId:
        pipeline?.status === "failed"
          ? Math.max(pipeline.id, facts.lastFailedPipelineId ?? 0)
          : facts.lastFailedPipelineId,
      lastNoteId: maxNoteId(notes, facts.lastNoteId),
      notesCheckedFor: snapshot.updatedAt,
      hasConflicts: snapshot.hasConflicts,
      merged: facts.merged || snapshot.state === "merged",
      readyToMerge: snapshot.readyToMerge ?? facts.readyToMerge,
    };

    if (pipeline?.status === "success") {
      const started = await options.startedThreads.get(snapshot.key);
      if (started !== null && started.attempts > 0)
        await options.startedThreads.set(snapshot.key, {
          ...started,
          attempts: 0,
        });
    }

    const retired =
      state.threadId !== null &&
      (snapshot.state === "merged" || snapshot.state === "closed") &&
      (await retireStartedThread(snapshot.key, state.threadId));

    if (events.length > 0 && !retired) {
      const known = next ?? previous;
      const current: CachedMergeRequest | null =
        known === null
          ? null
          : {
              ...known,
              state: snapshot.state,
              updatedAt: snapshot.updatedAt,
              pipeline: snapshot.pipeline,
              hasConflicts: snapshot.hasConflicts,
            };
      const text = renderWatchMessage(
        current ?? snapshotAsMergeRequest(snapshot),
        events,
      );
      const reasons = startReasons(events);
      const projectId =
        current === null ? null : await projectToStartIn(current, reasons);
      let linkedThreadId = state.threadId;
      if (
        linkedThreadId !== null &&
        current !== null &&
        projectId !== null &&
        (await threadIsGone(linkedThreadId))
      ) {
        linkedThreadId = await liveThreadOnBranch(current, linkedThreadId);
        if (linkedThreadId !== null) {
          await options.watches.set(snapshot.key, {
            watching: true,
            threadId: linkedThreadId,
          });
          options.onWatchChanged(snapshot.key);
        }
      }
      if (linkedThreadId !== null) {
        const outcome = await options.deliver(linkedThreadId, text);
        if (outcome === "thread_missing")
          options.log.warn(
            `thread ${linkedThreadId} for ${snapshot.key} no longer exists`,
          );
      } else if (current === null || projectId === null) {
        options.log.info(
          `${snapshot.key} changed but no thread is linked; skipping the update`,
        );
      } else {
        const earlier = await options.startedThreads.get(snapshot.key);
        await startThreadFor({
          projectId,
          mergeRequest: current,
          reasons,
          attempt: (earlier?.attempts ?? 0) + 1,
          update: text,
        });
      }
    }
    await options.facts.set(snapshot.key, updated);
    return events;
  }

  async function startThreadFor(
    input: Parameters<WatchEngineOptions["startThread"]>[0],
  ): Promise<void> {
    const { key } = input.mergeRequest;
    const requestedByWatch = await threadRequestedByWatch(key);
    const threadId = await options.startThread(input);
    await options.startedThreads.set(key, {
      threadId,
      archiveWhenIdle: false,
      attempts: input.attempt,
      requestedByWatch,
    });
    await options.watches.set(key, { watching: true, threadId });
    options.onWatchChanged(key);
    options.log.info(`started thread ${threadId} for ${key}`);
  }

  async function startForCurrentProblems(
    mergeRequest: CachedMergeRequest,
    projectId: string,
  ): Promise<void> {
    const events: WatchEvent[] = [];
    if (mergeRequest.pipeline?.status === "failed")
      events.push(
        await failedPipelineEvent(
          await options.session(mergeRequest.sourceId),
          snapshotOf(mergeRequest),
          mergeRequest.pipeline,
        ),
      );
    if (mergeRequest.hasConflicts) events.push({ kind: "conflicts" });
    if (events.length === 0) return;
    await startThreadFor({
      projectId,
      mergeRequest,
      reasons: startReasons(events),
      attempt: 1,
      update: renderWatchMessage(mergeRequest, events),
    });
  }

  async function runEnsureThread(key: string): Promise<void> {
    const mergeRequest = options.cache.get(key)?.mergeRequest ?? null;
    if (mergeRequest === null) return;
    const app = await applicationFor(
      mergeRequest.sourceId,
      mergeRequest.projectPath,
    );
    if (
      app === null ||
      app.projectId === null ||
      !canStartThread(app, mergeRequest)
    )
      return;
    const state = await resolveState(key, mergeRequest);
    if (!state.watching) return;
    if (state.threadId !== null) {
      if (!(await threadIsGone(state.threadId))) return;
      await options.watches.set(key, { watching: true, threadId: null });
      if ((await liveThreadOnBranch(mergeRequest, state.threadId)) !== null)
        return;
    }
    const started = await options.startedThreads.get(key);
    if (started !== null && !(await threadIsGone(started.threadId))) {
      await options.watches.set(key, {
        watching: true,
        threadId: started.threadId,
      });
      return;
    }
    try {
      await startForCurrentProblems(mergeRequest, app.projectId);
    } catch (error) {
      const facts = await options.facts.get(key);
      if (facts !== null)
        await options.facts.set(key, {
          ...facts,
          lastFailedPipelineId: null,
          hasConflicts: false,
        });
      throw error;
    }
  }

  async function threadIsGone(threadId: string): Promise<boolean> {
    const threadState = await options.threadState(threadId);
    return threadState === "missing" || threadState === "archived";
  }

  async function liveThreadOnBranch(
    mergeRequest: CachedMergeRequest,
    goneThreadId: string,
  ): Promise<string | null> {
    const app = await applicationFor(
      mergeRequest.sourceId,
      mergeRequest.projectPath,
    );
    if (app === null) return null;
    const threadId = await threadFor(app, mergeRequest.sourceBranch);
    if (
      threadId === null ||
      threadId === goneThreadId ||
      (await threadIsGone(threadId))
    )
      return null;
    return threadId;
  }

  async function retireStartedThread(
    key: string,
    threadId: string,
  ): Promise<boolean> {
    const started = await options.startedThreads.get(key);
    if (started === null || started.threadId !== threadId) return false;
    const threadState = await options.threadState(threadId);
    if (threadState === "busy") {
      await options.startedThreads.set(key, {
        ...started,
        archiveWhenIdle: true,
      });
      return true;
    }
    if (threadState === "idle") {
      await options.archiveThread(threadId);
      options.log.info(`archived thread ${threadId} of finished ${key}`);
    }
    await options.startedThreads.delete(key);
    return true;
  }

  function snapshotAsMergeRequest(snapshot: Snapshot): CachedMergeRequest {
    return {
      key: snapshot.key,
      sourceId: snapshot.sourceId,
      projectPath: snapshot.projectPath,
      iid: snapshot.iid,
      webUrl: snapshot.webUrl,
      title: `${snapshot.projectPath}!${snapshot.iid}`,
      description: "",
      author: { username: "", name: "" },
      state: snapshot.state,
      sourceBranch: snapshot.sourceBranch,
      targetBranch: "",
      createdAt: snapshot.updatedAt,
      updatedAt: snapshot.updatedAt,
      relations: [],
      pipeline: snapshot.pipeline,
      hasConflicts: snapshot.hasConflicts,
      approvals: { given: 0, required: 0 },
      unresolvedDiscussions: 0,
      attention: [],
    };
  }

  function evaluate(
    key: string,
    previous: CachedMergeRequest | null,
    next: CachedMergeRequest | null,
  ): Promise<WatchEvent[]> {
    return serialized(key, () => runEvaluation(key, previous, next));
  }

  return {
    handleChanges(changes) {
      for (const change of changes) {
        if (change.previous === null && change.next === null) continue;
        evaluate(change.key, change.previous, change.next).catch(
          (error: unknown) => {
            options.log.warn(
              `watch update for ${change.key} failed: ${message(error)}`,
            );
          },
        );
      }
    },
    evaluate,
    baseline(key) {
      return serialized(key, async () => {
        const parsed = parseMergeRequestKey(key);
        if (parsed === null) return;
        const session = await options.session(parsed.sourceId);
        const cached = options.cache.get(key)?.mergeRequest ?? null;
        const snapshot =
          cached === null
            ? await freshSnapshot(session, key, parsed.projectPath, parsed.iid)
            : snapshotOf(cached);
        const { notes } = await fetchDiscussionNotes(
          session.client,
          parsed.projectPath,
          parsed.iid,
          snapshot.webUrl,
        );
        await options.facts.set(
          key,
          factsFrom(snapshot, maxNoteId(notes, 0), snapshot.updatedAt),
        );
      });
    },
    ensureThread(key) {
      return serialized(key, () => runEnsureThread(key));
    },
    async threadIdle(threadId) {
      for (const { key, started } of await options.startedThreads.list()) {
        if (started.threadId !== threadId || !started.archiveWhenIdle) continue;
        await serialized(key, async () => {
          await options.archiveThread(threadId);
          await options.startedThreads.delete(key);
          options.log.info(`archived thread ${threadId} of finished ${key}`);
        });
      }
    },
    async effectiveStates(keys) {
      const result: Record<string, WatchState> = {};
      for (const key of keys) {
        result[key] = await resolveState(
          key,
          options.cache.get(key)?.mergeRequest ?? null,
        );
      }
      return result;
    },
    async idle() {
      while (chains.size > 0) await Promise.all([...chains.values()]);
    },
  };
}
