import { useQuery } from "@tanstack/react-query";
import type {
  ThreadSemanticIndexStatusResponse,
  ThreadSemanticSearchResponse,
} from "@pult/server-contract";
import { sdk } from "@/lib/sdk";
import { useDebouncedValue } from "../useDebouncedValue";
import {
  historySearchIndexQueryKey,
  historySearchQueryKey,
  type HistorySearchQueryFilters,
} from "./query-keys";

const HISTORY_SEARCH_DEBOUNCE_MS = 250;
const HISTORY_SEARCH_STALE_TIME_MS = 30_000;
const HISTORY_INDEX_POLL_MS = 5_000;
export const HISTORY_SEARCH_MIN_CHARS = 2;

export function hasHistorySearchableQuery(query: string): boolean {
  return query.replace(/\s/gu, "").length >= HISTORY_SEARCH_MIN_CHARS;
}

export function useHistorySearch(filters: HistorySearchQueryFilters) {
  const debounced = useDebouncedValue(filters, HISTORY_SEARCH_DEBOUNCE_MS);
  const debouncedQuery = debounced.query.trim();
  const searchable = hasHistorySearchableQuery(filters.query);
  const enabled = searchable && filters === debounced;
  const search = useQuery<ThreadSemanticSearchResponse>({
    queryKey: historySearchQueryKey({ ...debounced, query: debouncedQuery }),
    queryFn: ({ signal }) =>
      sdk.threads.experimental_semanticSearch({
        query: debouncedQuery,
        projectIds: debounced.projectIds === null ? null : [...debounced.projectIds],
        providerIds:
          debounced.providerIds === null ? null : [...debounced.providerIds],
        since: debounced.since,
        includeArchived: debounced.includeArchived,
        signal,
      }),
    enabled,
    staleTime: HISTORY_SEARCH_STALE_TIME_MS,
  });
  const isPending =
    searchable && (!enabled || search.isPending || search.fetchStatus !== "idle");
  return {
    data: enabled && !isPending && search.isSuccess ? search.data : undefined,
    debouncedQuery,
    isPending,
    isError: enabled && search.isError,
  };
}

export function useHistorySearchIndex() {
  return useQuery<ThreadSemanticIndexStatusResponse>({
    queryKey: historySearchIndexQueryKey(),
    queryFn: ({ signal }) =>
      sdk.threads.experimental_semanticIndexStatus({ signal }),
    staleTime: HISTORY_INDEX_POLL_MS,
    refetchInterval: (query) => {
      const data = query.state.data;
      return data !== undefined &&
        data.semantic.kind === "ready" &&
        data.indexedMessages < data.totalMessages
        ? HISTORY_INDEX_POLL_MS
        : false;
    },
  });
}
