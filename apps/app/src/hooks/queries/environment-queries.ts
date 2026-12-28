import { queryOptions, useQuery } from "@tanstack/react-query";
import type { Environment } from "@pult/domain";
import type { WorkspacePathListResponse } from "@pult/server-contract";
import type {
  EnvironmentFilePreviewSource,
  FilePreview,
} from "@pult/client-core";
import { loadFilePreview } from "@/lib/api";
import { buildEnvironmentFileContentUrl } from "@/lib/file-content-urls";
import { sdk } from "@/lib/sdk";
import { useEnvironmentDetailRealtimeSubscription } from "@/hooks/useRealtimeSubscription";
import { keepNewerByUpdatedAt } from "@/hooks/cache-owners/cache-effect-utils";
import {
  environmentFilePreviewQueryKey,
  environmentPathsQueryKey,
  environmentQueryKey,
  personalWorkspaceFilesQueryKey,
} from "./query-keys";
import { requireEnabledQueryArg, type QueryOptions } from "./query-helpers";
import {
  EXPENSIVE_MANUAL_QUERY_POLICY,
  HEAVY_PAYLOAD_QUERY_POLICY,
  REALTIME_OWNED_MOUNT_BASELINE_QUERY_POLICY,
  TYPEAHEAD_QUERY_POLICY,
} from "./query-policies";

const PERSONAL_WORKSPACE_FILE_LIST_LIMIT = 1000;

interface EnvironmentQueryOptions extends QueryOptions {
  staleTime?: number;
}

function requireEnvironmentId(
  environmentId: string | null | undefined,
  hookName: string,
): string {
  return requireEnabledQueryArg({
    value: environmentId,
    hookName,
    argName: "environmentId",
  });
}

export function useEnvironment(
  environmentId: string | null | undefined,
  options?: EnvironmentQueryOptions,
) {
  const enabled = (options?.enabled ?? true) && Boolean(environmentId);
  useEnvironmentDetailRealtimeSubscription(environmentId, { enabled });

  return useQuery({
    ...environmentQueryOptions(environmentId),
    enabled,
    staleTime: options?.staleTime,
  });
}

export function environmentQueryOptions(
  environmentId: string | null | undefined,
) {
  return queryOptions<Environment>({
    queryKey: environmentQueryKey(environmentId),
    queryFn: async ({ client, queryKey, signal }) => {
      const environment = await sdk.environments.get({
        environmentId: requireEnvironmentId(environmentId, "useEnvironment"),
        signal,
      });
      return keepNewerByUpdatedAt(
        client.getQueryData<Environment>(queryKey),
        environment,
      );
    },
  });
}

export function useEnvironmentFilePreview(
  environmentId: string | null | undefined,
  path: string | null,
  source: EnvironmentFilePreviewSource | null,
  options?: QueryOptions,
) {
  const enabled =
    (options?.enabled ?? true) &&
    Boolean(environmentId) &&
    Boolean(path) &&
    source !== null;
  useEnvironmentDetailRealtimeSubscription(environmentId, { enabled });

  return useQuery<FilePreview>({
    queryKey: environmentFilePreviewQueryKey(environmentId, path, source),
    queryFn: async ({ signal }) => {
      const resolvedPath = requireEnabledQueryArg({
        value: path,
        hookName: "useEnvironmentFilePreview",
        argName: "path",
      });
      const resolvedSource = requireEnabledQueryArg({
        value: source,
        hookName: "useEnvironmentFilePreview",
        argName: "source",
      });
      const resolvedEnvironmentId = requireEnvironmentId(
        environmentId,
        "useEnvironmentFilePreview",
      );
      return loadFilePreview(
        {
          name: resolvedPath.split("/").at(-1),
          path: resolvedPath,
          url: buildEnvironmentFileContentUrl(
            resolvedEnvironmentId,
            resolvedSource,
            resolvedPath,
          ),
        },
        signal,
      );
    },
    enabled,
    ...EXPENSIVE_MANUAL_QUERY_POLICY,
    ...HEAVY_PAYLOAD_QUERY_POLICY,
  });
}

interface UseEnvironmentPathSuggestionsArgs {
  match?: "content";
  environmentId: string | null | undefined;
  query: string | null;
  limit?: number;
  includeFiles: boolean;
  includeDirectories: boolean;
}

export function useEnvironmentPathSuggestions(
  args: UseEnvironmentPathSuggestionsArgs,
) {
  const {
    match,
    environmentId,
    query,
    limit = 8,
    includeFiles,
    includeDirectories,
  } = args;
  const trimmedQuery = query?.trim() ?? "";
  const enabled = Boolean(environmentId) && trimmedQuery.length > 0;
  useEnvironmentDetailRealtimeSubscription(environmentId, { enabled });

  return useQuery<WorkspacePathListResponse>({
    queryKey: [
      ...environmentPathsQueryKey(
        environmentId ?? undefined,
        trimmedQuery,
        limit,
        includeFiles,
        includeDirectories,
      ),
      ...(match ? [match] : []),
    ],
    queryFn: ({ signal }) =>
      sdk.environments.paths({
        ...(match ? { match } : {}),
        environmentId: requireEnvironmentId(
          environmentId,
          "useEnvironmentPathSuggestions",
        ),
        query: trimmedQuery,
        limit: String(limit),
        includeFiles: includeFiles ? "true" : "false",
        includeDirectories: includeDirectories ? "true" : "false",
        signal,
      }),
    enabled,
    ...TYPEAHEAD_QUERY_POLICY,
    placeholderData: match ? undefined : (previousData) => previousData,
  });
}

export function usePersonalWorkspaceFiles(
  environment:
    | Pick<
        Environment,
        "hostId" | "id" | "path" | "status" | "workspaceProvisionType"
      >
    | null
    | undefined,
  options: { enabled: boolean },
) {
  const path =
    environment?.workspaceProvisionType === "personal" &&
    environment.status === "ready"
      ? environment.path
      : null;
  const enabled = options.enabled && path !== null;
  useEnvironmentDetailRealtimeSubscription(environment?.id, { enabled });

  return useQuery({
    queryKey: personalWorkspaceFilesQueryKey(environment?.id),
    queryFn: ({ signal }) =>
      sdk.files.list({
        hostId: environment?.hostId,
        path: requireEnabledQueryArg({
          value: path,
          hookName: "usePersonalWorkspaceFiles",
          argName: "path",
        }),
        includeHidden: false,
        limit: PERSONAL_WORKSPACE_FILE_LIST_LIMIT,
        signal,
      }),
    enabled,
    ...REALTIME_OWNED_MOUNT_BASELINE_QUERY_POLICY,
  });
}
