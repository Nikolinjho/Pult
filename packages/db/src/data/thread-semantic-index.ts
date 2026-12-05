import { and, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import type { DbConnection } from "../connection.js";
import { threadSemanticChunks, threadSemanticIndexState } from "../schema.js";

export const SEMANTIC_INDEX_SOURCE_KINDS = [
  "user_message",
  "assistant_message",
] as const;
export type SemanticIndexSourceKind =
  (typeof SEMANTIC_INDEX_SOURCE_KINDS)[number];

export interface SemanticIndexCursor {
  updatedAt: number;
  segmentId: string;
}

export const SEMANTIC_INDEX_START_CURSOR: SemanticIndexCursor = {
  updatedAt: 0,
  segmentId: "",
};

export interface SemanticIndexState {
  modelKey: string;
  cursor: SemanticIndexCursor;
  lastError: string | null;
  lastRunAt: number | null;
}

export interface SemanticIndexSegment {
  id: string;
  threadId: string;
  sourceKind: SemanticIndexSourceKind;
  sourceSeq: number;
  text: string;
  createdAt: number;
  updatedAt: number;
}

export interface StoredSemanticChunkVector {
  textHash: string;
  dims: number;
  vector: Buffer;
}

export interface SemanticChunkInput {
  chunkIndex: number;
  text: string;
  textHash: string;
  vector: Buffer;
  dims: number;
}

export interface SemanticSegmentChunks {
  segment: SemanticIndexSegment;
  chunks: readonly SemanticChunkInput[];
}

export interface SemanticIndexProjectProgress {
  projectId: string;
  totalMessages: number;
  indexedMessages: number;
}

export interface SemanticChunkScanFilters {
  modelKey: string;
  dims: number;
  projectIds: readonly string[] | null;
  providerIds: readonly string[] | null;
  since: number | null;
  includeArchived: boolean;
  limit: number;
}

export interface SemanticChunkScanRow {
  threadId: string;
  projectId: string;
  sourceSeq: number;
  text: string;
  vector: Buffer;
  messageAt: number;
  sourceKind: SemanticIndexSourceKind;
}

const sourceKindList = sql.raw(
  SEMANTIC_INDEX_SOURCE_KINDS.map((kind) => `'${kind}'`).join(", "),
);

function isSemanticIndexSourceKind(
  value: string,
): value is SemanticIndexSourceKind {
  return (SEMANTIC_INDEX_SOURCE_KINDS as readonly string[]).includes(value);
}

export function getSemanticIndexState(
  db: DbConnection,
  modelKey: string,
): SemanticIndexState {
  const row = db
    .select()
    .from(threadSemanticIndexState)
    .where(eq(threadSemanticIndexState.modelKey, modelKey))
    .get();
  if (row === undefined) {
    return {
      modelKey,
      cursor: SEMANTIC_INDEX_START_CURSOR,
      lastError: null,
      lastRunAt: null,
    };
  }
  return {
    modelKey,
    cursor: { updatedAt: row.cursorUpdatedAt, segmentId: row.cursorSegmentId },
    lastError: row.lastError,
    lastRunAt: row.lastRunAt,
  };
}

export function listSemanticIndexSegmentBatch(
  db: DbConnection,
  args: { cursor: SemanticIndexCursor; settledBefore: number; limit: number },
): { segments: SemanticIndexSegment[]; cursor: SemanticIndexCursor } {
  const rows = db.all<{
    id: string;
    threadId: string;
    sourceKind: string;
    sourceSeq: number | null;
    text: string;
    createdAt: number;
    updatedAt: number;
  }>(sql`
    SELECT
      id,
      thread_id AS threadId,
      source_kind AS sourceKind,
      source_seq AS sourceSeq,
      text,
      created_at AS createdAt,
      updated_at AS updatedAt
    FROM thread_search_segments
    WHERE (updated_at, id) > (${args.cursor.updatedAt}, ${args.cursor.segmentId})
      AND updated_at < ${args.settledBefore}
    ORDER BY updated_at ASC, id ASC
    LIMIT ${args.limit}
  `);
  const last = rows.at(-1);
  const cursor =
    last === undefined
      ? args.cursor
      : { updatedAt: last.updatedAt, segmentId: last.id };
  const segments: SemanticIndexSegment[] = [];
  for (const row of rows) {
    if (!isSemanticIndexSourceKind(row.sourceKind) || row.sourceSeq === null) {
      continue;
    }
    segments.push({
      id: row.id,
      threadId: row.threadId,
      sourceKind: row.sourceKind,
      sourceSeq: row.sourceSeq,
      text: row.text,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
  return { segments, cursor };
}

export function listStoredSemanticChunkVectors(
  db: DbConnection,
  args: { modelKey: string; segmentIds: readonly string[] },
): StoredSemanticChunkVector[] {
  if (args.segmentIds.length === 0) return [];
  return db
    .select({
      textHash: threadSemanticChunks.textHash,
      dims: threadSemanticChunks.dims,
      vector: threadSemanticChunks.vector,
    })
    .from(threadSemanticChunks)
    .where(
      and(
        inArray(threadSemanticChunks.segmentId, [...args.segmentIds]),
        eq(threadSemanticChunks.modelKey, args.modelKey),
      ),
    )
    .all();
}

export function commitSemanticIndexBatch(
  db: DbConnection,
  args: {
    modelKey: string;
    cursor: SemanticIndexCursor;
    segments: readonly SemanticSegmentChunks[];
    now: number;
  },
): void {
  db.transaction(
    (tx) => {
      const segmentIds = args.segments.map((entry) => entry.segment.id);
      if (segmentIds.length > 0) {
        tx.delete(threadSemanticChunks)
          .where(inArray(threadSemanticChunks.segmentId, segmentIds))
          .run();
      }
      for (const { segment, chunks } of args.segments) {
        const live = tx.get<{ updatedAt: number } | undefined>(
          sql`SELECT updated_at AS updatedAt FROM thread_search_segments WHERE id = ${segment.id}`,
        );
        if (live === undefined) continue;
        for (const chunk of chunks) {
          tx.insert(threadSemanticChunks)
            .values({
              id: `${segment.id}#${chunk.chunkIndex}`,
              segmentId: segment.id,
              threadId: segment.threadId,
              sourceSeq: segment.sourceSeq,
              chunkIndex: chunk.chunkIndex,
              text: chunk.text,
              textHash: chunk.textHash,
              modelKey: args.modelKey,
              dims: chunk.dims,
              vector: chunk.vector,
              messageAt: segment.createdAt,
              createdAt: args.now,
            })
            .run();
        }
      }
      tx.insert(threadSemanticIndexState)
        .values({
          modelKey: args.modelKey,
          cursorUpdatedAt: args.cursor.updatedAt,
          cursorSegmentId: args.cursor.segmentId,
          lastError: null,
          lastRunAt: args.now,
          updatedAt: args.now,
        })
        .onConflictDoUpdate({
          target: threadSemanticIndexState.modelKey,
          set: {
            cursorUpdatedAt: args.cursor.updatedAt,
            cursorSegmentId: args.cursor.segmentId,
            lastError: null,
            lastRunAt: args.now,
            updatedAt: args.now,
          },
        })
        .run();
    },
    { behavior: "immediate" },
  );
}

export function recordSemanticIndexError(
  db: DbConnection,
  args: { modelKey: string; message: string; now: number },
): void {
  db.insert(threadSemanticIndexState)
    .values({
      modelKey: args.modelKey,
      cursorUpdatedAt: SEMANTIC_INDEX_START_CURSOR.updatedAt,
      cursorSegmentId: SEMANTIC_INDEX_START_CURSOR.segmentId,
      lastError: args.message,
      lastRunAt: args.now,
      updatedAt: args.now,
    })
    .onConflictDoUpdate({
      target: threadSemanticIndexState.modelKey,
      set: { lastError: args.message, lastRunAt: args.now, updatedAt: args.now },
    })
    .run();
}

export function deleteOtherModelSemanticChunks(
  db: DbConnection,
  args: { modelKey: string; limit: number },
): number {
  const deleted = db.run(sql`
    DELETE FROM thread_semantic_chunks
    WHERE rowid IN (
      SELECT rowid FROM thread_semantic_chunks
      WHERE model_key <> ${args.modelKey}
      LIMIT ${args.limit}
    )
  `).changes;
  if (deleted < args.limit) {
    db.delete(threadSemanticIndexState)
      .where(ne(threadSemanticIndexState.modelKey, args.modelKey))
      .run();
  }
  return deleted;
}

export function getSemanticIndexProgress(
  db: DbConnection,
  args: { cursor: SemanticIndexCursor },
): SemanticIndexProjectProgress[] {
  return db.all<SemanticIndexProjectProgress>(sql`
    SELECT
      t.project_id AS projectId,
      count(*) AS totalMessages,
      coalesce(sum(
        (segment.updated_at, segment.id) <= (${args.cursor.updatedAt}, ${args.cursor.segmentId})
      ), 0) AS indexedMessages
    FROM thread_search_segments AS segment
    CROSS JOIN threads AS t ON t.id = segment.thread_id
    WHERE segment.source_kind IN (${sourceKindList})
      AND t.deleted_at IS NULL
      AND t.visibility = 'visible'
    GROUP BY t.project_id
    ORDER BY t.project_id ASC
  `);
}

function scanFilters(args: SemanticChunkScanFilters): SQL[] {
  const filters: SQL[] = [
    sql`chunk.model_key = ${args.modelKey}`,
    sql`chunk.dims = ${args.dims}`,
    sql`t.deleted_at IS NULL`,
    sql`t.visibility = 'visible'`,
    sql`NOT EXISTS (SELECT 1 FROM pending_thread_deletions AS pending WHERE pending.thread_id = t.id)`,
    sql`NOT EXISTS (SELECT 1 FROM projects AS p WHERE p.id = t.project_id AND p.deleted_at IS NOT NULL)`,
  ];
  if (!args.includeArchived) filters.push(sql`t.archived_at IS NULL`);
  if (args.since !== null) filters.push(sql`chunk.message_at >= ${args.since}`);
  if (args.projectIds !== null) {
    filters.push(
      args.projectIds.length === 0
        ? sql`0`
        : sql`t.project_id IN (${sql.join(
            args.projectIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
    );
  }
  if (args.providerIds !== null) {
    filters.push(
      args.providerIds.length === 0
        ? sql`0`
        : sql`t.provider_id IN (${sql.join(
            args.providerIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
    );
  }
  return filters;
}

export function scanSemanticChunks(
  db: DbConnection,
  args: SemanticChunkScanFilters,
): SemanticChunkScanRow[] {
  const rows = db.all<{
    threadId: string;
    projectId: string;
    sourceSeq: number;
    text: string;
    vector: Buffer;
    messageAt: number;
    sourceKind: string;
  }>(sql`
    SELECT
      chunk.thread_id AS threadId,
      t.project_id AS projectId,
      chunk.source_seq AS sourceSeq,
      chunk.text AS text,
      chunk.vector AS vector,
      chunk.message_at AS messageAt,
      segment.source_kind AS sourceKind
    FROM thread_semantic_chunks AS chunk
    CROSS JOIN threads AS t ON t.id = chunk.thread_id
    CROSS JOIN thread_search_segments AS segment ON segment.id = chunk.segment_id
    WHERE ${sql.join(scanFilters(args), sql` AND `)}
    ORDER BY chunk.message_at DESC
    LIMIT ${args.limit}
  `);
  return rows.flatMap((row) =>
    isSemanticIndexSourceKind(row.sourceKind)
      ? [{ ...row, sourceKind: row.sourceKind }]
      : [],
  );
}
