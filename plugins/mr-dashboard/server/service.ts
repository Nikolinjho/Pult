import {
  experimental_PluginRpcRefusal,
  type PluginLogger,
} from "@pult/plugin-sdk";
import {
  JOB_TRACE_TAIL_MAX_BYTES,
  type ActivityFilter,
  type Application,
  type ApprovalsDetail,
  type Dashboard,
  type DisplaySettings,
  type EnvironmentMergeRequest,
  type JobTrace,
  type JobVariable,
  type PipelineAction,
  type PipelineSummary,
  type MergeRequest,
  type MergeRequestActivity,
  type MergeRequestDetail,
  type MergeRequestJob,
  type MergeRequestRelationFilter,
  type MergeRequestSort,
  type NeedsMeSummary,
  type SettingsView,
  type Source,
  type SourceAuth,
  type SourceKind,
  type SourceStatus,
  type SyncResult,
  type WatchState,
} from "../contract.js";
import {
  applicationId,
  normalizeProjectPath,
  resolveApplications,
  type ProjectRemote,
} from "./applications.js";
import {
  filterActivity,
  runConfirmation,
  sortMergeRequests,
  summarizeNeedsMe,
} from "../merge-request-view.js";
import { buildActivity } from "./activity.js";
import type { MergeRequestCache } from "./cache.js";
import type { Config, ConfigStore } from "./config-store.js";
import type { CredentialStore } from "./credentials.js";
import {
  actOnPipeline,
  approveMergeRequest,
  cancelJob,
  createDiffDiscussion,
  createMergeRequestPipeline,
  playJob,
  authorOf,
  createdAtOf,
  descriptionOf,
  fetchApprovals,
  fetchDiscussions,
  fetchJob,
  fetchJobTraceTail,
  fetchPipelineJobs,
  fetchSingleMergeRequest,
  fetchUnresolvedDiscussions,
  replyToDiscussion,
  resolveDiscussion,
  retryJob,
} from "./gitlab-api.js";
import { isSourceRequestError, normalizeHost } from "./gitlab-client.js";
import { cleanJobLog, failedLineIndices } from "./job-log.js";
import {
  attentionReasons,
  matchesRelation,
  unresolvedFromOthers,
  parseMergeRequestKey,
  preferredForBranch,
  withApplication,
} from "./model.js";
import type { SyncScheduler } from "./scheduler.js";
import type { SourceSession, SyncEngine } from "./sync.js";
import type { WatchEngine } from "./watch-engine.js";
import type { WatchFactsStore, WatchStore } from "./watch-store.js";

const PROJECTS_TTL_MS = 60_000;
export const ACTIVITY_CACHE_TTL_MS = 30_000;
export const ACTIVITY_CACHE_MAX_ENTRIES = 50;
export const UNCACHED_TTL_MS = 60_000;
const UNCACHED_MAX_ENTRIES = 200;

export interface EnvironmentInfo {
  projectId: string;
  branchName: string | null;
}

export interface ServiceOptions {
  config: ConfigStore;
  credentials: CredentialStore;
  cache: MergeRequestCache;
  engine: SyncEngine;
  scheduler: SyncScheduler;
  watches: WatchStore;
  watchFacts: WatchFactsStore;
  watchEngine: Pick<
    WatchEngine,
    "baseline" | "effectiveStates" | "ensureThread" | "idle"
  >;
  log: PluginLogger;
  listProjects: () => Promise<ProjectRemote[]>;
  getEnvironment: (environmentId: string) => Promise<EnvironmentInfo | null>;
  newSourceId: () => string;
  onSettingsChanged: () => void;
  onMergeRequestChanged: (key: string) => void;
  onWatchChanged: (key: string) => void;
  now: () => number;
}

export function refuseFromError(error: unknown): never {
  if (error instanceof experimental_PluginRpcRefusal) throw error;
  if (isSourceRequestError(error)) {
    throw new experimental_PluginRpcRefusal({
      code:
        error.kind === "forbidden"
          ? "forbidden"
          : error.kind === "not_found"
            ? "not_found"
            : "conflict",
      message: error.message,
    });
  }
  throw error;
}

function invalid(message: string): never {
  throw new experimental_PluginRpcRefusal({ code: "invalid", message });
}

function notFound(message: string): never {
  throw new experimental_PluginRpcRefusal({ code: "not_found", message });
}

export function createService(options: ServiceOptions) {
  let projectsCache: { projects: ProjectRemote[]; fetchedAt: number } | null =
    null;

  async function projects(): Promise<ProjectRemote[]> {
    if (
      projectsCache !== null &&
      options.now() - projectsCache.fetchedAt < PROJECTS_TTL_MS
    )
      return projectsCache.projects;
    try {
      const listed = await options.listProjects();
      projectsCache = { projects: listed, fetchedAt: options.now() };
      return listed;
    } catch (error) {
      options.log.warn(
        `project discovery failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return projectsCache?.projects ?? [];
    }
  }

  async function resolveFor(config: Config): Promise<Application[]> {
    return resolveApplications(
      config,
      await projects(),
      options.cache.projects(config.sources.map((source) => source.id)),
    );
  }

  async function applications(): Promise<Application[]> {
    return resolveFor(await options.config.read());
  }

  async function sourceStatus(source: Source): Promise<SourceStatus> {
    const state = await options.config.sourceState(source.id);
    return {
      ...source,
      hasToken:
        source.auth.mode === "token"
          ? await options.credentials.hasStoredToken(source.id)
          : false,
      connection: state.connection,
      lastSyncedAt: state.lastSyncedAt,
    };
  }

  async function findSource(sourceId: string): Promise<Source> {
    const config = await options.config.read();
    return (
      config.sources.find((source) => source.id === sourceId) ??
      notFound(`No source with id ${sourceId}`)
    );
  }

  async function shownMergeRequests(): Promise<{
    mergeRequests: MergeRequest[];
    applications: Application[];
  }> {
    const config = await options.config.read();
    const apps = await resolveFor(config);
    const hidden = new Set(
      apps.filter((app) => !app.showInDashboard).map((app) => app.id),
    );
    const mergeRequests = options.cache
      .list(config.sources.map((source) => source.id))
      .map(withApplication)
      .filter((mergeRequest) => !hidden.has(mergeRequest.applicationId));
    return { mergeRequests, applications: apps };
  }

  function needsMe(
    mergeRequests: readonly MergeRequest[],
    display: DisplaySettings,
  ): NeedsMeSummary {
    return summarizeNeedsMe(
      mergeRequests,
      display.collapseOlderThanDays,
      options.now(),
    );
  }

  async function sessionFor(key: string): Promise<{
    session: SourceSession;
    projectPath: string;
    iid: number;
  }> {
    const parsed =
      parseMergeRequestKey(key) ??
      invalid(`Malformed merge request key ${key}`);
    try {
      const session = await options.engine.session(parsed.sourceId);
      return { session, projectPath: parsed.projectPath, iid: parsed.iid };
    } catch (error) {
      return refuseFromError(error);
    }
  }

  async function lookupMergeRequest(key: string): Promise<MergeRequest | null> {
    const row = options.cache.get(key);
    if (row === null) return null;
    return withApplication(row.mergeRequest);
  }

  const uncached = new Map<
    string,
    { at: number; value: Promise<MergeRequest | null> }
  >();

  async function fetchUncached(key: string): Promise<MergeRequest | null> {
    const parsed = parseMergeRequestKey(key);
    if (parsed === null) return null;
    try {
      const session = await options.engine.session(parsed.sourceId);
      const single = await fetchSingleMergeRequest(
        session.client,
        parsed.projectPath,
        parsed.iid,
      );
      const fresh = {
        title: single.item.title,
        description: descriptionOf(single.item),
        state: single.enrichment.state,
        updatedAt: single.item.updated_at,
        pipeline: single.enrichment.pipeline,
        hasConflicts: single.enrichment.hasConflicts,
        approvals: { given: 0, required: 0 },
        unresolvedDiscussions: 0,
      };
      return withApplication({
        key,
        sourceId: parsed.sourceId,
        projectPath: parsed.projectPath,
        iid: parsed.iid,
        webUrl: single.item.web_url,
        author: authorOf(single.item),
        sourceBranch: single.item.source_branch,
        targetBranch: single.item.target_branch,
        createdAt: createdAtOf(single.item),
        relations: [],
        ...fresh,
        attention: attentionReasons({
          ...fresh,
          relations: [],
          unresolvedFromOthers: 0,
        }),
      });
    } catch (error) {
      options.log.debug(
        `merge request ${key} could not be read: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  async function mergeRequestByKey(key: string): Promise<MergeRequest | null> {
    const cached = await lookupMergeRequest(key);
    if (cached !== null) return cached;
    const known = uncached.get(key);
    if (known !== undefined && options.now() - known.at < UNCACHED_TTL_MS)
      return known.value;
    const value = fetchUncached(key);
    uncached.set(key, { at: options.now(), value });
    while (uncached.size > UNCACHED_MAX_ENTRIES) {
      const oldest = uncached.keys().next().value;
      if (oldest === undefined) break;
      uncached.delete(oldest);
    }
    return value;
  }

  async function forBranch(
    projectId: string,
    branch: string,
  ): Promise<MergeRequest | null> {
    const apps = (await applications()).filter(
      (app) => app.projectId === projectId,
    );
    const found = options.cache.byBranch(
      apps.map((app) => ({
        sourceId: app.sourceId,
        projectPath: app.projectPath,
      })),
      branch,
    );
    const preferred = preferredForBranch(found);
    return preferred === null ? null : withApplication(preferred);
  }

  async function environmentMergeRequests(
    keys: readonly string[],
  ): Promise<Record<string, EnvironmentMergeRequest>> {
    const result: Record<string, EnvironmentMergeRequest> = {};
    for (const environmentId of keys) {
      const environment = await options.getEnvironment(environmentId);
      const mergeRequest =
        environment === null || environment.branchName === null
          ? null
          : await forBranch(environment.projectId, environment.branchName);
      result[environmentId] =
        mergeRequest === null
          ? { outcome: "absent" }
          : { outcome: "available", mergeRequest };
    }
    return result;
  }

  const activityCache = new Map<
    string,
    { at: number; stamp: string | null; value: MergeRequestActivity }
  >();

  function rememberActivity(
    key: string,
    stamp: string | null,
    value: MergeRequestActivity,
  ): void {
    activityCache.delete(key);
    activityCache.set(key, { at: options.now(), stamp, value });
    while (activityCache.size > ACTIVITY_CACHE_MAX_ENTRIES) {
      const oldest = activityCache.keys().next().value;
      if (oldest === undefined) break;
      activityCache.delete(oldest);
    }
  }

  function refreshQuietly(key: string): void {
    activityCache.delete(key);
    options.onMergeRequestChanged(key);
    options.engine.refreshMergeRequest(key).catch((error: unknown) => {
      options.log.debug(
        `refresh after action failed for ${key}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  async function headPipelineId(
    session: SourceSession,
    projectPath: string,
    iid: number,
  ): Promise<number> {
    const single = await fetchSingleMergeRequest(
      session.client,
      projectPath,
      iid,
    );
    return (
      single.enrichment.pipeline?.id ??
      notFound(`${projectPath}!${iid} has no pipeline.`)
    );
  }

  return {
    applications,
    findSource,
    shownMergeRequests,
    session: sessionFor,

    async settingsView(): Promise<SettingsView> {
      const config = await options.config.read();
      return {
        sources: await Promise.all(config.sources.map(sourceStatus)),
        applications: await resolveFor(config),
        display: config.display,
      };
    },

    async saveSource(input: {
      sourceId: string | null;
      kind: SourceKind;
      host: string;
      auth: SourceAuth;
      token: string | null;
    }): Promise<SourceStatus> {
      let host: string;
      try {
        host = normalizeHost(input.host);
      } catch {
        return invalid(
          `"${input.host}" is not a valid address. Use https://gitlab.example.com.`,
        );
      }
      const token = input.token?.trim() ?? null;
      if (token !== null && token.length === 0)
        return invalid("The token is empty.");
      if (input.auth.mode === "token" && token === null) {
        const existing =
          input.sourceId !== null &&
          (await options.credentials.hasStoredToken(input.sourceId));
        if (!existing) return invalid("Enter a token for this source.");
      }
      const config = await options.config.read();
      if (
        config.sources.some(
          (source) => source.host === host && source.id !== input.sourceId,
        )
      )
        return invalid(`${host} is already a source.`);
      if (
        input.sourceId !== null &&
        !config.sources.some((source) => source.id === input.sourceId)
      )
        return notFound(`No source with id ${input.sourceId}`);
      const id = input.sourceId ?? options.newSourceId();
      const source: Source = { id, kind: input.kind, host, auth: input.auth };
      if (input.auth.mode === "token" && token !== null)
        await options.credentials.setToken(id, token);
      if (input.auth.mode === "keychain")
        await options.credentials.deleteToken(id);
      await options.config.update((current) => ({
        ...current,
        sources: current.sources.some((entry) => entry.id === id)
          ? current.sources.map((entry) => (entry.id === id ? source : entry))
          : [...current.sources, source],
      }));
      await options.engine.checkSource(id);
      options.onSettingsChanged();
      options.scheduler.syncNow().catch(() => {});
      return sourceStatus(source);
    },

    async removeSource(sourceId: string): Promise<void> {
      await findSource(sourceId);
      await options.config.update((current) => ({
        ...current,
        sources: current.sources.filter((source) => source.id !== sourceId),
        extraPaths: current.extraPaths.filter(
          (extra) => extra.sourceId !== sourceId,
        ),
        applications: Object.fromEntries(
          Object.entries(current.applications).filter(
            ([id]) => !id.startsWith(`${sourceId}:`),
          ),
        ),
      }));
      await options.credentials.deleteToken(sourceId);
      await options.config.deleteSourceState(sourceId);
      options.engine.forgetSource(sourceId);
      options.onSettingsChanged();
    },

    async checkSource(sourceId: string): Promise<SourceStatus> {
      const source = await findSource(sourceId);
      await options.engine.checkSource(sourceId);
      options.onSettingsChanged();
      return sourceStatus(source);
    },

    async setApplication(input: {
      applicationId: string;
      showInDashboard: boolean;
      watchByDefault: boolean;
      startThreadOnWatch: boolean;
    }): Promise<Application> {
      const apps = await applications();
      const target =
        apps.find((app) => app.id === input.applicationId) ??
        notFound(`No application with id ${input.applicationId}`);
      if (input.startThreadOnWatch && target.projectId === null)
        invalid(
          `${target.projectPath} is not a Pult project, so there is no checkout to start a thread in. Add the project to Pult first.`,
        );
      if (input.startThreadOnWatch && !input.watchByDefault)
        invalid(
          "Threads start only for watched merge requests. Turn on watching by default for this application first.",
        );
      await options.config.update((current) => ({
        ...current,
        applications: {
          ...current.applications,
          [input.applicationId]: {
            showInDashboard: input.showInDashboard,
            watchByDefault: input.watchByDefault,
            startThreadOnWatch: input.startThreadOnWatch,
          },
        },
      }));
      options.onSettingsChanged();
      const updated = (await applications()).find(
        (app) => app.id === input.applicationId,
      );
      return (
        updated ?? notFound(`No application with id ${input.applicationId}`)
      );
    },

    async addApplicationPath(input: {
      sourceId: string;
      projectPath: string;
    }): Promise<Application> {
      await findSource(input.sourceId);
      const projectPath =
        normalizeProjectPath(input.projectPath) ??
        invalid(
          `"${input.projectPath}" is not a project path like group/project.`,
        );
      const id = applicationId(input.sourceId, projectPath);
      await options.config.update((current) => ({
        ...current,
        extraPaths: current.extraPaths.some(
          (extra) =>
            extra.sourceId === input.sourceId &&
            extra.projectPath === projectPath,
        )
          ? current.extraPaths
          : [...current.extraPaths, { sourceId: input.sourceId, projectPath }],
      }));
      options.onSettingsChanged();
      const added = (await applications()).find((app) => app.id === id);
      return added ?? notFound(`No application with id ${id}`);
    },

    async removeApplicationPath(id: string): Promise<void> {
      const app =
        (await applications()).find((entry) => entry.id === id) ??
        notFound(`No application with id ${id}`);
      if (app.origin !== "extra")
        invalid(
          app.origin === "project"
            ? `${app.name} comes from a Pult project. Turn off Show in dashboard to hide it.`
            : `${app.name} comes from synced merge requests. Turn off Show in dashboard to hide it.`,
        );
      await options.config.update((current) => ({
        ...current,
        extraPaths: current.extraPaths.filter(
          (extra) => applicationId(extra.sourceId, extra.projectPath) !== id,
        ),
      }));
      options.onSettingsChanged();
    },

    async setDisplay(
      display: Partial<DisplaySettings>,
    ): Promise<DisplaySettings> {
      const next = await options.config.update((current) => ({
        ...current,
        display: { ...current.display, ...display },
      }));
      options.onSettingsChanged();
      options.scheduler.wake();
      return next.display;
    },

    async dashboard(input: {
      relation: MergeRequestRelationFilter;
      applicationIds: readonly string[] | null;
      sort: MergeRequestSort;
      includeHiddenMerged?: boolean;
    }): Promise<Dashboard> {
      const config = await options.config.read();
      const hideMerged =
        config.display.hideMerged && input.includeHiddenMerged !== true;
      const shown = await shownMergeRequests();
      const states = await Promise.all(
        config.sources.map(async (source) => ({
          source,
          state: await options.config.sourceState(source.id),
        })),
      );
      const synced = states
        .map((entry) => entry.state.lastSyncedAt)
        .filter((value): value is string => value !== null)
        .sort();
      return {
        mergeRequests: sortMergeRequests(
          shown.mergeRequests.filter(
            (mergeRequest) =>
              (!hideMerged || mergeRequest.state !== "merged") &&
              matchesRelation(mergeRequest, input.relation) &&
              (input.applicationIds === null ||
                input.applicationIds.includes(mergeRequest.applicationId)),
          ),
          input.sort,
        ),
        applications: shown.applications.filter((app) => app.showInDashboard),
        needsMeCount: needsMe(shown.mergeRequests, config.display).count,
        lastSyncedAt: synced[0] ?? null,
        syncing: options.engine.isSyncing(),
        sourceErrors: states.flatMap(({ source, state }) =>
          state.connection.state === "error"
            ? [
                {
                  sourceId: source.id,
                  host: source.host,
                  error: state.connection.error,
                },
              ]
            : [],
        ),
        hasSources: config.sources.length > 0,
      };
    },

    async needsMeCount(): Promise<NeedsMeSummary> {
      const [config, shown] = await Promise.all([
        options.config.read(),
        shownMergeRequests(),
      ]);
      return needsMe(shown.mergeRequests, config.display);
    },

    lookupMergeRequest,

    async mergeRequestDetail(key: string): Promise<MergeRequestDetail> {
      const { session, projectPath, iid } = await sessionFor(key);
      try {
        const single = await fetchSingleMergeRequest(
          session.client,
          projectPath,
          iid,
        );
        const [approvals, discussions, jobs] = await Promise.all([
          fetchApprovals(
            session.client,
            projectPath,
            iid,
            session.viewer.username,
          ),
          fetchUnresolvedDiscussions(
            session.client,
            projectPath,
            iid,
            single.item.web_url,
          ),
          single.enrichment.pipeline === null
            ? Promise.resolve([] as MergeRequestJob[])
            : fetchPipelineJobs(
                session.client,
                projectPath,
                single.enrichment.pipeline.id,
              ),
        ]);
        const cached = await lookupMergeRequest(key);
        const fresh = {
          title: single.item.title,
          description: descriptionOf(single.item),
          state: single.enrichment.state,
          updatedAt: single.item.updated_at,
          pipeline: single.enrichment.pipeline,
          hasConflicts: single.enrichment.hasConflicts,
          approvals: { given: approvals.given, required: approvals.required },
          unresolvedDiscussions: discussions.discussions.length,
        };
        const fromOthers = unresolvedFromOthers(
          discussions.discussions,
          session.viewer.username,
        );
        const relations = cached?.relations ?? [];
        const mergeRequest: MergeRequest = withApplication({
          key,
          sourceId: session.source.id,
          projectPath,
          iid,
          webUrl: single.item.web_url,
          author: authorOf(single.item),
          sourceBranch: single.item.source_branch,
          targetBranch: single.item.target_branch,
          createdAt: createdAtOf(single.item),
          relations,
          ...fresh,
          attention: attentionReasons({
            ...fresh,
            relations,
            unresolvedFromOthers: fromOthers,
          }),
        });
        if (cached !== null)
          options.engine.refreshMergeRequest(key).catch(() => null);
        return {
          mergeRequest,
          jobs,
          approvals,
          discussions: discussions.discussions,
        };
      } catch (error) {
        return refuseFromError(error);
      }
    },

    async activity(
      key: string,
      filter: ActivityFilter,
    ): Promise<MergeRequestActivity> {
      const { session, projectPath, iid } = await sessionFor(key);
      const row = await lookupMergeRequest(key);
      const stamp = row?.updatedAt ?? null;
      const hit = activityCache.get(key);
      let all: MergeRequestActivity;
      if (
        hit !== undefined &&
        hit.stamp === stamp &&
        options.now() - hit.at < ACTIVITY_CACHE_TTL_MS
      )
        all = hit.value;
      else {
        try {
          const webUrl =
            row?.webUrl ??
            `${session.source.host}/${projectPath}/-/merge_requests/${iid}`;
          const { discussions, complete } = await fetchDiscussions(
            session.client,
            projectPath,
            iid,
          );
          all = { entries: buildActivity(discussions, webUrl), complete };
          rememberActivity(key, stamp, all);
        } catch (error) {
          return refuseFromError(error);
        }
      }
      return {
        entries: filterActivity(all.entries, filter),
        complete: all.complete,
      };
    },

    async jobTrace(key: string, jobId: number): Promise<JobTrace> {
      const { session, projectPath } = await sessionFor(key);
      try {
        const [job, trace] = await Promise.all([
          fetchJob(session.client, projectPath, jobId),
          fetchJobTraceTail(
            session.client,
            projectPath,
            jobId,
            JOB_TRACE_TAIL_MAX_BYTES,
          ),
        ]);
        const tail = cleanJobLog(trace.text);
        return {
          job,
          tail,
          truncated: trace.truncated,
          failedLines: failedLineIndices(tail.split("\n")),
        };
      } catch (error) {
        return refuseFromError(error);
      }
    },

    async retryJob(key: string, jobId: number): Promise<MergeRequestJob> {
      const { session, projectPath } = await sessionFor(key);
      try {
        const job = await retryJob(session.client, projectPath, jobId);
        refreshQuietly(key);
        return job;
      } catch (error) {
        return refuseFromError(error);
      }
    },

    async playJob(input: {
      key: string;
      jobId: number;
      variables: readonly JobVariable[];
      confirm: boolean;
    }): Promise<MergeRequestJob> {
      const { session, projectPath, iid } = await sessionFor(input.key);
      try {
        if (!input.confirm) {
          const job = await fetchJob(session.client, projectPath, input.jobId);
          const branch =
            (await lookupMergeRequest(input.key))?.sourceBranch ??
            (await fetchSingleMergeRequest(session.client, projectPath, iid))
              .item.source_branch;
          const confirmation = runConfirmation(
            job,
            branch,
            (await options.config.read()).display.confirmStages,
          );
          if (confirmation !== null)
            throw new experimental_PluginRpcRefusal({
              code: "conflict",
              message: `${job.name} runs in the ${job.stage} stage: it deploys ${confirmation.branch} to ${confirmation.environment}. Confirm the run to start it.`,
            });
        }
        const job = await playJob(
          session.client,
          projectPath,
          input.jobId,
          input.variables,
        );
        refreshQuietly(input.key);
        return job;
      } catch (error) {
        return refuseFromError(error);
      }
    },

    async cancelJob(key: string, jobId: number): Promise<MergeRequestJob> {
      const { session, projectPath } = await sessionFor(key);
      try {
        const job = await cancelJob(session.client, projectPath, jobId);
        refreshQuietly(key);
        return job;
      } catch (error) {
        return refuseFromError(error);
      }
    },

    async pipelineAction(
      key: string,
      action: PipelineAction,
    ): Promise<PipelineSummary> {
      const { session, projectPath, iid } = await sessionFor(key);
      try {
        const pipeline =
          action === "run"
            ? await createMergeRequestPipeline(session.client, projectPath, iid)
            : await actOnPipeline(
                session.client,
                projectPath,
                await headPipelineId(session, projectPath, iid),
                action,
              );
        refreshQuietly(key);
        return pipeline;
      } catch (error) {
        return refuseFromError(error);
      }
    },

    async commentOnLine(input: {
      key: string;
      headSha?: string;
      path: string;
      oldPath: string;
      side: "old" | "new";
      line: number;
      body: string;
    }): Promise<{ discussionId: string; noteWebUrl: string }> {
      const { session, projectPath, iid } = await sessionFor(input.key);
      try {
        const single = await fetchSingleMergeRequest(
          session.client,
          projectPath,
          iid,
        );
        if (single.refs === null)
          invalid("GitLab did not return the merge request's diff commits.");
        if (
          input.headSha !== undefined &&
          input.headSha !== single.refs.headSha
        )
          invalid(
            "The merge request changed. Reload the diff before commenting.",
          );
        const created = await createDiffDiscussion(
          session.client,
          projectPath,
          iid,
          input.body,
          {
            refs: single.refs,
            oldPath: input.oldPath,
            newPath: input.path,
            side: input.side,
            line: input.line,
          },
        );
        refreshQuietly(input.key);
        return {
          discussionId: created.discussionId,
          noteWebUrl: `${single.item.web_url}#note_${created.noteId}`,
        };
      } catch (error) {
        return refuseFromError(error);
      }
    },

    async approve(key: string): Promise<ApprovalsDetail> {
      const { session, projectPath, iid } = await sessionFor(key);
      try {
        await approveMergeRequest(session.client, projectPath, iid);
        const approvals = await fetchApprovals(
          session.client,
          projectPath,
          iid,
          session.viewer.username,
        );
        refreshQuietly(key);
        return approvals;
      } catch (error) {
        return refuseFromError(error);
      }
    },

    async reply(
      key: string,
      discussionId: string,
      body: string,
    ): Promise<{ noteId: number; noteWebUrl: string }> {
      const { session, projectPath, iid } = await sessionFor(key);
      try {
        const noteId = await replyToDiscussion(
          session.client,
          projectPath,
          iid,
          discussionId,
          body,
        );
        const webUrl =
          (await lookupMergeRequest(key))?.webUrl ??
          `${session.source.host}/${projectPath}/-/merge_requests/${iid}`;
        refreshQuietly(key);
        return { noteId, noteWebUrl: `${webUrl}#note_${noteId}` };
      } catch (error) {
        return refuseFromError(error);
      }
    },

    async resolve(
      key: string,
      discussionId: string,
      resolved: boolean,
    ): Promise<void> {
      const { session, projectPath, iid } = await sessionFor(key);
      try {
        await resolveDiscussion(
          session.client,
          projectPath,
          iid,
          discussionId,
          resolved,
        );
        refreshQuietly(key);
      } catch (error) {
        refuseFromError(error);
      }
    },

    watchStates(keys: readonly string[]): Promise<Record<string, WatchState>> {
      return options.watchEngine.effectiveStates(keys);
    },

    async setWatch(input: {
      key: string;
      watching: boolean;
      threadId: string | null;
    }): Promise<WatchState> {
      if (parseMergeRequestKey(input.key) === null)
        invalid(`Malformed merge request key ${input.key}`);
      const [before] = Object.values(
        await options.watchEngine.effectiveStates([input.key]),
      );
      await options.watches.set(input.key, {
        watching: input.watching,
        threadId: input.threadId,
      });
      if (!input.watching) await options.watchFacts.delete(input.key);
      else {
        if (before?.watching !== true) {
          await options.watchFacts.delete(input.key);
          await options.watchEngine
            .baseline(input.key)
            .catch((error: unknown) => {
              options.log.debug(
                `watch baseline for ${input.key} failed: ${error instanceof Error ? error.message : String(error)}`,
              );
            });
        }
        await options.watchEngine
          .ensureThread(input.key)
          .catch((error: unknown) => {
            options.log.warn(
              `could not start a thread for ${input.key}: ${error instanceof Error ? error.message : String(error)}`,
            );
          });
      }
      options.onWatchChanged(input.key);
      const [after] = Object.values(
        await options.watchEngine.effectiveStates([input.key]),
      );
      return after ?? notFound(`No watch state for merge request ${input.key}`);
    },

    mergeRequestForBranch: forBranch,

    environmentMergeRequests,

    mergeRequestByKey,

    async sync(): Promise<SyncResult> {
      const result = await options.scheduler.syncNow();
      await options.watchEngine.idle();
      return result;
    },

    isSyncing(): boolean {
      return options.engine.isSyncing();
    },
  };
}

export type MrDashboardService = ReturnType<typeof createService>;
