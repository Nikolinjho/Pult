import path from "node:path";
import {
  DEFAULT_PROJECT_GIT_SETTINGS,
  suggestGuardBranchName,
  type GitGuardDecision,
  type GitGuardRequest,
  type ProjectGitSettings,
} from "@pult/domain";
import type { PultPluginApi } from "@pult/plugin-sdk";
import {
  COMMIT_GUARD_RENDERER_ID,
  commitGuardResponseSchema,
  type CommitGuardPayload,
} from "../commit-guard-contract.js";

export const COMMIT_GUARD_TIMEOUT_MS = 30 * 60 * 1000;

const OPERATION_VERB: Record<GitGuardRequest["operation"], string> = {
  commit: "commit to",
  merge: "merge into",
  push: "push to",
};

export function commitGuardTitle(request: GitGuardRequest): string {
  return `The agent wants to ${OPERATION_VERB[request.operation]} ${request.defaultBranch}`;
}

export function repositoryName(worktreePaths: readonly string[]): string {
  const [mainWorktree] = worktreePaths;
  return mainWorktree === undefined ? "" : path.posix.basename(mainWorktree);
}

interface GuardedRepository {
  projectName: string | null;
  settings: ProjectGitSettings;
}

async function resolveGuardedRepository(
  pult: PultPluginApi,
  environmentId: string | null,
  request: GitGuardRequest,
  signal: AbortSignal | undefined,
): Promise<GuardedRepository> {
  if (environmentId === null) {
    return { projectName: null, settings: DEFAULT_PROJECT_GIT_SETTINGS };
  }
  const environment = await pult.sdk.environments.get({
    environmentId,
    ...(signal === undefined ? {} : { signal }),
  });
  const { project } = await pult.sdk.projects.git.resolveRepository({
    hostId: environment.hostId,
    worktreePaths: request.worktreePaths,
    ...(signal === undefined ? {} : { signal }),
  });
  if (project === null) {
    return { projectName: null, settings: DEFAULT_PROJECT_GIT_SETTINGS };
  }
  const settings = await pult.sdk.projects.git.settings({
    projectId: project.id,
    ...(signal === undefined ? {} : { signal }),
  });
  return { projectName: project.name, settings };
}

export function createCommitGuard(pult: PultPluginApi) {
  return async function decide(
    request: GitGuardRequest,
    signal: AbortSignal | undefined,
  ): Promise<GitGuardDecision> {
    const thread = await pult.sdk.threads.get({ threadId: request.threadId });
    const { projectName, settings } = await resolveGuardedRepository(
      pult,
      thread.environmentId,
      request,
      signal,
    );
    if (settings.defaultBranchCommits === "allow") return { decision: "allow" };
    if (projectName === null && request.temporary) return { decision: "allow" };
    const branchName = suggestGuardBranchName({
      pattern: settings.branchNamePattern,
      subject: request.subject,
      fallbackTitle: thread.title,
    });
    if (settings.defaultBranchCommits === "branch") {
      return { decision: "branch", branchName };
    }

    const payload: CommitGuardPayload = {
      operation: request.operation,
      command: request.command,
      defaultBranch: request.defaultBranch,
      branchName,
      repositoryName: repositoryName(request.worktreePaths),
      projectName,
    };
    const result = await pult.ui.requestInput(
      {
        threadId: request.threadId,
        rendererId: COMMIT_GUARD_RENDERER_ID,
        title: commitGuardTitle(request),
        payload,
        timeoutMs: COMMIT_GUARD_TIMEOUT_MS,
        presentation: {
          label: {
            pending: `Waiting to ${OPERATION_VERB[request.operation]} ${request.defaultBranch}`,
            completed: `Checked ${request.operation} to ${request.defaultBranch}`,
          },
          icon: { glyph: "GitBranch" },
        },
        describeSubmission(value) {
          const parsed = commitGuardResponseSchema.safeParse(value);
          if (!parsed.success) return {};
          switch (parsed.data.choice) {
            case "branch":
              return { title: `Created branch ${branchName}` };
            case "allow":
              return {
                title: `Allowed ${request.operation} to ${request.defaultBranch}`,
              };
            case "cancel":
              return { title: `Canceled ${request.operation}` };
          }
        },
      },
      signal === undefined ? undefined : { signal },
    );
    if (result.outcome === "cancelled") {
      return {
        decision: "cancel",
        reason:
          result.reason === "timeout"
            ? `No answer about the ${request.operation} to ${request.defaultBranch}; nothing was run.`
            : `The ${request.operation} to ${request.defaultBranch} was not confirmed (${result.reason}); nothing was run.`,
      };
    }
    const parsed = commitGuardResponseSchema.safeParse(result.value);
    if (!parsed.success) {
      return {
        decision: "cancel",
        reason: "The answer could not be read; nothing was run.",
      };
    }
    switch (parsed.data.choice) {
      case "branch":
        return { decision: "branch", branchName };
      case "allow":
        return { decision: "allow" };
      case "cancel":
        return {
          decision: "cancel",
          reason: `The user canceled the ${request.operation} to ${request.defaultBranch}. The changes are still in the working tree.`,
        };
    }
  };
}
