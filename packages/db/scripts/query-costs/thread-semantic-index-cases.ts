import type { DbConnection } from "../../src/connection.js";
import {
  commitSemanticIndexBatch,
  deleteOtherModelSemanticChunks,
  getSemanticIndexProgress,
  getSemanticIndexState,
  listSemanticIndexSegmentBatch,
  listStoredSemanticChunkVectors,
  recordSemanticIndexError,
  scanSemanticChunks,
  SEMANTIC_INDEX_START_CURSOR,
  type SemanticIndexSegment,
} from "../../src/data/thread-semantic-index.js";
import { upsertThreadSearchSegmentBatch } from "../../src/data/threads.js";
import type { HistoryFixture } from "../../src/history-fixture.js";
import { registerCostGroup, type QueryCostCase } from "./case.js";

const SEMANTIC = "packages/db/src/data/thread-semantic-index.ts";
const MODEL_KEY = "query-costs/embedder";
const DIMS = 256;
const SEED_MESSAGES = 4_000;
const BATCH = 32;

interface SemanticSeed {
  segments: SemanticIndexSegment[];
}

function vectorFor(index: number): Buffer {
  const values = new Float32Array(DIMS);
  for (let dim = 0; dim < DIMS; dim += 1) {
    values[dim] = Math.sin(index * 0.37 + dim * 0.11);
  }
  return Buffer.from(values.buffer);
}

function seedSemanticIndex(
  db: DbConnection,
  fixture: HistoryFixture,
  scale: number,
): SemanticSeed {
  const count = Math.max(BATCH, Math.round(SEED_MESSAGES * scale));
  const now = Date.now();
  const threadIds = [fixture.threadId, ...fixture.neighborThreadIds];
  const inputs = Array.from({ length: count }, (_, index) => ({
    threadId: threadIds[index % threadIds.length] ?? fixture.threadId,
    sourceKind:
      index % 2 === 0
        ? ("user_message" as const)
        : ("assistant_message" as const),
    sourceKey: `semantic:${index}`,
    sourceSeq: 1_000_000 + index,
    text: `Message ${index}: the sticky header overlapped the selected row after scrolling.`,
  }));
  for (let start = 0; start < inputs.length; start += 500) {
    upsertThreadSearchSegmentBatch(db, {
      segments: inputs.slice(start, start + 500),
      updatedAt: now - 60_000,
    });
  }
  const { segments } = listSemanticIndexSegmentBatch(db, {
    cursor: SEMANTIC_INDEX_START_CURSOR,
    settledBefore: now,
    limit: count * 2,
  });
  for (let start = 0; start < segments.length; start += 500) {
    const slice = segments.slice(start, start + 500);
    const last = slice.at(-1);
    if (last === undefined) break;
    commitSemanticIndexBatch(db, {
      modelKey: MODEL_KEY,
      cursor: { updatedAt: last.updatedAt, segmentId: last.id },
      now,
      segments: slice.map((segment, index) => ({
        segment,
        chunks: [
          {
            chunkIndex: 0,
            text: segment.text,
            textHash: `hash-${start + index}`,
            dims: DIMS,
            vector: vectorFor(start + index),
          },
        ],
      })),
    });
  }
  return { segments };
}

const SEMANTIC_CASES: readonly QueryCostCase<SemanticSeed>[] = [
  {
    name: `${SEMANTIC}#getSemanticIndexState`,
    run: (db) => getSemanticIndexState(db, MODEL_KEY),
  },
  {
    name: `${SEMANTIC}#listSemanticIndexSegmentBatch`,
    run: (db) =>
      listSemanticIndexSegmentBatch(db, {
        cursor: SEMANTIC_INDEX_START_CURSOR,
        settledBefore: Date.now(),
        limit: 64,
      }),
  },
  {
    name: `${SEMANTIC}#listStoredSemanticChunkVectors`,
    run: (db, _fixture, seed) =>
      listStoredSemanticChunkVectors(db, {
        modelKey: MODEL_KEY,
        segmentIds: seed.segments.slice(0, 64).map((segment) => segment.id),
      }),
  },
  {
    name: `${SEMANTIC}#commitSemanticIndexBatch`,
    run: (db, _fixture, seed) => {
      const slice = seed.segments.slice(0, BATCH);
      const last = slice.at(-1);
      if (last === undefined) return;
      commitSemanticIndexBatch(db, {
        modelKey: MODEL_KEY,
        cursor: { updatedAt: last.updatedAt, segmentId: last.id },
        now: Date.now(),
        segments: slice.map((segment, index) => ({
          segment,
          chunks: [
            {
              chunkIndex: 0,
              text: segment.text,
              textHash: `hash-${index}`,
              dims: DIMS,
              vector: vectorFor(index),
            },
          ],
        })),
      });
    },
  },
  {
    name: `${SEMANTIC}#recordSemanticIndexError`,
    run: (db) =>
      recordSemanticIndexError(db, {
        modelKey: "query-costs/other",
        message: "Service unavailable",
        now: Date.now(),
      }),
  },
  {
    name: `${SEMANTIC}#deleteOtherModelSemanticChunks`,
    run: (db) =>
      deleteOtherModelSemanticChunks(db, { modelKey: MODEL_KEY, limit: 500 }),
  },
  {
    name: `${SEMANTIC}#getSemanticIndexProgress`,
    reason:
      "Counts every user and assistant message once per status request; it runs when the palette or CLI asks for progress, not per keystroke",
    growsWith: {
      history: "one row per indexed message is counted to report coverage",
    },
    run: (db) =>
      getSemanticIndexProgress(db, {
        cursor: { updatedAt: Date.now(), segmentId: "" },
      }),
  },
  {
    name: `${SEMANTIC}#scanSemanticChunks`,
    reason:
      "Brute-force cosine search reads at most `limit` newest chunks per query",
    growsWith: {
      history:
        "reads every matching chunk until the history reaches the scan cap of 10,000 chunks",
    },
    run: (db) =>
      scanSemanticChunks(db, {
        modelKey: MODEL_KEY,
        dims: DIMS,
        projectIds: null,
        providerIds: null,
        since: null,
        includeArchived: true,
        limit: 10_000,
      }),
  },
];

export const THREAD_SEMANTIC_INDEX_COST_GROUP = registerCostGroup({
  name: "thread-semantic-index",
  seed: seedSemanticIndex,
  cases: SEMANTIC_CASES,
});
