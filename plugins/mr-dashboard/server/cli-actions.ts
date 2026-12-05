import {
  cliCommand,
  PluginCliError,
  type PluginCliResult,
} from "@pult/plugin-sdk";
import type { AgentRequest } from "../contract.js";
import { formatApprovals } from "../merge-request-view.js";
import type { AgentLinks } from "./agent-links.js";
import type { MrDashboardService } from "./service.js";

export interface CliActionHelpers {
  service: MrDashboardService;
  agentLinks: AgentLinks;
  resolveKey: (
    raw: string,
    options: { app: string | undefined; source: string | undefined },
  ) => Promise<string>;
  guarded: <T>(run: () => Promise<T>) => Promise<T>;
  ok: (stdout: string) => PluginCliResult;
  json: (value: Record<string, unknown>) => PluginCliResult;
  refPositional: {
    name: "ref";
    description: string;
    required: true;
  };
  appOption: { type: "string"; description: string };
  sourceOption: { type: "string"; description: string };
  jsonOption: { type: "boolean"; description: string };
}

const DISCUSSION_POSITIONAL = {
  name: "discussion",
  description: "Discussion id from `pult mr show`",
  required: true,
} as const;

export async function resolveJobId(
  service: MrDashboardService,
  key: string,
  argument: string,
): Promise<number> {
  if (/^\d+$/.test(argument)) return Number(argument);
  const detail = await service.mergeRequestDetail(key);
  const job = detail.jobs.filter((entry) => entry.name === argument).at(-1);
  if (job === undefined)
    throw new PluginCliError(
      `No job named "${argument}" in the head pipeline.`,
      { code: "mr_unknown_job" },
    );
  return job.id;
}

export function createCliActions(helpers: CliActionHelpers) {
  const { service, agentLinks, resolveKey, guarded, ok, json } = helpers;
  const refOptions = {
    app: helpers.appOption,
    source: helpers.sourceOption,
    json: helpers.jsonOption,
  };
  return {
    approve: cliCommand({
      summary: "Approve a merge request (needs a token with api scope)",
      positionals: [helpers.refPositional],
      options: refOptions,
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const approvals = await service.approve(key);
          return input.options.json
            ? json({ key, approvals })
            : ok(`Approved ${key} (${formatApprovals(approvals)}).`);
        });
      },
    }),
    retry: cliCommand({
      summary: "Retry a job of the head pipeline",
      positionals: [
        helpers.refPositional,
        {
          name: "job",
          description: "Job id or job name from `pult mr jobs`",
          required: true,
        },
      ],
      options: refOptions,
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const jobId = await resolveJobId(service, key, input.positionals.job);
          const job = await service.retryJob(key, jobId);
          return input.options.json
            ? json({ key, job })
            : ok(`Retried ${job.name}: job ${job.id} is ${job.status}.`);
        });
      },
    }),
    reply: cliCommand({
      summary: "Reply to an unresolved discussion",
      description:
        "Pass the reply with --body, or read it from stdin with --body-stdin.",
      positionals: [helpers.refPositional, DISCUSSION_POSITIONAL],
      options: {
        ...refOptions,
        body: {
          type: "string",
          stdin: true,
          description: "Reply text (Markdown)",
        },
      },
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const body = input.options.body ?? "";
          if (body.trim().length === 0)
            throw new PluginCliError("The reply is empty.", {
              code: "mr_invalid",
            });
          const note = await service.reply(
            key,
            input.positionals.discussion,
            body,
          );
          return input.options.json
            ? json({ key, ...note })
            : ok(`Replied: ${note.noteWebUrl}`);
        });
      },
    }),
    resolve: cliCommand({
      summary: "Resolve a discussion, or reopen it with --reopen",
      positionals: [helpers.refPositional, DISCUSSION_POSITIONAL],
      options: {
        ...refOptions,
        reopen: { type: "boolean", description: "Mark it unresolved again" },
      },
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const resolved = input.options.reopen !== true;
          await service.resolve(key, input.positionals.discussion, resolved);
          return input.options.json
            ? json({
                key,
                discussionId: input.positionals.discussion,
                resolved,
              })
            : ok(
                `${resolved ? "Resolved" : "Reopened"} discussion ${input.positionals.discussion}.`,
              );
        });
      },
    }),
    "linked-thread": cliCommand({
      summary:
        "Show the thread whose environment is on a merge request's source branch",
      description:
        "The newest unarchived thread of the application's Pult project whose environment is checked out on the merge request's source branch.",
      positionals: [helpers.refPositional],
      options: refOptions,
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const link = (await agentLinks.threadLinks([key]))[key] ?? {
            thread: null,
            projectId: null,
          };
          if (input.options.json) return json({ key, ...link });
          if (link.thread !== null)
            return ok(
              `${link.thread.threadId}\t${link.thread.title}\tenvironment ${link.thread.environmentId}`,
            );
          return ok(
            link.projectId === null
              ? "No Pult project for this application."
              : "No thread is on the source branch. Start one with `pult mr ask <ref>`.",
          );
        });
      },
    }),
    ask: cliCommand({
      summary:
        "Send the merge request, a review comment or a failed job to an agent",
      description:
        "Without --discussion or --job, starts a thread that works on (or reviews) the merge request, unless one is already on its source branch. --discussion sends the comment with its file and line; --job sends a failure excerpt. Uses --thread, else the matching thread, else starts one in the application's project.",
      positionals: [helpers.refPositional],
      options: {
        ...refOptions,
        discussion: {
          type: "string",
          description: "Discussion id from `pult mr show`",
        },
        job: {
          type: "string",
          description: "Job id or name from `pult mr jobs`",
        },
        thread: {
          type: "string",
          description: "Thread that receives the message",
        },
      },
      constraints: [{ kind: "at-most-one", options: ["discussion", "job"] }],
      async run(input) {
        return guarded(async () => {
          const key = await resolveKey(input.positionals.ref, input.options);
          const request: AgentRequest =
            input.options.discussion !== undefined
              ? { kind: "discussion", discussionId: input.options.discussion }
              : input.options.job !== undefined
                ? {
                    kind: "job",
                    jobId: await resolveJobId(service, key, input.options.job),
                  }
                : { kind: "start" };
          const result = await agentLinks.askAgent({
            key,
            threadId: input.options.thread ?? null,
            request,
          });
          if (input.options.json) return json({ key, ...result });
          return ok(
            result.started
              ? `Started thread ${result.threadId}.`
              : result.sent
                ? `Sent to thread ${result.threadId}.`
                : `Thread ${result.threadId} is already on the source branch.`,
          );
        });
      },
    }),
  };
}
