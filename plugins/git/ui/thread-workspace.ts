import { useCallback, useMemo } from "react";
import {
  experimental_useRpcQuery as useRpcQuery,
  internal_DO_NOT_USE_selectThreadDiff as selectThreadDiff,
  internal_DO_NOT_USE_useThreadDiffSelection as useThreadDiffSelection,
} from "@pult/plugin-sdk/app";
import { gitRpcContract } from "../rpc-contract.js";
import type { ThreadRepository } from "../contract.js";
import { useGitStatus } from "./queries.js";
import { rememberRepositoryHosts } from "./file-target.js";
import { useThreadMergeRequests } from "./merge-requests.js";

const EMPTY_REPOSITORIES: readonly ThreadRepository[] = [];

export function selectThreadRepository(
  repositories: readonly ThreadRepository[],
  pickedPath: string | null,
): ThreadRepository | null {
  return (
    repositories.find((repository) => repository.path === pickedPath) ??
    repositories[0] ??
    null
  );
}

export function defaultRepositoryPath(
  repositories: readonly ThreadRepository[],
  mergeRequests: readonly { key: string; repositoryPath: string | null }[],
  mergeRequestKey: string | null,
): string | null {
  const known = (path: string | null) =>
    path !== null &&
    repositories.some((repository) => repository.path === path);
  const selected = mergeRequests.find((entry) => entry.key === mergeRequestKey);
  if (selected !== undefined && known(selected.repositoryPath))
    return selected.repositoryPath;
  const freshestChild = repositories.find(
    (repository) => repository.origin.kind === "child",
  );
  if (freshestChild !== undefined) return freshestChild.path;
  return (
    mergeRequests.find((entry) => known(entry.repositoryPath))
      ?.repositoryPath ?? null
  );
}

export type ThreadGitWorkspace =
  | { kind: "none"; workspaceId: null }
  | { kind: "pending"; workspaceId: null }
  | { kind: "environment"; workspaceId: string }
  | {
      kind: "repository";
      workspaceId: string;
      repository: ThreadRepository;
      repositories: readonly ThreadRepository[];
      pick(path: string): void;
    };

export function useThreadRepositories(threadId: string, enabled: boolean) {
  const query = useRpcQuery({
    contract: gitRpcContract,
    method: "threadRepositories",
    input: { threadId },
    enabled,
  });
  const repositories = query.data?.repositories ?? EMPTY_REPOSITORIES;
  rememberRepositoryHosts(repositories);
  return {
    repositories,
    environmentIsGitRepo: query.data?.environmentIsGitRepo ?? null,
    isLoading: enabled && query.data === undefined && query.error === null,
  };
}

export function useThreadGitWorkspace(
  threadId: string,
  environment: { id: string } | null,
  options: { enabled?: boolean; withoutEnvironment?: boolean } = {},
): ThreadGitWorkspace {
  const enabled = options.enabled ?? true;
  const askThread =
    enabled && environment === null && options.withoutEnvironment === true;
  const environmentId = enabled ? (environment?.id ?? null) : null;
  const status = useGitStatus(environmentId);
  const environmentNotGit = status.result?.outcome === "not_applicable";
  const listed = useThreadRepositories(
    threadId,
    enabled && (environmentId !== null || askThread),
  );
  const hasChildEntries = listed.repositories.some(
    (repository) => repository.origin.kind === "child",
  );
  const isRepositoryMode =
    environmentNotGit ||
    hasChildEntries ||
    (askThread && listed.environmentIsGitRepo === false);
  const repositories = isRepositoryMode
    ? listed.repositories
    : EMPTY_REPOSITORIES;
  const isLoading = listed.isLoading;
  const selection = useThreadDiffSelection(threadId);
  const { mergeRequests } = useThreadMergeRequests(threadId, isRepositoryMode);
  const selectedPathKnown =
    selection.repositoryPath !== null &&
    repositories.some(
      (repository) => repository.path === selection.repositoryPath,
    );
  const pickedPath = selectedPathKnown
    ? selection.repositoryPath
    : defaultRepositoryPath(
        repositories,
        mergeRequests,
        selection.mergeRequestKey,
      );
  const pick = useCallback(
    (path: string) =>
      selectThreadDiff(threadId, {
        repositoryPath: path,
        mergeRequestKey: null,
        view: selection.view,
      }),
    [selection.view, threadId],
  );
  return useMemo((): ThreadGitWorkspace => {
    if (!isRepositoryMode) {
      if (askThread && isLoading) return { kind: "pending", workspaceId: null };
      return environmentId === null
        ? { kind: "none", workspaceId: null }
        : { kind: "environment", workspaceId: environmentId };
    }
    const repository = selectThreadRepository(repositories, pickedPath);
    if (repository === null) {
      return isLoading
        ? { kind: "pending", workspaceId: null }
        : { kind: "none", workspaceId: null };
    }
    return {
      kind: "repository",
      workspaceId: repository.id,
      repository,
      repositories,
      pick,
    };
  }, [
    askThread,
    environmentId,
    isLoading,
    isRepositoryMode,
    pick,
    pickedPath,
    repositories,
  ]);
}
