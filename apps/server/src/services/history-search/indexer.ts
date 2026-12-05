import {
  commitSemanticIndexBatch,
  deleteOtherModelSemanticChunks,
  getSemanticIndexState,
  listSemanticIndexSegmentBatch,
  listStoredSemanticChunkVectors,
  recordSemanticIndexError,
  type SemanticChunkInput,
  type SemanticIndexCursor,
} from "@pult/db";
import type { LoggedWorkSessionDeps } from "../../types.js";
import { chunkMessageText } from "./chunking.js";
import {
  embedWithService,
  resolveEmbeddingService,
  vectorToBuffer,
} from "./embeddings.js";

export const INDEX_SEGMENT_BATCH = 64;
export const INDEX_SETTLE_MS = 2_000;
export const INDEX_STALE_MODEL_DELETE_BATCH = 2_000;
const INDEX_IDLE_DELAY_MS = 15_000;
const INDEX_BUSY_DELAY_MS = 250;
const INDEX_FAILURE_DELAY_MS = 60_000;

type IndexerDeps = Pick<
  LoggedWorkSessionDeps,
  "aiServices" | "db" | "logger"
>;

export type SemanticIndexRun =
  | { kind: "off" | "unavailable"; message: string }
  | { kind: "idle" }
  | { kind: "indexed"; segments: number; embedded: number }
  | { kind: "failed"; message: string };

function sameCursor(left: SemanticIndexCursor, right: SemanticIndexCursor) {
  return (
    left.updatedAt === right.updatedAt && left.segmentId === right.segmentId
  );
}

export async function runSemanticIndexBatch(
  deps: IndexerDeps,
  args: { now: number; signal?: AbortSignal },
): Promise<SemanticIndexRun> {
  const resolved = await resolveEmbeddingService(deps);
  if (resolved.kind !== "ready") return resolved;
  const { modelKey, service } = resolved;
  deleteOtherModelSemanticChunks(deps.db, {
    modelKey,
    limit: INDEX_STALE_MODEL_DELETE_BATCH,
  });
  const state = getSemanticIndexState(deps.db, modelKey);
  const batch = listSemanticIndexSegmentBatch(deps.db, {
    cursor: state.cursor,
    settledBefore: args.now - INDEX_SETTLE_MS,
    limit: INDEX_SEGMENT_BATCH,
  });
  if (sameCursor(batch.cursor, state.cursor)) return { kind: "idle" };

  const chunked = batch.segments.map((segment) => ({
    segment,
    chunks: chunkMessageText(segment.text),
  }));
  const stored = new Map(
    listStoredSemanticChunkVectors(deps.db, {
      modelKey,
      segmentIds: batch.segments.map((segment) => segment.id),
    }).map((row) => [row.textHash, row]),
  );
  const missing = new Map<string, string>();
  for (const { chunks } of chunked) {
    for (const chunk of chunks) {
      if (!stored.has(chunk.hash)) missing.set(chunk.hash, chunk.text);
    }
  }
  const embedded = new Map<string, { dims: number; vector: Buffer }>();
  if (missing.size > 0) {
    try {
      const hashes = [...missing.keys()];
      const vectors = await embedWithService(service, [...missing.values()], {
        purpose: "document",
        ...(args.signal === undefined ? {} : { signal: args.signal }),
      });
      vectors.forEach((vector, index) => {
        const hash = hashes[index];
        if (hash !== undefined) {
          embedded.set(hash, {
            dims: vector.length,
            vector: vectorToBuffer(vector),
          });
        }
      });
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message.trim()
          : "Embedding failed";
      recordSemanticIndexError(deps.db, { modelKey, message, now: args.now });
      deps.logger.warn(
        { modelKey, segments: batch.segments.length },
        `History search indexing failed: ${message}`,
      );
      return { kind: "failed", message };
    }
  }
  commitSemanticIndexBatch(deps.db, {
    modelKey,
    cursor: batch.cursor,
    now: args.now,
    segments: chunked.map(({ segment, chunks }) => ({
      segment,
      chunks: chunks.flatMap((chunk): SemanticChunkInput[] => {
        const vector = embedded.get(chunk.hash) ?? stored.get(chunk.hash);
        return vector === undefined
          ? []
          : [
              {
                chunkIndex: chunk.index,
                text: chunk.text,
                textHash: chunk.hash,
                dims: vector.dims,
                vector: vector.vector,
              },
            ];
      }),
    })),
  });
  return {
    kind: "indexed",
    segments: batch.segments.length,
    embedded: embedded.size,
  };
}

export interface SemanticIndexer {
  stop(): void;
}

export function startSemanticIndexer(
  deps: IndexerDeps,
  args: { paused: () => boolean },
): SemanticIndexer {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const controller = new AbortController();

  const schedule = (delayMs: number): void => {
    if (stopped) return;
    timer = setTimeout(() => void tick(), delayMs);
    timer.unref();
  };

  const tick = async (): Promise<void> => {
    timer = null;
    if (stopped) return;
    if (args.paused()) {
      schedule(INDEX_IDLE_DELAY_MS);
      return;
    }
    let delay = INDEX_IDLE_DELAY_MS;
    try {
      const run = await runSemanticIndexBatch(deps, {
        now: Date.now(),
        signal: controller.signal,
      });
      if (run.kind === "indexed") delay = INDEX_BUSY_DELAY_MS;
      if (run.kind === "failed") delay = INDEX_FAILURE_DELAY_MS;
    } catch (error) {
      if (stopped) return;
      deps.logger.error({ err: error }, "History search indexer crashed");
      delay = INDEX_FAILURE_DELAY_MS;
    }
    schedule(delay);
  };

  schedule(INDEX_BUSY_DELAY_MS);
  return {
    stop() {
      stopped = true;
      controller.abort();
      if (timer !== null) clearTimeout(timer);
    },
  };
}
