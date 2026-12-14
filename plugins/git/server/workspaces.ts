import {
  experimental_PultHttpError,
  experimental_PluginRpcRefusal,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import { resolveEnvironmentMergeBaseBranch } from "@pult/domain";
import { parseThreadRepositoryId } from "../thread-repository-id.js";
import type { ThreadRepositories } from "./thread-repositories.js";

export type Environment = Awaited<
  ReturnType<PultPluginApi["sdk"]["environments"]["get"]>
>;

export interface GitWorkspace {
  hostId: string;
  path: string;
  isGitRepo: boolean;
  defaultMergeBaseBranch: string | undefined;
}

export interface GitWorkspaces {
  resolve(workspaceId: string): Promise<GitWorkspace>;
  exists(workspaceId: string): Promise<boolean>;
  requireKnown(workspaceId: string): Promise<void>;
  mergeBaseBranch(workspaceId: string): Promise<string | null>;
  setMergeBaseBranch(workspaceId: string, branch: string | null): Promise<void>;
}

function workspaceUnavailableMessage(environment: Environment): string {
  switch (environment.status) {
    case "creating":
    case "provisioning":
      return "Workspace is still starting.";
    case "error":
      return "Workspace setup failed.";
    case "destroyed":
      return "Workspace no longer exists.";
    case "ready":
      return "Workspace is unavailable.";
  }
}

export function requireWorkspacePath(environment: Environment): string {
  if (environment.status !== "ready" || environment.path === null) {
    throw new experimental_PluginRpcRefusal({
      code: "conflict",
      message: workspaceUnavailableMessage(environment),
    });
  }
  return environment.path;
}

export async function requireGitEnvironment(
  pult: PultPluginApi,
  environmentId: string,
): Promise<Environment> {
  try {
    return await pult.sdk.environments.get({ environmentId });
  } catch (error) {
    if (error instanceof experimental_PultHttpError && error.status === 404) {
      throw new experimental_PluginRpcRefusal({
        code: "not_found",
        message: `Environment not found: ${environmentId}`,
      });
    }
    throw error;
  }
}

function mergeBaseKey(workspaceId: string): string {
  return `repositoryMergeBase:${workspaceId}`;
}

export function createGitWorkspaces(
  pult: PultPluginApi,
  repositories: ThreadRepositories,
): GitWorkspaces {
  async function storedMergeBase(workspaceId: string): Promise<string | null> {
    const stored = await pult.storage.kv.get<unknown>(mergeBaseKey(workspaceId));
    return typeof stored === "string" && stored.length > 0 ? stored : null;
  }

  return {
    async resolve(workspaceId) {
      const repository = parseThreadRepositoryId(workspaceId);
      if (repository !== null) {
        const resolved = await repositories.resolve(
          repository.threadId,
          repository.path,
        );
        return {
          hostId: resolved.hostId,
          path: resolved.path,
          isGitRepo: true,
          defaultMergeBaseBranch:
            (await storedMergeBase(workspaceId)) ?? undefined,
        };
      }
      const environment = await requireGitEnvironment(pult, workspaceId);
      return {
        hostId: environment.hostId,
        path: requireWorkspacePath(environment),
        isGitRepo: environment.isGitRepo,
        defaultMergeBaseBranch: resolveEnvironmentMergeBaseBranch(environment),
      };
    },
    async exists(workspaceId) {
      const repository = parseThreadRepositoryId(workspaceId);
      if (repository !== null) return repositories.exists(repository.threadId);
      try {
        await pult.sdk.environments.get({ environmentId: workspaceId });
        return true;
      } catch (error) {
        if (
          error instanceof experimental_PultHttpError &&
          error.status === 404
        ) {
          return false;
        }
        throw error;
      }
    },
    async requireKnown(workspaceId) {
      const repository = parseThreadRepositoryId(workspaceId);
      if (repository === null) {
        await requireGitEnvironment(pult, workspaceId);
        return;
      }
      await repositories.resolve(repository.threadId, repository.path);
    },
    mergeBaseBranch: storedMergeBase,
    async setMergeBaseBranch(workspaceId, branch) {
      if (branch === null) await pult.storage.kv.delete(mergeBaseKey(workspaceId));
      else await pult.storage.kv.set(mergeBaseKey(workspaceId), branch);
    },
  };
}
