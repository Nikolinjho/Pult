import {
  buildThreadSearchSnippet,
  listThreadSearchQueryTokens,
  listThreadsWithPendingInteractionState,
  scanSemanticChunks,
  searchThreadsWithPendingInteractionState,
  THREAD_SEARCH_LIMIT_PER_GROUP_MAX,
  type ThreadSearchMatch,
  type ThreadSearchResult,
  type ThreadWithPendingInteractionState,
} from "@pult/db";
import type { ThreadSearchSourceKind } from "@pult/domain";
import type {
  ThreadSemanticAvailability,
  ThreadSemanticSearchResponse,
  threadSemanticSearchRequestSchema,
} from "@pult/server-contract";
import type { z } from "zod";
import type { AppDeps } from "../../types.js";
import { toThreadListEntryResponses } from "../threads/thread-runtime-display.js";
import {
  bufferToVector,
  dotProduct,
  embedWithService,
  resolveEmbeddingService,
} from "./embeddings.js";

export const SEMANTIC_SCAN_MAX_CHUNKS = 10_000;
export const SEMANTIC_WEIGHT = 0.75;
export const KEYWORD_WEIGHT = 0.25;
export const SEMANTIC_ONLY_MIN_SCORE = 0.2;
const HIGHLIGHT_TOKEN_MIN_CHARS = 3;
const HIGHLIGHT_STOP_WORDS: ReadonlySet<string> = new Set([
  "the", "and", "for", "with", "did", "does", "was", "were", "are", "you",
  "our", "this", "that", "from", "into", "where", "what", "when", "which",
  "who", "how", "why", "have", "has", "had", "not", "but", "can", "its",
  "about", "there", "then", "than", "them", "they", "your", "all", "any",
]);

export function highlightTokens(query: string): string[] {
  return listThreadSearchQueryTokens(query).filter(
    (token) =>
      token.length >= HIGHLIGHT_TOKEN_MIN_CHARS &&
      !HIGHLIGHT_STOP_WORDS.has(token.toLowerCase()),
  );
}

type SearchRequest = z.output<typeof threadSemanticSearchRequestSchema>;

interface Candidate {
  threadId: string;
  semanticScore: number | null;
  keywordScore: number | null;
  sourceKind: ThreadSearchSourceKind;
  sourceSeq: number | null;
  messageAt: number | null;
  text: string;
  highlightRanges: ThreadSearchMatch["highlightRanges"] | null;
}

interface SemanticPass {
  availability: ThreadSemanticAvailability;
  candidates: Map<string, Candidate>;
  scannedChunks: number;
  scanCapped: boolean;
}

function clampScore(value: number): number {
  return Math.min(1, Math.max(0, value));
}

async function semanticPass(
  deps: AppDeps,
  request: SearchRequest,
  signal: AbortSignal | undefined,
): Promise<SemanticPass> {
  const empty = (availability: ThreadSemanticAvailability): SemanticPass => ({
    availability,
    candidates: new Map(),
    scannedChunks: 0,
    scanCapped: false,
  });
  const resolved = await resolveEmbeddingService(deps);
  if (resolved.kind !== "ready") {
    return empty({ kind: resolved.kind, message: resolved.message });
  }
  let query: Float32Array;
  try {
    const [vector] = await embedWithService(resolved.service, [request.query], {
      purpose: "query",
      ...(signal === undefined ? {} : { signal }),
    });
    if (vector === undefined) throw new Error("No query vector");
    query = vector;
  } catch (error) {
    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message.trim()
        : "Embedding failed";
    deps.logger.warn({}, `History search query embedding failed: ${message}`);
    return empty({ kind: "failed", message });
  }
  const rows = scanSemanticChunks(deps.db, {
    modelKey: resolved.modelKey,
    dims: query.length,
    projectIds: request.projectIds,
    providerIds: request.providerIds,
    since: request.since,
    includeArchived: request.includeArchived,
    limit: SEMANTIC_SCAN_MAX_CHUNKS + 1,
  });
  const scanCapped = rows.length > SEMANTIC_SCAN_MAX_CHUNKS;
  const scanned = scanCapped ? rows.slice(0, SEMANTIC_SCAN_MAX_CHUNKS) : rows;
  const candidates = new Map<string, Candidate>();
  for (const row of scanned) {
    const score = clampScore(dotProduct(query, bufferToVector(row.vector)));
    const current = candidates.get(row.threadId);
    if (current !== undefined && (current.semanticScore ?? 0) >= score) {
      continue;
    }
    candidates.set(row.threadId, {
      threadId: row.threadId,
      semanticScore: score,
      keywordScore: null,
      sourceKind: row.sourceKind,
      sourceSeq: row.sourceSeq,
      messageAt: row.messageAt,
      text: row.text,
      highlightRanges: null,
    });
  }
  return {
    availability: { kind: "ready", serviceName: resolved.service.displayName },
    candidates,
    scannedChunks: scanned.length,
    scanCapped,
  };
}

function keywordThreadAllowed(
  thread: ThreadWithPendingInteractionState,
  request: SearchRequest,
): boolean {
  if (!request.includeArchived && thread.archivedAt !== null) return false;
  if (request.projectIds !== null && !request.projectIds.includes(thread.projectId)) {
    return false;
  }
  if (
    request.providerIds !== null &&
    !request.providerIds.includes(thread.providerId)
  ) {
    return false;
  }
  return request.since === null || thread.updatedAt >= request.since;
}

function keywordPass(deps: AppDeps, request: SearchRequest): ThreadSearchResult[] {
  const groups = searchThreadsWithPendingInteractionState(deps.db, {
    query: request.query,
    limitPerGroup: THREAD_SEARCH_LIMIT_PER_GROUP_MAX,
  });
  return [
    ...groups.active.results,
    ...(request.includeArchived ? groups.archived.results : []),
  ].filter((result) => keywordThreadAllowed(result.thread, request));
}

function bestKeywordMatch(result: ThreadSearchResult): ThreadSearchMatch | null {
  return (
    result.matches.find((match) => match.sourceSeq !== null) ??
    result.matches[0] ??
    null
  );
}

export function combineScores(candidate: {
  semanticScore: number | null;
  keywordScore: number | null;
}, semanticAvailable: boolean): number {
  if (!semanticAvailable) return clampScore(candidate.keywordScore ?? 0);
  return clampScore(
    SEMANTIC_WEIGHT * (candidate.semanticScore ?? 0) +
      KEYWORD_WEIGHT * (candidate.keywordScore ?? 0),
  );
}

export async function searchHistory(
  deps: AppDeps,
  request: SearchRequest,
  signal?: AbortSignal,
): Promise<ThreadSemanticSearchResponse> {
  const startedAt = performance.now();
  const semantic = await semanticPass(deps, request, signal);
  const candidates = semantic.candidates;
  const keyword = keywordPass(deps, request);
  keyword.forEach((result, rank) => {
    const keywordScore = 1 - (0.5 * rank) / Math.max(keyword.length, 1);
    const existing = candidates.get(result.thread.id);
    if (existing !== undefined) {
      existing.keywordScore = keywordScore;
      return;
    }
    const match = bestKeywordMatch(result);
    if (match === null) return;
    candidates.set(result.thread.id, {
      threadId: result.thread.id,
      semanticScore: null,
      keywordScore,
      sourceKind: match.sourceKind,
      sourceSeq: match.sourceSeq,
      messageAt: match.messageAt,
      text: match.text,
      highlightRanges: match.highlightRanges,
    });
  });
  const semanticAvailable = semantic.availability.kind === "ready";
  const ranked = [...candidates.values()]
    .filter(
      (candidate) =>
        candidate.keywordScore !== null ||
        (candidate.semanticScore ?? 0) >= SEMANTIC_ONLY_MIN_SCORE,
    )
    .map((candidate) => ({
      candidate,
      score: combineScores(candidate, semanticAvailable),
    }))
    .sort(
      (left, right) =>
        right.score - left.score ||
        (right.candidate.messageAt ?? 0) - (left.candidate.messageAt ?? 0) ||
        (left.candidate.threadId < right.candidate.threadId ? -1 : 1),
    )
    .slice(0, request.limit);

  const threads = listThreadsWithPendingInteractionState(deps.db, {
    threadIds: ranked.map((entry) => entry.candidate.threadId),
  });
  const entries = new Map(
    toThreadListEntryResponses(deps, { threads }).map((entry) => [
      entry.id,
      entry,
    ]),
  );
  const tokens = highlightTokens(request.query);
  return {
    semantic: semantic.availability,
    results: ranked.flatMap(({ candidate, score }) => {
      const thread = entries.get(candidate.threadId);
      if (thread === undefined) return [];
      const snippet =
        candidate.highlightRanges === null
          ? buildThreadSearchSnippet({ text: candidate.text, tokens })
          : { text: candidate.text, highlightRanges: candidate.highlightRanges };
      return [
        {
          thread,
          sourceKind: candidate.sourceKind,
          sourceSeq: candidate.sourceSeq,
          messageAt: candidate.messageAt,
          snippet,
          score,
          semanticScore: candidate.semanticScore,
          keywordMatch: candidate.keywordScore !== null,
        },
      ];
    }),
    stats: {
      scannedChunks: semantic.scannedChunks,
      scanCapped: semantic.scanCapped,
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
    },
  };
}
