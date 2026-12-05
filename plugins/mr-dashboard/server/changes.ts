import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import { experimental_PluginRpcRefusal } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  CHANGED_FILE_PATCH_MAX_CHARS,
  CHANGES_MAX_FILES,
  type ChangedFile,
  type ChangedFileStatus,
  type MergeRequestChanges,
  type ViewedProgress,
} from "../contract.js";
import {
  fetchMergeRequestDiffs,
  fetchSingleMergeRequest,
  type DiffRefs,
  type GitlabMergeRequestDiff,
} from "./gitlab-api.js";
import { parseMergeRequestKey } from "./model.js";
import type { SourceSession } from "./sync.js";

export const REVIEW_MIGRATIONS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS diff_snapshots (
     key TEXT PRIMARY KEY,
     head_sha TEXT,
     files TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS viewed_files (
     key TEXT NOT NULL,
     viewer TEXT NOT NULL,
     path TEXT NOT NULL,
     fingerprint TEXT NOT NULL,
     viewed_at TEXT NOT NULL,
     PRIMARY KEY (key, viewer, path)
   )`,
  `CREATE TABLE IF NOT EXISTS review_guides (
     key TEXT PRIMARY KEY,
     head_sha TEXT NOT NULL,
     data TEXT NOT NULL
   )`,
];

export interface DiffFile {
  path: string;
  oldPath: string;
  status: ChangedFileStatus;
  additions: number;
  deletions: number;
  patch: string;
  tooLarge: boolean;
  fingerprint: string;
}

export interface MergeRequestDiff {
  headSha: string | null;
  refs: DiffRefs | null;
  files: DiffFile[];
  complete: boolean;
}

function statusOf(diff: GitlabMergeRequestDiff): ChangedFileStatus {
  if (diff.new_file === true) return "added";
  if (diff.deleted_file === true) return "deleted";
  if (diff.renamed_file === true) return "renamed";
  return "modified";
}

function countLines(patch: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions += 1;
  }
  return { additions, deletions };
}

export function toDiffFile(
  diff: GitlabMergeRequestDiff,
  headSha: string | null,
): DiffFile {
  const raw = diff.diff ?? "";
  const tooLarge =
    diff.too_large === true ||
    raw.length > CHANGED_FILE_PATCH_MAX_CHARS ||
    (raw.length === 0 && diff.collapsed === true);
  const patch = tooLarge ? "" : raw;
  const fingerprint =
    raw.length === 0 && tooLarge
      ? `large:${headSha ?? "unknown"}`
      : createHash("sha256")
          .update(`${diff.old_path}\0${diff.new_path}\0${raw}`)
          .digest("hex")
          .slice(0, 24);
  return {
    path: diff.new_path,
    oldPath: diff.old_path,
    status: statusOf(diff),
    ...countLines(patch),
    patch,
    tooLarge,
    fingerprint,
  };
}

const snapshotFilesSchema = z.array(
  z.object({ path: z.string().min(1), fingerprint: z.string().min(1) }),
);

interface SnapshotRow {
  files: string;
}

interface MarkRow {
  path: string;
  fingerprint: string;
}

export interface ChangesDependencies {
  db: Database.Database;
  session: (key: string) => Promise<{
    session: SourceSession;
    projectPath: string;
    iid: number;
  }>;
  cachedViewer: (sourceId: string) => Promise<string | null>;
  refuse: (error: unknown) => never;
  onViewedChanged: (key: string) => void;
  now: () => Date;
}

function invalid(message: string): never {
  throw new experimental_PluginRpcRefusal({ code: "invalid", message });
}

export function createChanges(dependencies: ChangesDependencies) {
  const { db } = dependencies;
  const readSnapshot = db.prepare<[string], SnapshotRow>(
    "SELECT files FROM diff_snapshots WHERE key = ?",
  );
  const writeSnapshot = db.prepare<[string, string | null, string, string]>(
    `INSERT INTO diff_snapshots (key, head_sha, files, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       head_sha = excluded.head_sha,
       files = excluded.files,
       updated_at = excluded.updated_at`,
  );
  const readMarks = db.prepare<[string, string], MarkRow>(
    "SELECT path, fingerprint FROM viewed_files WHERE key = ? AND viewer = ?",
  );
  const writeMark = db.prepare<[string, string, string, string, string]>(
    `INSERT INTO viewed_files (key, viewer, path, fingerprint, viewed_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key, viewer, path) DO UPDATE SET
       fingerprint = excluded.fingerprint,
       viewed_at = excluded.viewed_at`,
  );
  const deleteMark = db.prepare<[string, string, string]>(
    "DELETE FROM viewed_files WHERE key = ? AND viewer = ? AND path = ?",
  );

  function snapshotOf(
    key: string,
  ): { path: string; fingerprint: string }[] | null {
    const row = readSnapshot.get(key);
    if (row === undefined) return null;
    try {
      const parsed = snapshotFilesSchema.safeParse(JSON.parse(row.files));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  function marksOf(key: string, viewer: string): Map<string, string> {
    return new Map(
      readMarks.all(key, viewer).map((row) => [row.path, row.fingerprint]),
    );
  }

  function progressFrom(
    files: readonly { path: string; fingerprint: string }[],
    marks: ReadonlyMap<string, string>,
  ): ViewedProgress {
    return {
      viewed: files.filter((file) => marks.get(file.path) === file.fingerprint)
        .length,
      total: files.length,
    };
  }

  async function loadDiff(key: string): Promise<
    MergeRequestDiff & {
      session: SourceSession;
      projectPath: string;
      iid: number;
    }
  > {
    const { session, projectPath, iid } = await dependencies.session(key);
    try {
      const [single, diffs] = await Promise.all([
        fetchSingleMergeRequest(session.client, projectPath, iid),
        fetchMergeRequestDiffs(session.client, projectPath, iid),
      ]);
      const headSha = single.refs?.headSha ?? null;
      const files = diffs.diffs
        .slice(0, CHANGES_MAX_FILES)
        .map((diff) => toDiffFile(diff, headSha));
      writeSnapshot.run(
        key,
        headSha,
        JSON.stringify(
          files.map((file) => ({
            path: file.path,
            fingerprint: file.fingerprint,
          })),
        ),
        dependencies.now().toISOString(),
      );
      return {
        session,
        projectPath,
        iid,
        headSha,
        refs: single.refs,
        files,
        complete: diffs.complete && diffs.diffs.length <= CHANGES_MAX_FILES,
      };
    } catch (error) {
      return dependencies.refuse(error);
    }
  }

  return {
    loadDiff,

    async read(key: string): Promise<MergeRequestChanges> {
      const diff = await loadDiff(key);
      const marks = marksOf(key, diff.session.viewer.username);
      const files: ChangedFile[] = diff.files.map((file) => {
        const mark = marks.get(file.path);
        return {
          ...file,
          viewed: mark === file.fingerprint,
          changedSinceViewed: mark !== undefined && mark !== file.fingerprint,
        };
      });
      return {
        headSha: diff.headSha,
        files,
        complete: diff.complete,
        progress: progressFrom(diff.files, marks),
      };
    },

    async setViewed(
      key: string,
      paths: readonly string[],
      viewed: boolean,
    ): Promise<ViewedProgress> {
      const { session } = await dependencies.session(key);
      const viewer = session.viewer.username;
      let files = snapshotOf(key);
      const known = (list: typeof files) =>
        list !== null &&
        paths.every((path) => list.some((file) => file.path === path));
      if (!known(files)) files = (await loadDiff(key)).files;
      if (files === null || !known(files)) {
        const missing = paths.filter(
          (path) => !(files ?? []).some((file) => file.path === path),
        );
        return invalid(
          `Not a changed file of this merge request: ${missing.join(", ")}`,
        );
      }
      const fingerprints = new Map(
        files.map((file) => [file.path, file.fingerprint]),
      );
      const at = dependencies.now().toISOString();
      db.transaction(() => {
        for (const path of paths) {
          if (viewed)
            writeMark.run(key, viewer, path, fingerprints.get(path)!, at);
          else deleteMark.run(key, viewer, path);
        }
      })();
      dependencies.onViewedChanged(key);
      return progressFrom(files, marksOf(key, viewer));
    },

    async progress(
      keys: readonly string[],
    ): Promise<Record<string, ViewedProgress | null>> {
      const result: Record<string, ViewedProgress | null> = {};
      const viewers = new Map<string, string | null>();
      for (const key of keys) {
        const parsed = parseMergeRequestKey(key);
        const files = parsed === null ? null : snapshotOf(key);
        if (parsed === null || files === null) {
          result[key] = null;
          continue;
        }
        if (!viewers.has(parsed.sourceId))
          viewers.set(
            parsed.sourceId,
            await dependencies.cachedViewer(parsed.sourceId),
          );
        const viewer = viewers.get(parsed.sourceId) ?? null;
        result[key] =
          viewer === null
            ? null
            : progressFrom(files, marksOf(key, viewer));
      }
      return result;
    },
  };
}

export type Changes = ReturnType<typeof createChanges>;
