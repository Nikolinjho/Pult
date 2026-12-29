import {
  gitlabMarkdownToText,
  projectLinksFromMergeRequestUrl,
  type GitlabProjectLinks,
} from "../gitlab-markdown.js";
import {
  cliCommand,
  defineCli,
  experimental_PluginRpcRefusal,
  PluginCliError,
  type PluginCliRegistration,
  type PluginCliResult,
} from "@pult/plugin-sdk";
import {
  ACTIVITY_ENTRIES_MAX,
  COLLAPSE_OLDER_THAN_DAYS_MAX,
  REFRESH_INTERVAL_MINUTES,
  confirmStagesSchema,
  hiddenStagesSchema,
  openCommentsSchema,
  refreshIntervalMinutesSchema,
  relationFilterSchema,
  sortSchema,
  type ActivityEntry,
  type ActivityFilter,
  type Application,
  type DisplaySettings,
  type MergeRequest,
  type MergeRequestDetail,
  type MergeRequestJob,
  type MergeRequestRelationFilter,
  type SourceStatus,
  type WatchState,
} from "../contract.js";
import {
  describeNeedsMe,
  formatApprovals,
  formatStageList,
  groupOpenByDefault,
  groupPipelineJobs,
  isOlderThan,
  parseStageList,
  stageOpenByDefault,
  type PipelineStage,
} from "../merge-request-view.js";
import type { AgentLinks } from "./agent-links.js";
import { createCliActions } from "./cli-actions.js";
import {
  createReviewCli,
  type ReviewCliDependencies,
} from "./cli-review.js";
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

const SHOW_DESCRIPTION_MAX_CHARS = 2_000;

function indent(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.length > 0 ? `  ${line}` : line))
    .join("\n");
}

function describeDetail(detail: MergeRequestDetail): string {
  const mergeRequest = detail.mergeRequest;
  const links = projectLinksFromMergeRequestUrl(
    mergeRequest.webUrl,
    mergeRequest.projectPath,
  );
  const description = gitlabMarkdownToText(mergeRequest.description, links);
  const lines = [
    `${mergeRequest.projectPath}!${mergeRequest.iid} ${mergeRequest.title}`,
    `URL: ${mergeRequest.webUrl}`,
    `State: ${mergeRequest.state} · by ${mergeRequest.author.name || mergeRequest.author.username}`,
    `Branch: ${mergeRequest.sourceBranch} -> ${mergeRequest.targetBranch}`,
    `Pipeline: ${mergeRequest.pipeline === null ? "none" : `${mergeRequest.pipeline.status} ${mergeRequest.pipeline.webUrl}`}`,
    `Conflicts: ${mergeRequest.hasConflicts ? "yes" : "no"}`,
    `Approvals: ${formatApprovals(detail.approvals)}${detail.approvals.approvedBy.length > 0 ? ` (${detail.approvals.approvedBy.map((user) => user.username).join(", ")})` : ""}`,
    description.length === 0
      ? "Description: none"
      : `Description:\n${indent(clipText(description, SHOW_DESCRIPTION_MAX_CHARS))}`,
    `Unresolved discussions: ${detail.discussions.length}`,
  ];
  for (const discussion of detail.discussions.slice(0, 20)) {
    const where =
      discussion.position === null
        ? "general"
        : `${discussion.position.path}:${discussion.position.line}`;
    const body = oneLine(gitlabMarkdownToText(discussion.body, links), 200);
    lines.push(
      `  - [${discussion.id}] ${discussion.author.username} on ${where}: ${body}`,
    );
  }
  return lines.join("\n");
}

function describeJob(job: MergeRequestJob, indent: string): string {
  const duration =
    job.durationSeconds === null ? "" : `\t${Math.round(job.durationSeconds)}s`;
  return `${indent}${job.id}\t${job.name}\t${job.status}${job.allowFailure ? " (allowed to fail)" : ""}${duration}`;
}

function oneLine(text: string, max: number): string {
  return clipText(text.replace(/\s+/g, " ").trim(), max);
}

function clipText(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function describeActivity(
  entries: readonly ActivityEntry[],
  links: GitlabProjectLinks | null,
): string[] {
  const lines: string[] = [];
  for (const entry of entries) {
    const when = entry.createdAt.slice(0, 16).replace("T", " ");
    if (entry.type === "event") {
      lines.push(`${when}  @${entry.author.username}  ${entry.text}`);
      for (const commit of entry.commits)
        lines.push(`    ${commit.sha}  ${commit.title}`);
      continue;
    }
    const where =
      entry.position === null
        ? ""
        : ` on ${entry.position.path}:${entry.position.line}`;
    const state = entry.resolvable
      ? entry.resolved
        ? " [resolved]"
        : " [unresolved]"
      : "";
    lines.push(
      `${when}  @${entry.note.author.username}${where}${state} [${entry.id}]: ${oneLine(gitlabMarkdownToText(entry.note.body, links), 300)}`,
    );
    for (const reply of entry.replies)
      lines.push(
        `    ↳ @${reply.author.username}: ${oneLine(gitlabMarkdownToText(reply.body, links), 200)}`,
      );
    const hidden = entry.repliesCount - entry.replies.length;
    if (hidden > 0) lines.push(`    ↳ …${hidden} more`);
  }
  return lines;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function describeStages(
  stages: readonly PipelineStage[],
  all: boolean,
): string[] {
  const lines: string[] = [];
  for (const stage of stages) {
    const open = all || stageOpenByDefault(stage);
    const notes = [
      plural(stage.jobCount, "job"),
      ...(stage.allowedFailures > 0
        ? [`${stage.allowedFailures} allowed to fail`]
        : []),
      ...(stage.hidden ? ["hidden stage"] : []),
      ...(open ? [] : ["--all lists its jobs"]),
    ];
    lines.push(
      `${stage.name.length > 0 ? stage.name : "(no stage)"} — ${stage.status} (${notes.join(", ")})`,
    );
    if (!open) continue;
    for (const group of stage.groups) {
      if (group.jobs.length === 1) {
        lines.push(describeJob(group.jobs[0]!, "  "));
        continue;
      }
      const groupOpen = all || groupOpenByDefault(group);
      lines.push(
        `  ${group.name} ×${group.jobs.length} — ${group.status}${groupOpen ? "" : " (--all lists its jobs)"}`,
      );
      if (groupOpen)
        for (const job of group.jobs) lines.push(describeJob(job, "    "));
    }
  }
  return lines;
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
  return `${app.id}\t${app.name}\t${app.projectPath}\t${ORIGIN_LABEL[app.origin]}\tshown=${app.showInDashboard ? "on" : "off"}\twatch-default=${app.watchByDefault ? "on" : "off"}\twatch-start-thread=${app.startThreadOnWatch ? "on" : "off"}`;
}

function onOff(value: string | undefined, current: boolean): boolean {
  if (value === undefined) return current;
  return value === "on";
}

export function createMrCli(
  service: MrDashboardService,
  agentLinks: AgentLinks,
  review: ReviewCliDependencies,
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

  const helpers = {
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
  };
  const actions = createCliActions(helpers);
  const reviewActions = createReviewCli(helpers, review);

  return defineCli({
    name: "mr",
    summary: "Merge requests of your applications: list, inspect, act, watch",
    description:
      "Applications are the GitLab projects of your merge requests, Pult projects whose remote is on a configured source, and added project paths. Data comes from the local cache; `pult mr sync` refreshes it.",
    commands: {
      ...actions,
      ...reviewActions,
      list: cliCommand({
        summary: "List cached merge requests",
        description: `Prints at most ${CLI_LIST_MAX_ROWS} rows. Merge requests of applications hidden in Settings are left out. Merged requests follow the dashboard's Hide merged setting. --recent leaves out merge requests older than the "Collapse merge requests older than" display setting, which the dashboard folds into Older.`,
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
          "include-hidden-merged": {
            type: "boolean",
            description: "Include merged requests even when Hide merged is on",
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
              includeHiddenMerged:
                input.options["include-hidden-merged"] === true,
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
      "needs-me": cliCommand({
        summary: "Count merge requests that need you now, by reason",
        description:
          "The number on the MR dashboard's rail badge: open merge requests in shown applications where your review is requested, or yours with a failed pipeline, conflicts or unresolved threads started by others. Merge requests in Older are left out. One merge request can count under several reasons.",
        options: { json: JSON_OPTION },
        async run(input) {
          return guarded(async () => {
            const summary = await service.needsMeCount();
            if (input.options.json) return json({ needsMe: summary });
            if (summary.count === 0) return ok("Nothing needs you.");
            return ok(
              `${summary.count} merge request${summary.count === 1 ? "" : "s"} need you: ${describeNeedsMe(summary)}`,
            );
          });
        },
      }),
      show: cliCommand({
        summary:
          "Show a merge request with its description, approvals and unresolved discussions",
        description:
          "Text output prints the description and comments as plain text: HTML from bots is reduced to its text, links keep their address in parentheses, images show as [image: alt] and emoji shortcodes become emoji. The description is cut at 2000 characters. --json returns the raw GitLab Markdown.",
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
        summary: "List the jobs of a merge request's head pipeline by stage",
        description:
          "Stages in pipeline order, each with its status and job count, like GitLab. Parallel (name 1/4) and matrix (name: [a, b]) jobs are one row, name ×N, with their combined status: failed when any failed, then running, pending and so on. A group lists its jobs when it failed. Hidden pipeline stages (`pult mr display --hidden-stages`) show only their summary line unless they failed. --all lists every job. --json returns stages with groups and jobs.",
        positionals: [REF_POSITIONAL],
        options: {
          app: APP_OPTION,
          source: SOURCE_OPTION,
          all: {
            type: "boolean",
            description:
              "List the jobs of every stage and group, hidden ones too",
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
            const stages = groupPipelineJobs(
              detail.jobs,
              view.display.hiddenStages,
            );
            if (input.options.json)
              return json({ pipeline: detail.mergeRequest.pipeline, stages });
            if (detail.jobs.length === 0) return ok("No pipeline jobs.");
            return ok(
              describeStages(stages, input.options.all === true).join("\n"),
            );
          });
        },
      }),
      activity: cliCommand({
        summary: "Show a merge request's history like GitLab's Activity",
        description: `Oldest first: comment threads, resolved and unresolved, with their replies indented, and events from GitLab system notes: pushed commits with short SHAs and titles, approvals, draft and ready, merged, closed and reopened, title and description edits, reviewer and assignee changes, branch updates. --comments keeps only threads, --history only events. Reads at most the first ${ACTIVITY_ENTRIES_MAX} discussions.`,
        positionals: [REF_POSITIONAL],
        options: {
          app: APP_OPTION,
          source: SOURCE_OPTION,
          comments: {
            type: "boolean",
            description: "Only comment threads",
          },
          history: {
            type: "boolean",
            description: "Only events from system notes",
          },
          json: JSON_OPTION,
        },
        async run(input) {
          return guarded(async () => {
            if (input.options.comments && input.options.history)
              throw new PluginCliError(
                "Use --comments or --history, not both.",
                { code: "mr_invalid_filter" },
              );
            const filter: ActivityFilter = input.options.comments
              ? "comments"
              : input.options.history
                ? "history"
                : "all";
            const key = await resolveKey(input.positionals.ref, input.options);
            const activity = await service.activity(key, filter);
            if (input.options.json) return json({ filter, ...activity });
            const mergeRequest = await service.lookupMergeRequest(key);
            if (activity.entries.length === 0)
              return ok(
                filter === "comments"
                  ? "No comments."
                  : filter === "history"
                    ? "No history."
                    : "No activity.",
              );
            return ok(
              [
                ...(activity.complete
                  ? []
                  : [
                      `… only the first ${ACTIVITY_ENTRIES_MAX} discussions were read`,
                    ]),
                ...describeActivity(
                  activity.entries,
                  mergeRequest === null
                    ? null
                    : projectLinksFromMergeRequestUrl(
                        mergeRequest.webUrl,
                        mergeRequest.projectPath,
                      ),
                ),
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
                    ? `Watching ${key}. No thread is on its branch yet. Pult starts one when the pipeline of your merge request fails or it gets conflicts, if the application is a Pult project. Pass --thread to choose a thread.`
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
        summary: "List the merge requests of a thread",
        description:
          "Lists merge requests from the environment's branch, repositories with completed file changes, and merge requests selected or created in the thread. Open and draft first, then merged and closed. Defaults to the current thread.",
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
            const found = await review.threadViews.threadMergeRequests(threadId);
            if (input.options.json) return json(found);
            if (found.mergeRequests.length === 0)
              return ok(
                `No merge requests for thread ${threadId}. Run \`pult mr sync\` if one was just opened.`,
              );
            const applications = new Map(
              (await service.applications()).map((app) => [app.id, app]),
            );
            return ok(
              found.mergeRequests
                .map((entry) => {
                  const watching =
                    entry.watch?.watching === true
                      ? `watching${entry.watch.threadId === null ? "" : ` for thread ${entry.watch.threadId}`}`
                      : "not watched";
                  return [
                    describeRow(entry.mergeRequest, applications),
                    `  URL: ${entry.mergeRequest.webUrl}`,
                    `  Found by: ${entry.origins.join(", ")}${entry.repositoryPath === null ? "" : ` in ${entry.repositoryPath}`}`,
                    `  Watch: ${watching}`,
                  ].join("\n");
                })
                .join("\n"),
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
          "Show or hide an application, watch its new merge requests by default, or start threads for watched merge requests without one",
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
          "watch-start-thread": {
            type: "enum",
            values: ["on", "off"],
            description:
              "Start a thread in a new worktree when your watched merge request gets a failed pipeline or conflicts and no thread is on its branch; needs --watch-default on and a Pult project",
          },
          json: JSON_OPTION,
        },
        constraints: [
          {
            kind: "at-least-one",
            options: ["show", "watch-default", "watch-start-thread"],
          },
        ],
        async run(input) {
          return guarded(async () => {
            const app = await resolveApplication(input.positionals.application);
            const watchByDefault = onOff(
              input.options["watch-default"],
              app.watchByDefault,
            );
            const application = await service.setApplication({
              applicationId: app.id,
              showInDashboard: onOff(input.options.show, app.showInDashboard),
              watchByDefault,
              startThreadOnWatch:
                input.options["watch-start-thread"] === undefined
                  ? watchByDefault && app.startThreadOnWatch
                  : input.options["watch-start-thread"] === "on",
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
              'Comma-separated pipeline stages shown collapsed in the pipeline and left out of watch failures, case-insensitive; "" hides none',
          },
          "confirm-stages": {
            type: "string",
            description:
              'Comma-separated pipeline stages whose manual jobs ask for confirmation before they run, case-insensitive; "" asks for none',
          },
          "collapse-older": {
            type: "string",
            description: `Fold merge requests with no activity for more than this many days into Older, 0 to ${COLLAPSE_OLDER_THAN_DAYS_MAX}; 0 turns it off`,
          },
          "hide-merged": {
            type: "enum",
            values: ["on", "off"],
            description: "Hide merged requests from the dashboard list",
          },
          json: JSON_OPTION,
        },
        async run(input) {
          return guarded(async () => {
            const patch: Partial<DisplaySettings> = {};
            if (input.options["thread-rows"] !== undefined)
              patch.showOnThreadRows = input.options["thread-rows"] === "on";
            if (input.options["open-comments"] !== undefined)
              patch.openComments = openCommentsSchema.parse(
                input.options["open-comments"],
              );
            if (input.options.refresh !== undefined)
              patch.refreshIntervalMinutes = refreshIntervalMinutesSchema.parse(
                Number(input.options.refresh),
              );
            if (input.options["hidden-stages"] !== undefined)
              patch.hiddenStages = hiddenStagesSchema.parse(
                parseStageList(input.options["hidden-stages"]),
              );
            if (input.options["confirm-stages"] !== undefined)
              patch.confirmStages = confirmStagesSchema.parse(
                parseStageList(input.options["confirm-stages"]),
              );
            if (input.options["hide-merged"] !== undefined)
              patch.hideMerged = input.options["hide-merged"] === "on";
            const collapseOlder = input.options["collapse-older"];
            if (collapseOlder !== undefined) {
              const days = Number(collapseOlder);
              if (
                !/^\d+$/.test(collapseOlder) ||
                days > COLLAPSE_OLDER_THAN_DAYS_MAX
              )
                throw new PluginCliError(
                  `--collapse-older takes a whole number of days from 0 to ${COLLAPSE_OLDER_THAN_DAYS_MAX}.`,
                  { code: "mr_invalid" },
                );
              patch.collapseOlderThanDays = days;
            }
            const display =
              Object.keys(patch).length > 0
                ? await service.setDisplay(patch)
                : (await service.settingsView()).display;
            if (input.options.json) return json({ display });
            return ok(
              [
                `Thread rows: ${display.showOnThreadRows ? "on" : "off"}`,
                `Open comments: ${display.openComments}`,
                `Refresh interval: ${display.refreshIntervalMinutes} minutes`,
                `Hidden pipeline stages: ${display.hiddenStages.length === 0 ? "none" : formatStageList(display.hiddenStages)}`,
                `Collapse merge requests older than: ${display.collapseOlderThanDays === 0 ? "off" : `${display.collapseOlderThanDays} days`}`,
                `Hide merged: ${display.hideMerged ? "on" : "off"}`,
                `Confirm runs in stages: ${display.confirmStages.length === 0 ? "none" : formatStageList(display.confirmStages)}`,
              ].join("\n"),
            );
          });
        },
      }),
    },
  });
}
