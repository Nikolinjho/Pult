import type { DiffFilesViewEntry } from "./types";

export function makeDiffFileEntry(
  overrides: Partial<DiffFilesViewEntry> = {},
): DiffFilesViewEntry {
  return {
    path: "src/file.ts",
    previousPath: null,
    changeKind: "modified",
    additions: 0,
    deletions: 0,
    binary: false,
    loadMode: "auto",
    revision: "100644:aaaa:100644:bbbb",
    ...overrides,
  };
}
