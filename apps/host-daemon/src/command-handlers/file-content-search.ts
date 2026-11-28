import { isUtf8 } from "node:buffer";
import path from "node:path";
import type { HostPathEntry } from "@pult/host-daemon-contract";
import { readFileChunkForTransport } from "./file-read.js";

const MAX_SEARCHABLE_BYTES = 2 * 1024 * 1024;
const READ_BATCH_SIZE = 12;

type Candidate = Pick<HostPathEntry, "kind" | "path" | "name">;

async function findInFile(root: string, candidate: Candidate, query: string) {
  const file = await readFileChunkForTransport({
    rootPath: root,
    resultPath: candidate.path,
    resolvedPath: path.join(root, candidate.path),
    followRootSymlink: false,
    offset: 0,
    length: MAX_SEARCHABLE_BYTES,
    revision: null,
  }).catch(() => null);
  if (
    file === null ||
    file.sizeBytes > MAX_SEARCHABLE_BYTES ||
    !isUtf8(file.content) ||
    file.content.includes(0)
  ) {
    return null;
  }

  const text = file.content.toString("utf8");
  if (!text.toLowerCase().includes(query)) return null;
  let lineNumber = 0;
  for (const line of text.split("\n")) {
    lineNumber += 1;
    const index = line.toLowerCase().indexOf(query);
    if (index === -1) continue;
    const start = Math.max(0, index - 36);
    const end = index + query.length + 60;
    const excerpt = [
      start > 0 ? "…" : "",
      line.slice(start, end).trim(),
      end < line.length ? "…" : "",
    ].join("");
    return {
      ...candidate,
      score: 0,
      positions: [],
      contentMatch: { lineNumber, excerpt },
    };
  }
  return null;
}

export async function searchFileContents({
  root,
  candidates,
  query,
  limit,
  signal,
}: {
  root: string;
  candidates: readonly Candidate[];
  query: string;
  limit: number;
  signal: AbortSignal;
}): Promise<{ paths: HostPathEntry[]; truncated: boolean }> {
  const paths: HostPathEntry[] = [];
  const needle = query.trim().toLowerCase();
  if (!needle) return { paths, truncated: false };
  for (let index = 0; index < candidates.length; index += READ_BATCH_SIZE) {
    signal.throwIfAborted();
    const batch = await Promise.all(
      candidates
        .slice(index, index + READ_BATCH_SIZE)
        .map((entry) => findInFile(root, entry, needle)),
    );
    signal.throwIfAborted();
    for (const result of batch) {
      if (result === null) continue;
      if (paths.length === limit) return { paths, truncated: true };
      paths.push(result);
    }
  }
  return { paths, truncated: false };
}
