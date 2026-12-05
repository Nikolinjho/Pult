import type Database from "better-sqlite3";
import { z } from "zod";
import { mergeRequestSchema, type MergeRequest } from "../contract.js";

export type CachedMergeRequest = Omit<MergeRequest, "applicationId">;

export interface CachedRow {
  mergeRequest: CachedMergeRequest;
  discussionsCheckedFor: string | null;
}

export interface MergeRequestChange {
  key: string;
  previous: CachedMergeRequest | null;
  next: CachedMergeRequest | null;
}

export const CACHE_MIGRATIONS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS merge_requests (
     key TEXT PRIMARY KEY,
     source_id TEXT NOT NULL,
     project_path TEXT NOT NULL,
     source_branch TEXT NOT NULL,
     pipeline_status TEXT,
     updated_at TEXT NOT NULL,
     discussions_checked_for TEXT,
     data TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS merge_requests_by_branch
     ON merge_requests (source_id, project_path, source_branch)`,
];

const cachedSchema = z.preprocess(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    !("createdAt" in value) &&
    "updatedAt" in value
      ? { ...value, createdAt: value.updatedAt }
      : value,
  mergeRequestSchema.omit({ applicationId: true }),
);

interface RawRow {
  key: string;
  data: string;
  discussions_checked_for: string | null;
}

export interface MergeRequestCache {
  list(sourceIds: readonly string[]): CachedMergeRequest[];
  projects(
    sourceIds: readonly string[],
  ): { sourceId: string; projectPath: string }[];
  get(key: string): CachedRow | null;
  rowsForSource(sourceId: string): Map<string, CachedRow>;
  withActivePipelines(): CachedMergeRequest[];
  byBranch(
    targets: readonly { sourceId: string; projectPath: string }[],
    branch: string,
  ): CachedMergeRequest[];
  replaceSource(
    sourceId: string,
    rows: readonly CachedRow[],
  ): MergeRequestChange[];
  upsert(rows: readonly CachedRow[]): MergeRequestChange[];
  deleteSource(sourceId: string): MergeRequestChange[];
}

export function createMergeRequestCache(
  db: Database.Database,
): MergeRequestCache {
  function decode(raw: RawRow): CachedRow | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.data);
    } catch {
      return null;
    }
    const result = cachedSchema.safeParse(parsed);
    if (!result.success) return null;
    return {
      mergeRequest: result.data,
      discussionsCheckedFor: raw.discussions_checked_for,
    };
  }

  function decodeAll(rows: RawRow[]): CachedMergeRequest[] {
    return rows.flatMap((row) => {
      const decoded = decode(row);
      return decoded === null ? [] : [decoded.mergeRequest];
    });
  }

  const insert = db.prepare(
    `INSERT INTO merge_requests
       (key, source_id, project_path, source_branch, pipeline_status, updated_at, discussions_checked_for, data)
     VALUES (@key, @sourceId, @projectPath, @sourceBranch, @pipelineStatus, @updatedAt, @discussionsCheckedFor, @data)
     ON CONFLICT(key) DO UPDATE SET
       source_id = excluded.source_id,
       project_path = excluded.project_path,
       source_branch = excluded.source_branch,
       pipeline_status = excluded.pipeline_status,
       updated_at = excluded.updated_at,
       discussions_checked_for = excluded.discussions_checked_for,
       data = excluded.data`,
  );
  const selectOne = db.prepare(
    "SELECT key, data, discussions_checked_for FROM merge_requests WHERE key = ?",
  );
  const selectSource = db.prepare(
    "SELECT key, data, discussions_checked_for FROM merge_requests WHERE source_id = ?",
  );
  const deleteOne = db.prepare("DELETE FROM merge_requests WHERE key = ?");

  function write(row: CachedRow): void {
    const mergeRequest = row.mergeRequest;
    insert.run({
      key: mergeRequest.key,
      sourceId: mergeRequest.sourceId,
      projectPath: mergeRequest.projectPath,
      sourceBranch: mergeRequest.sourceBranch,
      pipelineStatus: mergeRequest.pipeline?.status ?? null,
      updatedAt: mergeRequest.updatedAt,
      discussionsCheckedFor: row.discussionsCheckedFor,
      data: JSON.stringify(mergeRequest),
    });
  }

  function upsertRows(rows: readonly CachedRow[]): MergeRequestChange[] {
    const changes: MergeRequestChange[] = [];
    for (const row of rows) {
      const existing = selectOne.get(row.mergeRequest.key) as
        | RawRow
        | undefined;
      const previous = existing === undefined ? null : decode(existing);
      const data = JSON.stringify(row.mergeRequest);
      if (
        existing !== undefined &&
        existing.data === data &&
        existing.discussions_checked_for === row.discussionsCheckedFor
      )
        continue;
      write(row);
      if (existing === undefined || existing.data !== data)
        changes.push({
          key: row.mergeRequest.key,
          previous: previous?.mergeRequest ?? null,
          next: row.mergeRequest,
        });
    }
    return changes;
  }

  return {
    list(sourceIds) {
      if (sourceIds.length === 0) return [];
      const placeholders = sourceIds.map(() => "?").join(", ");
      return decodeAll(
        db
          .prepare(
            `SELECT key, data, discussions_checked_for FROM merge_requests
             WHERE source_id IN (${placeholders})
             ORDER BY updated_at DESC`,
          )
          .all(...sourceIds) as RawRow[],
      );
    },
    projects(sourceIds) {
      if (sourceIds.length === 0) return [];
      const placeholders = sourceIds.map(() => "?").join(", ");
      return (
        db
          .prepare(
            `SELECT DISTINCT source_id, project_path FROM merge_requests
             WHERE source_id IN (${placeholders})
             ORDER BY project_path`,
          )
          .all(...sourceIds) as { source_id: string; project_path: string }[]
      ).map((row) => ({
        sourceId: row.source_id,
        projectPath: row.project_path,
      }));
    },
    get(key) {
      const raw = selectOne.get(key) as RawRow | undefined;
      return raw === undefined ? null : decode(raw);
    },
    rowsForSource(sourceId) {
      const rows = new Map<string, CachedRow>();
      for (const raw of selectSource.all(sourceId) as RawRow[]) {
        const decoded = decode(raw);
        if (decoded !== null) rows.set(raw.key, decoded);
      }
      return rows;
    },
    withActivePipelines() {
      return decodeAll(
        db
          .prepare(
            `SELECT key, data, discussions_checked_for FROM merge_requests
             WHERE pipeline_status IN ('running', 'pending')`,
          )
          .all() as RawRow[],
      );
    },
    byBranch(targets, branch) {
      if (targets.length === 0) return [];
      const clauses = targets
        .map(() => "(source_id = ? AND project_path = ?)")
        .join(" OR ");
      const params = targets.flatMap((target) => [
        target.sourceId,
        target.projectPath,
      ]);
      return decodeAll(
        db
          .prepare(
            `SELECT key, data, discussions_checked_for FROM merge_requests
             WHERE source_branch = ? AND (${clauses})
             ORDER BY updated_at DESC`,
          )
          .all(branch, ...params) as RawRow[],
      );
    },
    replaceSource(sourceId, rows) {
      return db.transaction(() => {
        const keep = new Set(rows.map((row) => row.mergeRequest.key));
        const changes: MergeRequestChange[] = [];
        for (const raw of selectSource.all(sourceId) as RawRow[]) {
          if (keep.has(raw.key)) continue;
          deleteOne.run(raw.key);
          changes.push({
            key: raw.key,
            previous: decode(raw)?.mergeRequest ?? null,
            next: null,
          });
        }
        changes.push(...upsertRows(rows));
        return changes;
      })();
    },
    upsert(rows) {
      return db.transaction(() => upsertRows(rows))();
    },
    deleteSource(sourceId) {
      return db.transaction(() => {
        const changes: MergeRequestChange[] = [];
        for (const raw of selectSource.all(sourceId) as RawRow[]) {
          deleteOne.run(raw.key);
          changes.push({
            key: raw.key,
            previous: decode(raw)?.mergeRequest ?? null,
            next: null,
          });
        }
        return changes;
      })();
    },
  };
}
