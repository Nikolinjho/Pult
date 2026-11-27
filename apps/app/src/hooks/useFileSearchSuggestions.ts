import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { resolveHostPath, isHostPathWithin } from "@pult/domain";
import type { ThreadWorkspaceFolder } from "@pult/server-contract";
import { projectPathSuggestionsQueryOptions } from "./queries/project-queries";
import {
  PATH_SUGGESTION_DEBOUNCE_MS,
  usePathSuggestions,
  type PathSuggestion,
  type PathSuggestionSource,
} from "./usePathSuggestions";
import { useDebouncedValue } from "./useDebouncedValue";

interface FilePathSearchMatch {
  contentMatch?: PathSuggestion["contentMatch"];
  entryKind: "file";
  path: string;
  name: string;
  score: number;
  positions: number[];
}

export type FilePathSearchSuggestion = FilePathSearchMatch &
  (
    | { source: PathSuggestionSource }
    | {
        source: "workspace-folder";
        folder: ThreadWorkspaceFolder;
        absolutePath: string;
      }
  );

interface UseFileSearchSuggestionsArgs {
  match?: "content";
  projectId: string | undefined;
  query: string | null;
  limit: number;
  environmentId: string | null;
  hostId?: string | null;
  currentThreadId?: string;
  workspaceFolders?: readonly ThreadWorkspaceFolder[];
  selectedFolderId?: string | null;
}

interface UseFileSearchSuggestionsResult {
  suggestions: FilePathSearchSuggestion[];
  isLoading: boolean;
  fileSearchError: boolean;
  isDebouncing: boolean;
  isUnavailable: boolean;
}

interface FilePathSuggestion extends PathSuggestion {
  entryKind: "file";
}

function isFilePathSuggestion(
  suggestion: PathSuggestion,
): suggestion is FilePathSuggestion {
  return suggestion.entryKind === "file";
}

export function useFileSearchSuggestions(
  args: UseFileSearchSuggestionsArgs,
): UseFileSearchSuggestionsResult {
  const selectedFolderId = args.selectedFolderId ?? null;
  const workspaceFolders = args.workspaceFolders ?? [];
  const folders =
    selectedFolderId === null
      ? workspaceFolders
      : workspaceFolders.filter((folder) => folder.id === selectedFolderId);
  const searchDefaultSources = selectedFolderId === null;
  const pathSuggestions = usePathSuggestions({
    match: args.match,
    projectId: searchDefaultSources ? args.projectId : undefined,
    query: args.query,
    limit: args.limit,
    environmentId: searchDefaultSources ? args.environmentId : null,
    hostId: args.hostId,
    currentThreadId: searchDefaultSources ? args.currentThreadId : undefined,
    includeDirectories: false,
  });
  const query = args.query?.trim() ?? "";
  const debouncedQuery = useDebouncedValue(query, PATH_SUGGESTION_DEBOUNCE_MS);
  const folderSearch = useQueries({
    queries: folders.map((folder) =>
      projectPathSuggestionsQueryOptions({
        match: args.match,
        projectId: folder.projectId,
        hostId: folder.hostId,
        environmentId: null,
        worktreePath: folder.kind === "worktree" ? folder.path : null,
        query: debouncedQuery,
        limit: args.limit,
        includeFiles: true,
        includeDirectories: false,
      }),
    ),
    combine: (queries) => ({
      paths: queries.map((result) => result.data?.paths),
      fetching: queries.some((result) => result.isFetching),
      failed: queries.some((result) => result.isError),
    }),
  });

  const suggestions = useMemo<FilePathSearchSuggestion[]>(() => {
    if (!query || (args.match && query !== debouncedQuery)) return [];
    const defaultMatches =
      pathSuggestions.suggestions.filter(isFilePathSuggestion);
    const folderMatches = folders.flatMap((folder, index) =>
      (folderSearch.paths[index] ?? []).flatMap((entry) => {
        const absolutePath = resolveHostPath({
          rootPath: folder.path,
          path: entry.path,
        });
        if (
          entry.kind !== "file" ||
          absolutePath === null ||
          !isHostPathWithin({
            rootPath: folder.path,
            candidatePath: absolutePath,
          })
        ) {
          return [];
        }
        return [
          {
            ...entry,
            entryKind: "file" as const,
            source: "workspace-folder" as const,
            folder,
            absolutePath,
          },
        ];
      }),
    );
    return [...defaultMatches, ...folderMatches]
      .filter((entry) => !args.match || entry.contentMatch !== undefined)
      .sort((left, right) => right.score - left.score)
      .slice(0, args.limit);
  }, [
    args.match,
    debouncedQuery,
    args.limit,
    folderSearch.paths,
    folders,
    pathSuggestions.suggestions,
    query,
  ]);

  const isDebouncing =
    Boolean(query) &&
    (pathSuggestions.isDebouncing ||
      (folders.length > 0 && query !== debouncedQuery));
  const canSearchDefaultSources =
    searchDefaultSources && Boolean(args.projectId || args.currentThreadId);
  return {
    suggestions,
    isLoading:
      suggestions.length === 0 &&
      (pathSuggestions.isLoading || isDebouncing || folderSearch.fetching),
    fileSearchError:
      pathSuggestions.isError || (Boolean(query) && folderSearch.failed),
    isDebouncing,
    isUnavailable: !canSearchDefaultSources && folders.length === 0,
  };
}
