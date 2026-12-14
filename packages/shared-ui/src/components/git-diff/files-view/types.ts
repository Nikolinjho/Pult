import type { GitDiffFileChangeKind } from "../git-diff-parsing";

export interface DiffFilesViewEntry {
  path: string;
  previousPath: string | null;
  changeKind: GitDiffFileChangeKind;
  additions: number;
  deletions: number;
  binary: boolean;
  loadMode: "auto" | "on_demand" | "too_large";
  revision: string;
}

export type DiffPatchStatus = "idle" | "loading" | "loaded" | "error";

export interface DiffPatchState {
  status: DiffPatchStatus;
  patch?: string;
  truncated?: boolean;
  error?: string;
}

export interface DiffPatchStates {
  getPatchState(path: string): DiffPatchState;
  loadPath(path: string): void;
  retry(path: string): void;
}
