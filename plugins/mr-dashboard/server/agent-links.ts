import { experimental_PluginRpcRefusal } from "@pult/plugin-sdk";
import type {
  AgentRequest,
  AgentResult,
  DiscussionDiff,
  MergeRequest,
  MergeRequestThread,
  MergeRequestThreadLink,
} from "../contract.js";
import {
  discussionPrompt,
  failureExcerpt,
  jobPrompt,
  linePrompt,
  mergeRequestRef,
  startPrompt,
} from "./agent-prompts.js";
import type { MrDashboardService } from "./service.js";

export interface LinkedEnvironment {
  id: string;
  branchName: string | null;
  active: boolean;
}

export interface LinkedThread {
  id: string;
  title: string;
  environmentId: string | null;
  parentThreadId: string | null;
  updatedAt: number;
}

export type GitDiffRead =
  | { outcome: "available"; diff: string; truncated: boolean }
  | { outcome: "unavailable"; message: string };

export interface AgentLinkDependencies {
  listEnvironments: (projectId: string) => Promise<LinkedEnvironment[]>;
  listThreads: (projectId: string) => Promise<LinkedThread[]>;
  sendToThread: (threadId: string, text: string) => Promise<void>;
  spawnThread: (input: {
    projectId: string;
    title: string;
    prompt: string;
  }) => Promise<string>;
  readDiff: (input: {
    environmentId: string;
    mergeBaseBranch: string;
  }) => Promise<GitDiffRead>;
}

const THREAD_TITLE_MAX_CHARS = 120;

function refuse(code: "not_found" | "invalid", message: string): never {
  throw new experimental_PluginRpcRefusal({ code, message });
}

export function splitDiffByFile(diff: string): Map<string, string> {
  const files = new Map<string, string>();
  const sections = diff.split(/^(?=diff --git )/m);
  for (const section of sections) {
    if (!section.startsWith("diff --git ")) continue;
    const plus = section.match(/^\+\+\+ (?:b\/)?(.+)$/m)?.[1];
    const minus = section.match(/^--- (?:a\/)?(.+)$/m)?.[1];
    const header = section.slice(0, section.indexOf("\n"));
    const fromHeader = header.includes(" b/")
      ? header.slice(header.lastIndexOf(" b/") + 3)
      : null;
    const path =
      plus !== undefined && plus !== "/dev/null"
        ? plus
        : minus !== undefined && minus !== "/dev/null"
          ? minus
          : fromHeader;
    if (path !== null && path !== undefined)
      files.set(path.replace(/\t.*$/, ""), section);
  }
  return files;
}

export function createAgentLinks(
  service: MrDashboardService,
  dependencies: AgentLinkDependencies,
) {
  async function mergeRequestFor(key: string): Promise<MergeRequest> {
    return (
      (await service.lookupMergeRequest(key)) ??
      (await service.mergeRequestDetail(key)).mergeRequest
    );
  }

  async function projectIdFor(
    mergeRequest: MergeRequest,
  ): Promise<string | null> {
    if (mergeRequest.applicationId === null) return null;
    const application = (await service.applications()).find(
      (app) => app.id === mergeRequest.applicationId,
    );
    return application?.projectId ?? null;
  }

  async function threadOn(
    projectId: string,
    branch: string,
  ): Promise<MergeRequestThread | null> {
    const environments = await dependencies.listEnvironments(projectId);
    const onBranch = new Set(
      environments
        .filter(
          (environment) =>
            environment.active && environment.branchName === branch,
        )
        .map((environment) => environment.id),
    );
    if (onBranch.size === 0) return null;
    const threads = await dependencies.listThreads(projectId);
    const newest = threads
      .filter(
        (thread): thread is LinkedThread & { environmentId: string } =>
          thread.environmentId !== null && onBranch.has(thread.environmentId),
      )
      .sort(
        (left, right) =>
          Number(left.parentThreadId !== null) -
            Number(right.parentThreadId !== null) ||
          right.updatedAt - left.updatedAt,
      )[0];
    return newest === undefined
      ? null
      : {
          threadId: newest.id,
          title: newest.title,
          environmentId: newest.environmentId,
        };
  }

  async function link(
    mergeRequest: MergeRequest,
  ): Promise<MergeRequestThreadLink> {
    const projectId = await projectIdFor(mergeRequest);
    return {
      projectId,
      thread:
        projectId === null
          ? null
          : await threadOn(projectId, mergeRequest.sourceBranch),
    };
  }

  async function promptFor(
    mergeRequest: MergeRequest,
    request: AgentRequest,
  ): Promise<string> {
    switch (request.kind) {
      case "start":
        return startPrompt(mergeRequest);
      case "discussion": {
        const detail = await service.mergeRequestDetail(mergeRequest.key);
        const discussion =
          detail.discussions.find(
            (entry) => entry.id === request.discussionId,
          ) ??
          refuse(
            "not_found",
            `No unresolved discussion ${request.discussionId} on ${mergeRequestRef(mergeRequest)}.`,
          );
        return discussionPrompt(detail.mergeRequest, discussion);
      }
      case "job": {
        const trace = await service.jobTrace(mergeRequest.key, request.jobId);
        return jobPrompt(
          mergeRequest,
          trace.job,
          failureExcerpt(trace.tail, trace.failedLines),
        );
      }
      case "line":
        return linePrompt(mergeRequest, request);
    }
  }

  return {
    async threadLinks(
      keys: readonly string[],
    ): Promise<Record<string, MergeRequestThreadLink>> {
      const result: Record<string, MergeRequestThreadLink> = {};
      for (const key of keys) {
        const mergeRequest = await service.lookupMergeRequest(key);
        result[key] =
          mergeRequest === null
            ? { thread: null, projectId: null }
            : await link(mergeRequest);
      }
      return result;
    },

    async askAgent(input: {
      key: string;
      threadId: string | null;
      request: AgentRequest;
    }): Promise<AgentResult> {
      const mergeRequest = await mergeRequestFor(input.key);
      const separate =
        input.request.kind === "line" && input.request.newThread === true;
      if (separate && input.threadId !== null)
        refuse("invalid", "Choose either a new thread or an existing thread.");
      if (
        input.request.kind === "line" &&
        input.request.startLine !== undefined &&
        input.request.startLine > input.request.line
      )
        refuse("invalid", "Invalid diff line range.");
      const threadId = separate
        ? null
        : (input.threadId ??
          (await link(mergeRequest)).thread?.threadId ??
          null);
      if (threadId !== null && input.request.kind === "start")
        return { threadId, started: false, sent: false };
      const prompt = await promptFor(mergeRequest, input.request);
      if (threadId !== null) {
        await dependencies.sendToThread(threadId, prompt);
        return { threadId, started: false, sent: true };
      }
      const projectId =
        (await projectIdFor(mergeRequest)) ??
        refuse(
          "invalid",
          `${mergeRequest.projectPath} is not a Pult project, so there is no checkout to start a thread in. Add the project to Pult first.`,
        );
      const started = await dependencies.spawnThread({
        projectId,
        title: `${mergeRequestRef(mergeRequest)}: ${mergeRequest.title}`.slice(
          0,
          THREAD_TITLE_MAX_CHARS,
        ),
        prompt,
      });
      return { threadId: started, started: true, sent: true };
    },

    async discussionDiff(input: {
      key: string;
      environmentId: string;
      path: string;
    }): Promise<DiscussionDiff> {
      const mergeRequest = await mergeRequestFor(input.key);
      const read = await dependencies.readDiff({
        environmentId: input.environmentId,
        mergeBaseBranch: mergeRequest.targetBranch,
      });
      if (read.outcome === "unavailable")
        return { outcome: "unavailable", message: read.message };
      const patch = splitDiffByFile(read.diff).get(input.path);
      if (patch === undefined)
        return read.truncated
          ? {
              outcome: "unavailable",
              message:
                "The environment's diff is too large to find this file in it.",
            }
          : { outcome: "not_changed" };
      return { outcome: "available", path: input.path, patch };
    },
  };
}

export type AgentLinks = ReturnType<typeof createAgentLinks>;
