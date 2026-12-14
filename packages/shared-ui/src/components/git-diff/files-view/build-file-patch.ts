import type { GitDiffFileChangeKind } from "../git-diff-parsing";

export interface FilePatchSource {
  path: string;
  previousPath: string | null;
  changeKind: GitDiffFileChangeKind;
  hunks: string;
}

export function buildFilePatch({
  path,
  previousPath,
  changeKind,
  hunks,
}: FilePatchSource): string {
  if (hunks.startsWith("diff --git")) return hunks;
  const oldPath = previousPath ?? path;
  const lines = [`diff --git a/${oldPath} b/${path}`];
  if (changeKind === "added") lines.push("new file mode 100644");
  if (changeKind === "deleted") lines.push("deleted file mode 100644");
  if (oldPath !== path)
    lines.push(
      `similarity index ${hunks.length === 0 ? 100 : 50}%`,
      `rename from ${oldPath}`,
      `rename to ${path}`,
    );
  if (hunks.length > 0) {
    lines.push(changeKind === "added" ? "--- /dev/null" : `--- a/${oldPath}`);
    lines.push(changeKind === "deleted" ? "+++ /dev/null" : `+++ b/${path}`);
  }
  const header = `${lines.join("\n")}\n`;
  return hunks.length === 0
    ? header
    : `${header}${hunks.endsWith("\n") ? hunks : `${hunks}\n`}`;
}

export function countPatchLines(hunks: string): {
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;
  for (const line of hunks.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) additions += 1;
    else if (line.startsWith("-")) deletions += 1;
  }
  return { additions, deletions };
}
