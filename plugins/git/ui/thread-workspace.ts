import { useCallback, useMemo, useSyncExternalStore } from "react";
import { experimental_useRpcQuery as useRpcQuery } from "@pult/plugin-sdk/app";
import { gitRpcContract } from "../rpc-contract.js";
import type { ThreadRepository } from "../contract.js";
import { useGitStatus } from "./queries.js";
import { rememberRepositoryHosts } from "./file-target.js";

const STORAGE_KEY_PREFIX = "pult-git:thread-repository:";
const EMPTY_REPOSITORIES: readonly ThreadRepository[] = [];

const listeners = new Set<() => void>();
const memory = new Map<string, string | null>();

function storageKey(threadId: string): string {
  return `${STORAGE_KEY_PREFIX}${threadId}`;
}

export function readPickedRepositoryPath(threadId: string): string | null {
  if (memory.has(threadId)) return memory.get(threadId) ?? null;
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(storageKey(threadId));
  } catch {
    stored = null;
  }
  memory.set(threadId, stored);
  return stored;
}

export function pickRepositoryPath(threadId: string, path: string): void {
  memory.set(threadId, path);
  try {
    window.localStorage.setItem(storageKey(threadId), path);
  } catch {
    return;
  } finally {
    for (const listener of listeners) listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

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
    environmentNotGit || askThread,
  );
  const isRepositoryMode =
    environmentNotGit || (askThread && listed.environmentIsGitRepo === false);
  const repositories = isRepositoryMode ? listed.repositories : EMPTY_REPOSITORIES;
  const isLoading = listed.isLoading;
  const pickedPath = useSyncExternalStore(
    subscribe,
    () => readPickedRepositoryPath(threadId),
    () => null,
  );
  const pick = useCallback(
    (path: string) => pickRepositoryPath(threadId, path),
    [threadId],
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
