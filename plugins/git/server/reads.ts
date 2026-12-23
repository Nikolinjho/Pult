import {
  experimental_PultHttpError,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import {
  GIT_DIFF_MAX_DIFF_BYTES,
  GIT_DIFF_MAX_FILE_LIST_BYTES,
  gitHostContract,
  type DiffPatchEntry,
  type GitDiffResult,
  type GitFileSideResult,
  type GitFileSideQuery,
  type GitFilesResult,
  type GitReadFreshness,
  type GitStatusResult,
  type WorkspaceDiffTarget,
} from "../contract.js";
import { joinHostPath, type GitBranchOptions } from "@pult/domain";
import { createAsyncTtlMemo } from "@pult/async-cache";
import type { GitWorkspace, GitWorkspaces } from "./workspaces.js";

const READ_CACHE_TTL_MS = 3_000;
const READ_CACHE_MAX_ENTRIES = 1_024;
const HOST_CALL_TIMEOUT_MS = 30_000;

const NOT_APPLICABLE_MESSAGES = {
  status: "Workspace status is not available for non-git environments",
  diff: "Workspace diff is not available for non-git environments",
} as const;

function notApplicable(kind: keyof typeof NOT_APPLICABLE_MESSAGES) {
  return {
    outcome: "not_applicable" as const,
    reason: "non_git_environment" as const,
    message: NOT_APPLICABLE_MESSAGES[kind],
  };
}

const FILE_READ_FAILURE_CODES = ["ENOENT", "invalid_path", "file_too_large"] as const;

function fileReadFailure(error: unknown): {
  code: (typeof FILE_READ_FAILURE_CODES)[number];
  message: string;
} | null {
  if (!(error instanceof experimental_PultHttpError)) return null;
  const code = FILE_READ_FAILURE_CODES.find((known) => known === error.code);
  if (code === undefined) return null;
  const body = error.body;
  const message =
    typeof body === "object" &&
    body !== null &&
    "message" in body &&
    typeof body.message === "string"
      ? body.message
      : error.message;
  return { code, message };
}

const KEY_SEPARATOR = "\u0000";

function createReadMemo<T extends { outcome: string }>() {
  const memo = createAsyncTtlMemo<string, T>({
    ttlMs: (value) => (value.outcome === "available" ? READ_CACHE_TTL_MS : 0),
    maxEntries: READ_CACHE_MAX_ENTRIES,
  });
  return {
    read(
      target: { environmentId: string; hostId: string },
      parts: readonly unknown[],
      cache: ReadCacheUse,
      load: () => Promise<T>,
    ): Promise<T> {
      if (cache === "bypass") return load();
      const key = [
        target.environmentId,
        target.hostId,
        JSON.stringify(parts),
      ].join(KEY_SEPARATOR);
      return memo.run(key, load);
    },
    clear(environmentId: string): void {
      memo.invalidateWhere((key) =>
        key.startsWith(`${environmentId}${KEY_SEPARATOR}`),
      );
    },
    clearHost(hostId: string): void {
      memo.invalidateWhere((key) => key.split(KEY_SEPARATOR)[1] === hostId);
    },
  };
}

export type ReadCacheUse = "shared" | "bypass";

export interface GitReads {
  status(
    environmentId: string,
    mergeBase: { kind: "environment" } | { kind: "explicit"; branch?: string },
    cache: ReadCacheUse,
  ): Promise<GitStatusResult>;
  diff(
    environmentId: string,
    target: WorkspaceDiffTarget,
    limits?: { maxDiffBytes?: number; maxFileListBytes?: number },
  ): Promise<GitDiffResult>;
  files(
    environmentId: string,
    target: WorkspaceDiffTarget,
    ignoreWhitespace: boolean,
    cache: ReadCacheUse,
  ): Promise<GitFilesResult>;
  patches(
    environmentId: string,
    target: WorkspaceDiffTarget,
    ignoreWhitespace: boolean,
    paths: string[],
    cache: ReadCacheUse,
  ): Promise<
    | { outcome: "available"; patches: DiffPatchEntry[] }
    | Exclude<GitFilesResult, { outcome: "available" }>
  >;
  fileSide(
    environmentId: string,
    query: GitFileSideQuery,
  ): Promise<GitFileSideResult>;
  branches(args: {
    environmentId: string;
    query?: string;
    limit: number;
    selectedBranch?: string;
  }): Promise<GitBranchOptions>;
  fetchRemoteBranches(environmentId: string): Promise<{ ok: true }>;
  clearCaches(environmentId: string): void;
  clearHostCaches(hostId: string): void;
}

function createHostClient(pult: PultPluginApi) {
  const host = pult.hosts.experimental_client({ contract: gitHostContract });
  return {
    call<Method extends keyof typeof gitHostContract & string>(
      method: Method,
      input: Parameters<typeof host.call<Method>>[1],
      hostId: string,
    ) {
      return host.call(method, input, {
        hostId,
        timeoutMs: HOST_CALL_TIMEOUT_MS,
      });
    },
  };
}

function resolveFileSideRef(query: GitFileSideQuery): string | null {
  switch (query.target) {
    case "uncommitted":
      return query.side === "old" ? "HEAD" : null;
    case "branch_committed":
      return query.side === "old" ? query.mergeBaseRef : "HEAD";
    case "all":
      return query.side === "old" ? query.mergeBaseRef : null;
    case "commit":
      return query.side === "old" ? `${query.sha}^` : query.sha;
  }
}

export function createGitReads(
  pult: PultPluginApi,
  workspaces: GitWorkspaces,
  freshness: (environmentId: string, shared: boolean) => GitReadFreshness,
): GitReads {
  const host = createHostClient(pult);
  const statusCache = createReadMemo<GitStatusResult>();
  const filesCache = createReadMemo<GitFilesResult>();

  async function requireReady(
    environmentId: string,
  ): Promise<GitWorkspace | null> {
    const workspace = await workspaces.resolve(environmentId);
    return workspace.isGitRepo ? workspace : null;
  }

  return {
    async status(environmentId, mergeBase, cache) {
      const ready = await requireReady(environmentId);
      if (ready === null) return notApplicable("status");
      const mergeBaseBranch =
        mergeBase.kind === "environment"
          ? ready.defaultMergeBaseBranch
          : mergeBase.branch;
      return statusCache.read(
        { environmentId, hostId: ready.hostId },
        [ready.path, mergeBaseBranch ?? null],
        cache,
        async () => {
          const readStatus = (branch: string | undefined) =>
            host.call(
              "status",
              {
                path: ready.path,
                freshness: freshness(environmentId, cache === "shared"),
                ...(branch === undefined ? {} : { mergeBaseBranch: branch }),
              },
              ready.hostId,
            );
          let result = await readStatus(mergeBaseBranch);
          if (
            mergeBase.kind === "environment" &&
            mergeBaseBranch === undefined &&
            result.outcome === "available" &&
            result.value.branch.defaultBranch !== ""
          ) {
            const compared = await readStatus(
              result.value.branch.defaultBranch,
            );
            if (compared.outcome === "available") result = compared;
          }
          return result.outcome === "available"
            ? { outcome: "available", workspace: result.value }
            : result;
        },
      );
    },
    async diff(environmentId, target, limits = {}) {
      const ready = await requireReady(environmentId);
      if (ready === null) return notApplicable("diff");
      const result = await host.call(
        "diff",
        {
          path: ready.path,
          freshness: freshness(environmentId, false),
          target,
          maxDiffBytes: limits.maxDiffBytes ?? GIT_DIFF_MAX_DIFF_BYTES,
          maxFileListBytes:
            limits.maxFileListBytes ?? GIT_DIFF_MAX_FILE_LIST_BYTES,
        },
        ready.hostId,
      );
      return result.outcome === "available"
        ? { outcome: "available", diff: result.value }
        : result;
    },
    async files(environmentId, target, ignoreWhitespace, cache) {
      const ready = await requireReady(environmentId);
      if (ready === null) return notApplicable("diff");
      return filesCache.read(
        { environmentId, hostId: ready.hostId },
        [ready.path, target, ignoreWhitespace],
        cache,
        async () => {
          const result = await host.call(
            "files",
            {
              path: ready.path,
              freshness: freshness(environmentId, cache === "shared"),
              target,
              ignoreWhitespace,
            },
            ready.hostId,
          );
          return result.outcome === "available"
            ? { outcome: "available", ...result.value }
            : result;
        },
      );
    },
    async patches(environmentId, target, ignoreWhitespace, paths, cache) {
      const ready = await requireReady(environmentId);
      if (ready === null) return notApplicable("diff");
      const readFreshness = freshness(environmentId, cache === "shared");
      const patches: DiffPatchEntry[] = [];
      let pending = paths;
      while (pending.length > 0) {
        const result = await host.call(
          "patches",
          {
            path: ready.path,
            freshness: readFreshness,
            target,
            ignoreWhitespace,
            paths: pending,
          },
          ready.hostId,
        );
        if (result.outcome !== "available") return result;
        if (result.value.patches.length === 0) break;
        patches.push(...result.value.patches);
        pending = result.value.deferred;
      }
      return { outcome: "available", patches };
    },
    async fileSide(environmentId, query) {
      const workspace = await workspaces.resolve(environmentId);
      const rootPath = workspace.path;
      const relativePath = query.path.replace(/^\/+/u, "");
      const path =
        relativePath.length === 0 || relativePath.split("/").includes("..")
          ? null
          : joinHostPath({ rootPath, relativePath });
      if (path === null) {
        return {
          outcome: "unavailable",
          code: "invalid_path",
          message: "Invalid path",
        };
      }
      const ref = resolveFileSideRef(query);
      try {
        const file = await pult.sdk.files.read({
          hostId: workspace.hostId,
          path,
          rootPath,
          ...(ref === null ? {} : { ref }),
        });
        return {
          outcome: "available",
          file: {
            path: file.path,
            content: file.content,
            contentEncoding: file.contentEncoding,
            ...(file.mimeType ? { mimeType: file.mimeType } : {}),
            sizeBytes: file.sizeBytes,
          },
        };
      } catch (error) {
        const failure = fileReadFailure(error);
        if (failure === null) throw error;
        return { outcome: "unavailable", ...failure };
      }
    },
    async branches({ environmentId, query, limit, selectedBranch }) {
      const workspace = await workspaces.resolve(environmentId);
      return host.call(
        "branches",
        {
          path: workspace.path,
          limit,
          ...(query === undefined ? {} : { query }),
          ...(selectedBranch === undefined ? {} : { selectedBranch }),
        },
        workspace.hostId,
      );
    },
    async fetchRemoteBranches(environmentId) {
      const workspace = await workspaces.resolve(environmentId);
      return host.call(
        "fetchRemoteBranches",
        { path: workspace.path },
        workspace.hostId,
      );
    },
    clearCaches(environmentId) {
      statusCache.clear(environmentId);
      filesCache.clear(environmentId);
    },
    clearHostCaches(hostId) {
      statusCache.clearHost(hostId);
      filesCache.clearHost(hostId);
    },
  };
}
