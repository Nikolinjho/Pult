import {
  cliCommand,
  defineCli,
  experimental_PluginRpcRefusal,
  PluginCliError,
  type PluginCliRegistration,
  type PluginCliResult,
} from "@pult/plugin-sdk";
import {
  COLLAPSE_OLDER_THAN_DAYS_MAX,
  REFRESH_INTERVAL_MINUTES,
  hiddenStagesSchema,
  relationFilterSchema,
  sortSchema,
  type Application,
  type MergeRequest,
  type MergeRequestDetail,
  type MergeRequestJob,
  type MergeRequestRelationFilter,
  type SourceStatus,
  type WatchState,
} from "../contract.js";
import {
  formatApprovals,
  formatStageList,
  isOlderThan,
  parseStageList,
  partitionJobs,
} from "../merge-request-view.js";
import type { AgentLinks } from "./agent-links.js";
import { createCliActions } from "./cli-actions.js";
import { findApplication, resolveMergeRequestRef } from "./refs.js";
import type { MrDashboardService } from "./service.js";

export const CLI_LIST_MAX_ROWS = 200;

const JSON_OPTION = {
  type: "boolean",
  description: 'Print machine-readable JSON: {"ok":true,…} on success',
} as const;

const REF_POSITIONAL = {
  name: "ref",
  description:
    "Merge request: !123 with --app, group/project!123, or the merge request URL",
  required: true,
} as const;

const APP_OPTION = {
  type: "string",
  description: "Application id, name or project path (needed with !<iid>)",
} as const;

const SOURCE_OPTION = {
  type: "string",
  description:
    "Source id or host when group/project!<iid> could match several sources",
} as const;

function ok(stdout: string): PluginCliResult {
  return { exitCode: 0, stdout };
}

function json(value: Record<string, unknown>): PluginCliResult {
  return ok(JSON.stringify({ ok: true, ...value }));
}

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof experimental_PluginRpcRefusal)
      throw new PluginCliError(error.message, { code: `mr_${error.code}` });
    throw error;
  }
}

function pipelineLabel(mergeRequest: MergeRequest): string {
  if (mergeRequest.pipeline === null) return "no pipeline";
  return `pipeline ${mergeRequest.pipeline.status}`;
}

function describeRow(
  mergeRequest: MergeRequest,
  applications: ReadonlyMap<string, Application>,
): string {
  const app =
    applications.get(mergeRequest.applicationId)?.name ??
    mergeRequest.projectPath;
  const flags = [
    mergeRequest.state,
    pipelineLabel(mergeRequest),
    `approvals ${formatApprovals(mergeRequest.approvals)}`,
    ...(mergeRequest.hasConflicts ? ["conflicts"] : []),
    ...(mergeRequest.unresolvedDiscussions > 0
      ? [`${mergeRequest.unresolvedDiscussions} unresolved`]
      : []),
    ...(mergeRequest.attention.length > 0 ? ["needs you"] : []),
  ];
  return `${app}!${mergeRequest.iid}\t${mergeRequest.title}\t[${flags.join(", ")}]\t${mergeRequest.relations.join(",")}`;
}

function describeWatch(watch: WatchState | null): string {
  if (watch === null || !watch.watching) return "Watch: off";
  const origin = watch.updatedAt === null ? " (application default)" : "";
  return watch.threadId === null
    ? `Watch: on${origin}, no thread on the branch yet`
    : `Watch: on${origin}, updates go to thread ${watch.threadId}`;
}

function describeDetail(detail: MergeRequestDetail): string {
  const mergeRequest = detail.mergeRequest;
  const lines = [
    `${mergeRequest.projectPath}!${mergeRequest.iid} ${mergeRequest.title}`,
    `URL: ${mergeRequest.webUrl}`,
    `State: ${mergeRequest.state} · by ${mergeRequest.author.name || mergeRequest.author.username}`,
    `Branch: ${mergeRequest.sourceBranch} -> ${mergeRequest.targetBranch}`,
    `Pipeline: ${mergeRequest.pipeline === null ? "none" : `${mergeRequest.pipeline.status} ${mergeRequest.pipeline.webUrl}`}`,
    `Conflicts: ${mergeRequest.hasConflicts ? "yes" : "no"}`,
    `Approvals: ${formatApprovals(detail.approvals)}${detail.approvals.approvedBy.length > 0 ? ` (${detail.approvals.approvedBy.map((user) => user.username).join(", ")})` : ""}`,
    `Unresolved discussions: ${detail.discussions.length}`,
  ];
  for (const discussion of detail.discussions.slice(0, 20)) {
    const where =
      discussion.position === null
        ? "general"
        : `${discussion.position.path}:${discussion.position.line}`;
    const body = discussion.body.replace(/\s+/g, " ").slice(0, 200);
    lines.push(
      `  - [${discussion.id}] ${discussion.author.username} on ${where}: ${body}`,
    );
  }
  return lines.join("\n");
}

function describeJob(job: MergeRequestJob): string {
  const duration =
    job.durationSeconds === null ? "" : `\t${Math.round(job.durationSeconds)}s`;
  return `${job.id}\t${job.stage}\t${job.name}\t${job.status}${job.allowFailure ? " (allowed to fail)" : ""}${duration}`;
}

function describeSource(source: SourceStatus): string {
  const auth =
    source.auth.mode === "token"
      ? `token${source.hasToken ? "" : " (missing)"}`
      : `keychain service ${source.auth.service}${source.auth.account === null ? "" : ` account ${source.auth.account}`}`;
  const connection =
    source.connection.state === "connected"
      ? `connected as ${source.connection.user.username}`
      : source.connection.state === "error"
        ? `error (${source.connection.error.kind}): ${source.connection.error.message}`
        : "not checked";
  return `${source.id}\t${source.kind}\t${source.host}\t${auth}\t${connection}`;
}

const ORIGIN_LABEL: Record<Application["origin"], string> = {
  project: "pult-project",
  extra: "added",
  discovered: "from-merge-requests",
};

function describeApplication(app: Application): string {
  return `${app.id}\t${app.name}\t${app.projectPath}\t${ORIGIN_LABEL[app.origin]}\tshown=${app.showInDashboard ? "on" : "off"}\twatch-default=${app.watchByDefault ? "on" : "off"}`;
}

function onOff(value: string | undefined, current: boolean): boolean {
  if (value === undefined) return current;
  return value === "on";
}

export function createMrCli(
  service: MrDashboardService,
  agentLinks: AgentLinks,
): PluginCliRegistration {
  async function resolveKey(
    raw: string,
    options: { app: string | undefined; source: string | undefined },
  ): Promise<string> {
    const [view, applications] = await Promise.all([
      service.settingsView(),
      service.applications(),
    ]);
    const resolved = resolveMergeRequestRef(raw, options, {
      sources: view.sources,
      applications,
    });
    if (!resolved.ok)
      throw new PluginCliError(resolved.message, { code: "mr_invalid_ref" });
    return resolved.key;
  }

  async function resolveApplication(query: string): Promise<Application> {
    const matches = findApplication(await service.applications(), query);
    if (matches.length !== 1)
      throw new PluginCliError(
        matches.length === 0
          ? `No application matches "${query}". Run \`pult mr apps\`.`
          : `"${query}" matches several applications; pass its id.`,
        { code: "mr_unknown_application" },
      );
    return matches[0]!;
  }

  const actions = createCliActions({
    service,
    agentLinks,
    resolveKey,
    guarded,
    ok,
    json,
    refPositional: REF_POSITIONAL,
    appOption: APP_OPTION,
    sourceOption: SOURCE_OPTION,
    jsonOption: JSON_OPTION,
  });

  return defineCli({
    name: "mr",
    summary: "Merge requests of your applications: list, inspect, act, watch",
    description:
      "Applications are the GitLab projects of your merge requests, Pult projects whose remote is on a configured source, and added project paths. Data comes from the local cache; `pult mr sync` refreshes it.",
    commands: {
      ...actions,
      list: cliCommand({
        summary: "List cached merge requests",
        description: `Prints at most ${CLI_LIST_MAX_ROWS} rows. Merge requests of applications hidden in Settings are left out. --recent leaves out merge requests older than the "Collapse merge requests older than" display setting, which the dashboard folds into Older.`,
        options: {
          app: {
            type: "string",
            description:
              "Only these applications: comma-separated ids, names or project paths",
          },
          sort: {
            type: "enum",
            values: sortSchema.options,
            default: "updated",
            description:
              "updated (latest activity first), created (newest first) or attention (needs you first)",
          },
          recent: {
            type: "boolean",
            description:
              "Leave out merge requests with no activity for longer than the display setting",
          },
          rel: {
            type: "enum",
            values: relationFilterSchema.options,
            default: "all",
            description:
              "all, mine (authored), review (review requested) or assigned",
          },
          json: JSON_OPTION,
        },
        async run(input) {
          return guarded(async () => {
            const applicationIds =
              input.options.app === undefined
                ? null
                : await Promise.all(
                    input.options.app
                      .split(",")
                      .map((query) => query.trim())
                      .filter((query) => query.length > 0)
                      .map(
                        async (query) => (await resolveApplication(query)).id,
                      ),
                  );
            const dashboard = await service.dashboard({
              relation: relationFilterSchema.parse(
                input.options.rel,
              ) as MergeRequestRelationFilter,
              applicationIds,
              sort: sortSchema.parse(input.options.sort),
            });
            const olderThanDays = input.options.recent
              ? (await service.settingsView()).display.collapseOlderThanDays
              : 0;
            const now = Date.now();
            const matching = dashboard.mergeRequests.filter(
              (mergeRequest) => !isOlderThan(mergeRequest, olderThanDays, now),
            );
            const rows = matching.slice(0, CLI_LIST_MAX_ROWS);
            if (input.options.json)
              return json({
                mergeRequests: rows,
                truncated: matching.length > rows.length,
                needsMeCount: dashboard.needsMeCount,
                lastSyncedAt: dashboard.lastSyncedAt,
                sourceErrors: dashboard.sourceErrors,
              });
            if (!dashboard.hasSources)
              return ok(
                "No source is configured. Add one in Settings → MR dashboard or with `pult mr source add`.",
              );
            const apps = new Map(
              dashboard.applications.map((app) => [app.id, app]),
            );
            const errors = dashboard.sourceErrors.map(
              (entry) => `! ${entry.host}: ${entry.error.message}`,
            );
            if (rows.length === 0)
              return ok(
                [
                  ...errors,
                  "No merge requests. Run `pult mr sync` to refresh.",
                ].join("\n"),
              );
            return ok(
              [...errors, ...rows.map((row) => describeRow(row, apps))].join(
                "\n",
              ),
            );
          });
        },
      }),
      show: cliCommand({
        summary:
          "Show a merge request with approvals and unresolved discussions",
        positionals: [REF_POSITIONAL],
        options: { app: APP_OPTION, source: SOURCE_OPTION, json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            const key = await resolveKey(input.positionals.ref, input.options);
            const detail = await service.mergeRequestDetail(key);
            const watch = (await service.watchStates([key]))[key] ?? null;
            return input.options.json
              ? json({ detail, watch })
              : ok(`${describeDetail(detail)}\n${describeWatch(watch)}`);
          });
        },
      }),
      jobs: cliCommand({
        summary: "List the jobs of a merge request's head pipeline",
        description:
          "Failed jobs first, then running and pending, then the rest. Manual, skipped and created jobs, and jobs in hidden pipeline stages (`pult mr display --hidden-stages`), are left out unless --all; a hidden-stage job that alone failed the pipeline is still listed.",
        positionals: [REF_POSITIONAL],
        options: {
          app: APP_OPTION,
          source: SOURCE_OPTION,
          all: {
            type: "boolean",
            description: "List every job in pipeline order",
          },
          json: JSON_OPTION,
        },
        async run(input) {
          return guarded(async () => {
            const key = await resolveKey(input.positionals.ref, input.options);
            const [detail, view] = await Promise.all([
              service.mergeRequestDetail(key),
              service.settingsView(),
            ]);
            const partition = input.options.all
              ? { shown: detail.jobs, more: [] }
              : partitionJobs(detail.jobs, view.display.hiddenStages);
            if (input.options.json)
              return json({
                pipeline: detail.mergeRequest.pipeline,
                jobs: partition.shown,
                moreJobs: partition.more.length,
              });
            if (detail.jobs.length === 0) return ok("No pipeline jobs.");
            return ok(
              [
                ...partition.shown.map(describeJob),
                ...(partition.more.length > 0
                  ? [
                      `… ${partition.more.length} more job${partition.more.length === 1 ? "" : "s"} (manual, skipped, created or in hidden stages); --all lists them`,
                    ]
                  : []),
              ].join("\n"),
            );
          });
        },
      }),
      log: cliCommand({
        summary: "Print the tail of a job log",
        description: "Prints at most the last 64 KB of the log.",
        positionals: [
          REF_POSITIONAL,
          {
            name: "job",
            description: "Job id or job name from `pult mr jobs`",
            required: true,
          },
        ],
        options: { app: APP_OPTION, source: SOURCE_OPTION, json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            const key = await resolveKey(input.positionals.ref, input.options);
            const jobArgument = input.positionals.job;
            let jobId = /^\d+$/.test(jobArgument) ? Number(jobArgument) : null;
            if (jobId === null) {
              const detail = await service.mergeRequestDetail(key);
              const matches = detail.jobs.filter(
                (job) => job.name === jobArgument,
              );
              const job = matches.at(-1);
              if (job === undefined)
                throw new PluginCliError(
                  `No job named "${jobArgument}" in the head pipeline.`,
                  {
                    code: "mr_unknown_job",
                  },
                );
              jobId = job.id;
            }
            const trace = await service.jobTrace(key, jobId);
            if (input.options.json) return json({ trace });
            return ok(
              `${trace.truncated ? "… (earlier output omitted)\n" : ""}${trace.tail}`,
            );
          });
        },
      }),
      watch: cliCommand({
        summary: "Watch a merge request and send its updates to a thread",
        positionals: [REF_POSITIONAL],
        options: {
          app: APP_OPTION,
          source: SOURCE_OPTION,
          thread: {
            type: "string",
            description:
              "Thread that receives the updates (default: the newest thread on the merge request's branch)",
          },
          json: JSON_OPTION,
        },
        async run(input) {
          return guarded(async () => {
            const key = await resolveKey(input.positionals.ref, input.options);
            const state = await service.setWatch({
              key,
              watching: true,
              threadId: input.options.thread ?? null,
            });
            return input.options.json
              ? json({ key, watch: state })
              : ok(
                  state.threadId === null
                    ? `Watching ${key}. No thread is on its branch yet; pass --thread to choose one.`
                    : `Watching ${key}. Updates go to thread ${state.threadId}.`,
                );
          });
        },
      }),
      unwatch: cliCommand({
        summary: "Stop watching a merge request",
        positionals: [REF_POSITIONAL],
        options: { app: APP_OPTION, source: SOURCE_OPTION, json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            const key = await resolveKey(input.positionals.ref, input.options);
            const state = await service.setWatch({
              key,
              watching: false,
              threadId: null,
            });
            return input.options.json
              ? json({ key, watch: state })
              : ok(`Stopped watching ${key}.`);
          });
        },
      }),
      thread: cliCommand({
        summary: "Show the merge request of a thread's branch",
        description:
          "Matches the thread environment's branch in its application against cached merge requests, as the thread row badge does. Defaults to the current thread.",
        positionals: [
          {
            name: "thread",
            description: "Thread id (default: the thread running this command)",
          },
        ],
        options: { json: JSON_OPTION },
        async run(input, context) {
          return guarded(async () => {
            const threadId = input.positionals.thread ?? context?.threadId;
            if (threadId === undefined)
              throw new PluginCliError(
                "Pass a thread id, or run this inside a thread.",
                { code: "mr_missing_thread" },
              );
            const found = await service.mergeRequestForThread(threadId);
            if (input.options.json) return json({ ...found });
            if (found.environmentId === null)
              return ok(`Thread ${threadId} has no environment.`);
            if (found.mergeRequest === null)
              return ok(
                `No merge request for the branch of thread ${threadId}. Run \`pult mr sync\` if it was just opened.`,
              );
            const applications = new Map(
              (await service.applications()).map((app) => [app.id, app]),
            );
            const watching =
              found.watch?.watching === true
                ? `watching${found.watch.threadId === null ? "" : ` for thread ${found.watch.threadId}`}`
                : "not watched";
            return ok(
              [
                describeRow(found.mergeRequest, applications),
                `URL: ${found.mergeRequest.webUrl}`,
                `Watch: ${watching}`,
              ].join("\n"),
            );
          });
        },
      }),
      sync: cliCommand({
        summary: "Sync merge requests from every source now",
        options: { json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            const result = await service.sync();
            if (input.options.json) return json({ ...result });
            return ok(
              [
                `Synced ${result.mergeRequests} merge request(s) from ${result.sources} source(s).`,
                ...result.errors.map(
                  (entry) => `! ${entry.host}: ${entry.error.message}`,
                ),
              ].join("\n"),
            );
          });
        },
      }),
      sources: cliCommand({
        summary: "List sources with their auth mode and connection status",
        options: { json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            const view = await service.settingsView();
            if (input.options.json) return json({ sources: view.sources });
            if (view.sources.length === 0)
              return ok(
                "No source is configured. Run `pult mr source add <host>`.",
              );
            return ok(view.sources.map(describeSource).join("\n"));
          });
        },
      }),
      "source add": cliCommand({
        summary: "Add a GitLab source",
        description:
          "Pass the token on stdin with --token-stdin, or name a macOS Keychain item with --keychain-service. Tokens never belong in arguments.",
        positionals: [
          {
            name: "host",
            description: "Address, such as https://gitlab.example.com",
            required: true,
          },
        ],
        options: {
          token: {
            type: "string",
            hidden: true,
            stdin: true,
            description: "Personal access token (use --token-stdin)",
          },
          "keychain-service": {
            type: "string",
            description: "Keychain generic-password service name",
          },
          "keychain-account": {
            type: "string",
            description: "Keychain account name (optional)",
          },
          json: JSON_OPTION,
        },
        constraints: [
          { kind: "exactly-one", options: ["token", "keychain-service"] },
        ],
        async run(input) {
          return guarded(async () => {
            const service_ = input.options["keychain-service"];
            const source = await service.saveSource({
              sourceId: null,
              kind: "gitlab",
              host: input.positionals.host,
              auth:
                service_ === undefined
                  ? { mode: "token" }
                  : {
                      mode: "keychain",
                      service: service_,
                      account: input.options["keychain-account"] ?? null,
                    },
              token: input.options.token ?? null,
            });
            return input.options.json
              ? json({ source })
              : ok(describeSource(source));
          });
        },
      }),
      "source check": cliCommand({
        summary: "Check a source's connection now",
        positionals: [
          {
            name: "source-id",
            description: "Source id from `pult mr sources`",
            required: true,
          },
        ],
        options: { json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            const source = await service.checkSource(
              input.positionals["source-id"],
            );
            return input.options.json
              ? json({ source })
              : ok(describeSource(source));
          });
        },
      }),
      "source remove": cliCommand({
        summary:
          "Remove a source, its stored token and its cached merge requests",
        positionals: [
          {
            name: "source-id",
            description: "Source id from `pult mr sources`",
            required: true,
          },
        ],
        options: { json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            await service.removeSource(input.positionals["source-id"]);
            return input.options.json ? json({}) : ok("Source removed.");
          });
        },
      }),
      apps: cliCommand({
        summary: "List applications and their dashboard settings",
        options: { json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            const applications = await service.applications();
            if (input.options.json) return json({ applications });
            if (applications.length === 0)
              return ok(
                "No applications. Add a source, or add a project path with `pult mr app add`.",
              );
            return ok(applications.map(describeApplication).join("\n"));
          });
        },
      }),
      "app add": cliCommand({
        summary: "Add a project path as an extra application",
        positionals: [
          {
            name: "project-path",
            description: "Project path such as group/sub/project",
            required: true,
          },
        ],
        options: {
          source: {
            type: "string",
            description: "Source id; defaults to the only source",
          },
          json: JSON_OPTION,
        },
        async run(input) {
          return guarded(async () => {
            const view = await service.settingsView();
            const sourceId =
              input.options.source ??
              (view.sources.length === 1 ? view.sources[0]!.id : undefined);
            if (sourceId === undefined)
              throw new PluginCliError(
                view.sources.length === 0
                  ? "No source is configured."
                  : "Several sources are configured; pass --source <id>.",
                { code: "mr_source_required" },
              );
            const application = await service.addApplicationPath({
              sourceId,
              projectPath: input.positionals["project-path"],
            });
            return input.options.json
              ? json({ application })
              : ok(describeApplication(application));
          });
        },
      }),
      "app remove": cliCommand({
        summary: "Remove an extra application",
        positionals: [
          {
            name: "application",
            description: "Application id, name or project path",
            required: true,
          },
        ],
        options: { json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            const app = await resolveApplication(input.positionals.application);
            await service.removeApplicationPath(app.id);
            return input.options.json
              ? json({})
              : ok(`Removed ${app.projectPath}.`);
          });
        },
      }),
      "app set": cliCommand({
        summary:
          "Show or hide an application, or watch its new merge requests by default",
        positionals: [
          {
            name: "application",
            description: "Application id, name or project path",
            required: true,
          },
        ],
        options: {
          show: {
            type: "enum",
            values: ["on", "off"],
            description: "Show in dashboard",
          },
          "watch-default": {
            type: "enum",
            values: ["on", "off"],
            description: "Watch new merge requests by default",
          },
          json: JSON_OPTION,
        },
        constraints: [
          { kind: "at-least-one", options: ["show", "watch-default"] },
        ],
        async run(input) {
          return guarded(async () => {
            const app = await resolveApplication(input.positionals.application);
            const application = await service.setApplication({
              applicationId: app.id,
              showInDashboard: onOff(input.options.show, app.showInDashboard),
              watchByDefault: onOff(
                input.options["watch-default"],
                app.watchByDefault,
              ),
            });
            return input.options.json
              ? json({ application })
              : ok(describeApplication(application));
          });
        },
      }),
      display: cliCommand({
        summary: "Show or change display settings",
        options: {
          "thread-rows": {
            type: "enum",
            values: ["on", "off"],
            description: "Merge request badge on thread rows",
          },
          "open-comments": {
            type: "enum",
            values: ["pult-diff", "source-site"],
            description: "Where a review comment opens",
          },
          refresh: {
            type: "enum",
            values: REFRESH_INTERVAL_MINUTES.map(String),
            description: "Refresh interval in minutes",
          },
          "hidden-stages": {
            type: "string",
            description:
              'Comma-separated pipeline stages folded into "more jobs" and left out of watch failures, case-insensitive; "" hides none',
          },
          "collapse-older": {
            type: "string",
            description: `Fold merge requests with no activity for more than this many days into Older, 0 to ${COLLAPSE_OLDER_THAN_DAYS_MAX}; 0 turns it off`,
          },
          json: JSON_OPTION,
        },
        async run(input) {
          return guarded(async () => {
            const current = (await service.settingsView()).display;
            const changed =
              input.options["thread-rows"] !== undefined ||
              input.options["open-comments"] !== undefined ||
              input.options.refresh !== undefined ||
              input.options["hidden-stages"] !== undefined ||
              input.options["collapse-older"] !== undefined;
            const hiddenStages =
              input.options["hidden-stages"] === undefined
                ? current.hiddenStages
                : hiddenStagesSchema.parse(
                    parseStageList(input.options["hidden-stages"]),
                  );
            const collapseOlder = input.options["collapse-older"];
            if (
              collapseOlder !== undefined &&
              (!/^\d+$/.test(collapseOlder) ||
                Number(collapseOlder) > COLLAPSE_OLDER_THAN_DAYS_MAX)
            )
              throw new PluginCliError(
                `--collapse-older takes a whole number of days from 0 to ${COLLAPSE_OLDER_THAN_DAYS_MAX}.`,
                { code: "mr_invalid" },
              );
            const display = changed
              ? await service.setDisplay({
                  showOnThreadRows: onOff(
                    input.options["thread-rows"],
                    current.showOnThreadRows,
                  ),
                  openComments:
                    input.options["open-comments"] === "source-site"
                      ? "source-site"
                      : input.options["open-comments"] === "pult-diff"
                        ? "pult-diff"
                        : current.openComments,
                  refreshIntervalMinutes:
                    input.options.refresh === "5"
                      ? 5
                      : input.options.refresh === "15"
                        ? 15
                        : input.options.refresh === "2"
                          ? 2
                          : current.refreshIntervalMinutes,
                  hiddenStages,
                  collapseOlderThanDays:
                    collapseOlder === undefined
                      ? current.collapseOlderThanDays
                      : Number(collapseOlder),
                })
              : current;
            if (input.options.json) return json({ display });
            return ok(
              [
                `Thread rows: ${display.showOnThreadRows ? "on" : "off"}`,
                `Open comments: ${display.openComments}`,
                `Refresh interval: ${display.refreshIntervalMinutes} minutes`,
                `Hidden pipeline stages: ${display.hiddenStages.length === 0 ? "none" : formatStageList(display.hiddenStages)}`,
                `Collapse merge requests older than: ${display.collapseOlderThanDays === 0 ? "off" : `${display.collapseOlderThanDays} days`}`,
              ].join("\n"),
            );
          });
        },
      }),
    },
  });
}
