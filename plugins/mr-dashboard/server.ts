import { randomUUID } from "node:crypto";
import { experimental_PultHttpError, type PultPluginApi } from "@pult/plugin-sdk";
import { experimental_execHostFileCallback as execFile } from "@pult/plugin-sdk/process";
import { mrDashboardRpcContract } from "./contract.js";
import {
  MERGE_REQUESTS_CHANGED_CHANNEL,
  MERGE_REQUESTS_TAG,
  SETTINGS_CHANGED_CHANNEL,
  SETTINGS_TAG,
  environmentMergeRequestTag,
  guideTag,
  threadMergeRequestsTag,
  mergeRequestTag,
  viewedTag,
  watchTag,
} from "./read-contract.js";
import { REVIEW_MIGRATIONS, createChanges } from "./server/changes.js";
import { createHelperAgent } from "./server/helper-agent.js";
import { createReviewGuides } from "./server/review-guide.js";
import { CACHE_MIGRATIONS, createMergeRequestCache } from "./server/cache.js";
import { createMrCli } from "./server/cli.js";
import { createConfigStore } from "./server/config-store.js";
import { changesAffectBranch } from "./server/environment-events.js";
import {
  createCredentialStore,
  type CommandRunner,
} from "./server/credentials.js";
import type { FetchLike } from "./server/gitlab-client.js";
import { createSyncScheduler } from "./server/scheduler.js";
import { createAgentLinks } from "./server/agent-links.js";
import { watchStartPrompt, watchStartTitle } from "./server/agent-prompts.js";
import {
  GIT_PLUGIN_ID,
  gitDiffInput,
  gitDiffOutputSchema,
  toDiffRead,
} from "./server/git-diff.js";
import { createService, refuseFromError } from "./server/service.js";
import { createUploadProxy } from "./server/upload-proxy.js";
import { UPLOAD_PROXY_ROUTE } from "./gitlab-markdown.js";
import { createSyncEngine } from "./server/sync.js";
import { createMergeRequestMentionProvider } from "./server/mentions.js";
import { createThreadFinder } from "./server/thread-finder.js";
import { createWatchEngine } from "./server/watch-engine.js";
import {
  THREAD_MIGRATIONS,
  createThreadMergeRequestCollector,
  createThreadMergeRequestStore,
} from "./server/thread-merge-requests.js";
import {
  createThreadMergeRequestViews,
  registerMergeRequestDiffProvider,
} from "./server/thread-merge-request-views.js";
import {
  gitRepositoryHeadsOutputSchema,
} from "./server/thread-sources.js";
import {
  createStartedThreadStore,
  createWatchFactsStore,
  createWatchStore,
} from "./server/watch-store.js";

const KEYCHAIN_BINARY = "/usr/bin/security";
const LINK_LIST_LIMIT = 200;
const THREAD_PAGE_SIZE = 100;
const THREAD_PAGES_MAX = 3;
const WORKTREE_PROVIDER_ID = "git-worktree";
const BUSY_THREAD_STATUSES: ReadonlySet<string> = new Set([
  "pending",
  "starting",
  "active",
  "stopping",
]);
const PERSONAL_PROJECT_ID = "proj_personal";
const THREAD_EVENT_PAGE_SIZE = 100;

export interface MrDashboardDependencies {
  fetch: FetchLike;
  runCommand: CommandRunner;
  platform: NodeJS.Platform;
  now: () => Date;
  requestTimeoutMs?: number;
}

export const defaultRunCommand: CommandRunner = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(
      file === "security" ? KEYCHAIN_BINARY : file,
      [...args],
      { timeout: options.timeoutMs, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error) reject(new Error(`${file} exited with an error`));
        else resolve({ stdout });
      },
    );
  });

export function createMrDashboardPlugin(dependencies: MrDashboardDependencies) {
  return function mrDashboardPlugin(pult: PultPluginApi): void {
    const db = pult.storage.database();
    pult.storage.migrate(db, [
      ...CACHE_MIGRATIONS,
      ...REVIEW_MIGRATIONS,
      ...THREAD_MIGRATIONS,
    ]);
    const cache = createMergeRequestCache(db);
    const config = createConfigStore(pult.storage.kv);
    const credentials = createCredentialStore({
      directory: () => pult.storage.experimental_directory(),
      runCommand: dependencies.runCommand,
      platform: dependencies.platform,
    });
    const watches = createWatchStore(pult.storage.kv, dependencies.now);
    const watchFacts = createWatchFactsStore(pult.storage.kv);
    const engine = createSyncEngine({
      config,
      credentials,
      cache,
      fetch: dependencies.fetch,
      log: pult.log,
      now: dependencies.now,
      ...(dependencies.requestTimeoutMs === undefined
        ? {}
        : { timeoutMs: dependencies.requestTimeoutMs }),
    });
    const scheduler = createSyncScheduler({
      engine,
      intervalMs: async () =>
        (await config.read()).display.refreshIntervalMinutes * 60_000,
      hasActivePipelines: () => cache.withActivePipelines().length > 0,
      now: () => dependencies.now().getTime(),
      log: pult.log,
    });

    const threadFinder = createThreadFinder({
      now: () => dependencies.now().getTime(),
      async listThreads(projectId) {
        const threads = [];
        for (let page = 0; page < THREAD_PAGES_MAX; page += 1) {
          const rows = await pult.sdk.threads.list({
            projectId,
            archived: false,
            limit: THREAD_PAGE_SIZE,
            offset: page * THREAD_PAGE_SIZE,
          });
          threads.push(
            ...rows.map((row) => ({
              id: row.id,
              branchName: row.environmentBranchName,
              parentThreadId: row.parentThreadId,
              updatedAt: row.updatedAt,
            })),
          );
          if (rows.length < THREAD_PAGE_SIZE) break;
        }
        return threads;
      },
    });

    const watchEngine = createWatchEngine({
      watches,
      facts: watchFacts,
      cache,
      session: (sourceId) => engine.session(sourceId),
      applications: () => service.applications(),
      hiddenStages: async () => (await config.read()).display.hiddenStages,
      findThread: (projectId, branch) => threadFinder.find(projectId, branch),
      async deliver(threadId, text) {
        try {
          await pult.sdk.threads.send({
            threadId,
            mode: "queue-if-active",
            input: [{ type: "text", text, mentions: [] }],
          });
          return "delivered";
        } catch (error) {
          if (error instanceof experimental_PultHttpError && error.status === 404)
            return "thread_missing";
          throw error;
        }
      },
      startedThreads: createStartedThreadStore(pult.storage.kv),
      async threadState(threadId) {
        try {
          const thread = await pult.sdk.threads.get({ threadId });
          if (thread.archivedAt !== null) return "archived";
          return BUSY_THREAD_STATUSES.has(thread.status) ? "busy" : "idle";
        } catch (error) {
          if (error instanceof experimental_PultHttpError && error.status === 404)
            return "missing";
          throw error;
        }
      },
      async archiveThread(threadId) {
        await pult.sdk.threads.archive({ threadId });
      },
      async startThread({ projectId, mergeRequest, reasons, attempt, update }) {
        const thread = await pult.sdk.threads.spawn({
          projectId,
          environment: {
            type: "provider",
            environmentProviderId: WORKTREE_PROVIDER_ID,
            inputs: {
              branch: { kind: "named", name: mergeRequest.sourceBranch },
            },
          },
          title: watchStartTitle(mergeRequest, reasons),
          prompt: watchStartPrompt(mergeRequest, update, attempt),
        });
        threadFinder.invalidate();
        return thread.id;
      },
      collapseOlderThanDays: async () =>
        (await config.read()).display.collapseOlderThanDays,
      onWatchChanged(key) {
        pult.rpc.experimental_invalidate([watchTag(key)]);
      },
      now: () => dependencies.now().getTime(),
      log: pult.log,
    });

    engine.onChange((changes) => {
      watchEngine.handleChanges(changes);
      pult.rpc.experimental_invalidate([
        MERGE_REQUESTS_TAG,
        ...changes.map((change) => mergeRequestTag(change.key)),
      ]);
      pult.realtime.publish(MERGE_REQUESTS_CHANGED_CHANNEL, {
        keys: changes.map((change) => change.key),
      });
    });

    const service = createService({
      config,
      credentials,
      cache,
      engine,
      scheduler,
      watches,
      watchFacts,
      watchEngine,
      log: pult.log,
      async listProjects() {
        const projects = await pult.sdk.projects.list();
        return projects.map((project) => ({
          id: project.id,
          name: project.name,
          gitRemoteUrl: project.gitRemoteUrl,
        }));
      },
      async getEnvironment(environmentId) {
        try {
          const environment = await pult.sdk.environments.get({
            environmentId,
          });
          return {
            projectId: environment.projectId,
            branchName: environment.branchName,
          };
        } catch (error) {
          if (error instanceof experimental_PultHttpError && error.status === 404)
            return null;
          throw error;
        }
      },
      newSourceId: () => `src_${randomUUID().replaceAll("-", "").slice(0, 12)}`,
      onSettingsChanged() {
        pult.rpc.experimental_invalidate([SETTINGS_TAG]);
        pult.realtime.publish(SETTINGS_CHANGED_CHANNEL, {});
      },
      onMergeRequestChanged(key) {
        pult.rpc.experimental_invalidate([mergeRequestTag(key)]);
      },
      onWatchChanged(key) {
        pult.rpc.experimental_invalidate([watchTag(key)]);
      },
      now: () => dependencies.now().getTime(),
    });

    const agentLinks = createAgentLinks(service, {
      async listEnvironments(projectId) {
        const environments = await pult.sdk.environments.list({
          projectId,
          limit: LINK_LIST_LIMIT,
        });
        return environments.map((environment) => ({
          id: environment.id,
          branchName: environment.branchName,
          active: environment.lifecycle.phase === "active",
        }));
      },
      async listThreads(projectId) {
        const threads = await pult.sdk.threads.list({
          projectId,
          archived: false,
          limit: LINK_LIST_LIMIT,
        });
        return threads.map((thread) => ({
          id: thread.id,
          title: thread.title ?? thread.titleFallback ?? "Untitled thread",
          environmentId: thread.environmentId,
          parentThreadId: thread.parentThreadId,
          updatedAt: thread.updatedAt,
        }));
      },
      async sendToThread(threadId, text) {
        await pult.sdk.threads.send({
          threadId,
          input: [{ type: "text", text, mentions: [] }],
          mode: "queue-if-active",
        });
      },
      async spawnThread({ projectId, title, prompt }) {
        const thread = await pult.sdk.threads.spawn({
          projectId,
          environment: { type: "project-default" },
          title,
          prompt,
        });
        return thread.id;
      },
      async readDiff(input) {
        const output = await pult.sdk.plugins.callRpc({
          pluginId: GIT_PLUGIN_ID,
          method: "diff",
          input: gitDiffInput(input),
          outputSchema: gitDiffOutputSchema,
        });
        return toDiffRead(output);
      },
    });

    const threadCollector = createThreadMergeRequestCollector({
      store: createThreadMergeRequestStore(db),
      async sources() {
        return (await config.read()).sources.map((source) => ({
          id: source.id,
          host: source.host,
        }));
      },
      applications: () => service.applications(),
      async threadContext(threadId) {
        let thread;
        try {
          thread = await pult.sdk.threads.get({ threadId });
        } catch (error) {
          if (error instanceof experimental_PultHttpError && error.status === 404)
            return null;
          throw error;
        }
        const sourceThreadId =
          thread.originKind === "handoff" || thread.originKind === "fork"
            ? thread.sourceThreadId
            : null;
        if (thread.environmentId === null)
          return { sourceThreadId, environment: null };
        try {
          const environment = await pult.sdk.environments.get({
            environmentId: thread.environmentId,
          });
          return {
            sourceThreadId,
            environment: {
              environmentId: environment.id,
              projectId: environment.projectId,
              branchName: environment.branchName,
              path: environment.isGitRepo ? environment.path : null,
            },
          };
        } catch (error) {
          if (error instanceof experimental_PultHttpError && error.status === 404)
            return { sourceThreadId, environment: null };
          throw error;
        }
      },
      async repositoryHeads(threadId) {
        const output = await pult.sdk.plugins.callRpc({
          pluginId: GIT_PLUGIN_ID,
          method: "threadRepositoryHeads",
          input: { threadId },
          outputSchema: gitRepositoryHeadsOutputSchema,
        });
        return output.repositories;
      },
      async listEvents(threadId, afterSeq) {
        const rows = await pult.sdk.threads.events.list({
          threadId,
          types: ["client/turn/requested", "item/completed"],
          afterSeq: String(afterSeq),
          limit: String(THREAD_EVENT_PAGE_SIZE),
          order: "asc",
        });
        return rows.map((row) => ({
          seq: row.seq,
          type: row.type,
          data: row.data,
        }));
      },
      byBranch: (targets, branch) => cache.byBranch(targets, branch),
      lookup: (key) => service.mergeRequestByKey(key),
      onChanged(threadId) {
        pult.rpc.experimental_invalidate([threadMergeRequestsTag(threadId)]);
      },
      now: dependencies.now,
    });
    const threadViews = createThreadMergeRequestViews({
      collector: threadCollector,
      watchStates: (keys) => watchEngine.effectiveStates(keys),
    });
    const collectThread = (threadId: string) => {
      threadCollector.collect(threadId).catch((error: unknown) => {
        pult.log.debug(
          `collecting merge requests of ${threadId} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    };
    pult.events.on("thread.active", ({ thread }) => collectThread(thread.id));
    pult.events.on("thread.idle", ({ thread }) => collectThread(thread.id));

    const changes = createChanges({
      db,
      session: (key) => service.session(key),
      async cachedViewer(sourceId) {
        return (await config.sourceState(sourceId)).viewer?.username ?? null;
      },
      refuse: refuseFromError,
      onViewedChanged(key) {
        pult.rpc.experimental_invalidate([viewedTag(key)]);
      },
      now: dependencies.now,
    });

    const helperAgent = createHelperAgent({
      async spawn({ title, prompt }) {
        const thread = await pult.sdk.threads.spawn({
          projectId: PERSONAL_PROJECT_ID,
          environment: { type: "host", workspace: { type: "personal" } },
          visibility: "hidden",
          title,
          prompt,
        });
        return { threadId: thread.id, providerId: thread.providerId ?? null };
      },
      async providerName(providerId) {
        const providers = await pult.sdk.providers.list();
        return (
          providers.find((provider) => provider.id === providerId)
            ?.displayName ?? null
        );
      },
      async archive(threadId) {
        await pult.sdk.threads.archive({ threadId });
      },
    });
    pult.events.on("thread.idle", ({ thread, lastAssistantText }) =>
      helperAgent.onIdle(thread.id, lastAssistantText),
    );
    pult.events.on("thread.idle", ({ thread }) => {
      watchEngine.threadIdle(thread.id).catch((error: unknown) => {
        pult.log.warn(
          `could not archive thread ${thread.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    });
    pult.events.on("thread.failed", ({ thread, error }) =>
      helperAgent.onFailed(thread.id, error),
    );
    pult.events.on("thread.archived", ({ thread }) =>
      helperAgent.onGone(thread.id),
    );

    const guides = createReviewGuides({
      db,
      changes,
      session: (key) => service.session(key),
      lookup: (key) => service.lookupMergeRequest(key),
      generate: (input) => helperAgent.run(input),
      refuse: refuseFromError,
      onChanged(key) {
        pult.rpc.experimental_invalidate([guideTag(key)]);
      },
      log: pult.log,
      now: dependencies.now,
    });

    pult.rpc.register(mrDashboardRpcContract, {
      async settings() {
        return service.settingsView();
      },
      async saveSource(input) {
        return { source: await service.saveSource(input) };
      },
      async removeSource({ sourceId }) {
        await service.removeSource(sourceId);
        return { ok: true as const };
      },
      async checkSource({ sourceId }) {
        return { source: await service.checkSource(sourceId) };
      },
      async setApplication(input) {
        return { application: await service.setApplication(input) };
      },
      async addApplicationPath(input) {
        return { application: await service.addApplicationPath(input) };
      },
      async removeApplicationPath({ applicationId }) {
        await service.removeApplicationPath(applicationId);
        return { ok: true as const };
      },
      async setDisplay(display) {
        return { display: await service.setDisplay(display) };
      },
      async dashboard(input) {
        return service.dashboard(input);
      },
      async needsMeCount() {
        return service.needsMeCount();
      },
      async mergeRequest({ key }) {
        return service.mergeRequestDetail(key);
      },
      async activity({ key, filter }) {
        return service.activity(key, filter);
      },
      async jobTrace({ key, jobId }) {
        return service.jobTrace(key, jobId);
      },
      async retryJob({ key, jobId }) {
        return { job: await service.retryJob(key, jobId) };
      },
      async approve({ key }) {
        return { approvals: await service.approve(key) };
      },
      async replyToDiscussion({ key, discussionId, body }) {
        return service.reply(key, discussionId, body);
      },
      async resolveDiscussion({ key, discussionId, resolved }) {
        await service.resolve(key, discussionId, resolved);
        return { ok: true as const };
      },
      async watchStates({ keys }) {
        return service.watchStates(keys);
      },
      async setWatch(input) {
        return service.setWatch(input);
      },
      async mergeRequestForBranch({ projectId, branch }) {
        return {
          mergeRequest: await service.mergeRequestForBranch(projectId, branch),
        };
      },
      async environmentMergeRequests({ keys }) {
        return service.environmentMergeRequests(keys);
      },
      async threadMergeRequests({ threadId }) {
        return threadViews.threadMergeRequests(threadId);
      },
      async threadMergeRequestBadges({ keys }) {
        return threadViews.badges(keys);
      },
      async mergeRequestThreads({ keys }) {
        return agentLinks.threadLinks(keys);
      },
      async askAgent(input) {
        return agentLinks.askAgent(input);
      },
      async discussionDiff(input) {
        return agentLinks.discussionDiff(input);
      },
      async sync() {
        return service.sync();
      },
      async playJob(input) {
        return { job: await service.playJob(input) };
      },
      async cancelJob({ key, jobId }) {
        return { job: await service.cancelJob(key, jobId) };
      },
      async pipelineAction({ key, action }) {
        return { pipeline: await service.pipelineAction(key, action) };
      },
      async changes({ key }) {
        return changes.read(key);
      },
      async setViewed({ key, paths, viewed }) {
        return { progress: await changes.setViewed(key, paths, viewed) };
      },
      async viewedProgress({ keys }) {
        return changes.progress(keys);
      },
      async guide({ key }) {
        return guides.state(key);
      },
      async generateGuide({ key, regenerate }) {
        return guides.start(key, regenerate);
      },
      async commentOnLine(input) {
        return service.commentOnLine(input);
      },
    });

    registerMergeRequestDiffProvider(pult.rpc, {
      threadMergeRequests: (threadId) => threadViews.threadMergeRequests(threadId),
      changes: (key) => changes.read(key),
      async setViewed(key, paths, viewed) {
        await changes.setViewed(key, paths, viewed);
      },
    });

    const uploads = createUploadProxy({
      client: (sourceId) => engine.client(sourceId),
      async isKnownProject(sourceId, projectPath) {
        const path = projectPath.toLowerCase();
        return (await service.applications()).some(
          (application) =>
            application.sourceId === sourceId &&
            application.projectPath.toLowerCase() === path,
        );
      },
      now: () => dependencies.now().getTime(),
    });
    pult.http.route("GET", UPLOAD_PROXY_ROUTE, (context) =>
      uploads.handle(new URL(context.req.url)),
    );

    const stopEnvironmentEvents = pult.sdk.subscribe({
      event: "environment:changed",
      callback: (event) => {
        if (event.id === undefined || !changesAffectBranch(event.changes))
          return;
        threadFinder.invalidate();
        pult.rpc.experimental_invalidate([
          environmentMergeRequestTag(event.id),
        ]);
      },
    });
    pult.onDispose(() => stopEnvironmentEvents());

    pult.cli.register(
      createMrCli(service, agentLinks, { changes, guides, threadViews }),
    );

    pult.ui.registerMentionProvider(
      createMergeRequestMentionProvider({
        mergeRequests: () => service.shownMergeRequests(),
        detail: (key) => service.mergeRequestDetail(key),
        activity: (key) => service.activity(key, "all"),
        cached: (key) => service.lookupMergeRequest(key),
        hiddenStages: async () => (await config.read()).display.hiddenStages,
      }),
    );

    pult.background.service("sync", {
      async start(signal) {
        await scheduler.run(signal);
      },
    });
  };
}

export default createMrDashboardPlugin({
  fetch: (input, init) => fetch(input, init),
  runCommand: defaultRunCommand,
  platform: process.platform,
  now: () => new Date(),
});
