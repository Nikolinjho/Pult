import {
  suggestGuardBranchName,
  type GitGuardDecision,
  type GitGuardRequest,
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

export function createCommitGuard(pult: PultPluginApi) {
  return async function decide(
    request: GitGuardRequest,
    signal: AbortSignal | undefined,
  ): Promise<GitGuardDecision> {
    const thread = await pult.sdk.threads.get({ threadId: request.threadId });
    const settings = await pult.sdk.projects.git.settings({
      projectId: thread.projectId,
    });
    if (settings.defaultBranchCommits === "allow") return { decision: "allow" };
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
