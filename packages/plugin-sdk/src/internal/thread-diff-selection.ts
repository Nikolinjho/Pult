import type { InternalDoNotUseThreadDiffSelection } from "../app-contract.js";

export interface ThreadDiffSelectionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ThreadDiffSelectionStore {
  get(threadId: string): InternalDoNotUseThreadDiffSelection;
  set(threadId: string, selection: InternalDoNotUseThreadDiffSelection): void;
  subscribe(listener: () => void): () => void;
}

const STORAGE_KEY_PREFIX = "pult:thread-diff-selection:";

export const EMPTY_THREAD_DIFF_SELECTION: InternalDoNotUseThreadDiffSelection =
  Object.freeze({ repositoryPath: null, mergeRequestKey: null, view: "local" });

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function parseThreadDiffSelection(
  raw: string | null,
): InternalDoNotUseThreadDiffSelection {
  if (raw === null) return EMPTY_THREAD_DIFF_SELECTION;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return EMPTY_THREAD_DIFF_SELECTION;
  }
  if (typeof value !== "object" || value === null)
    return EMPTY_THREAD_DIFF_SELECTION;
  const view: unknown = Reflect.get(value, "view");
  return {
    repositoryPath: optionalString(Reflect.get(value, "repositoryPath")),
    mergeRequestKey: optionalString(Reflect.get(value, "mergeRequestKey")),
    view: view === "merge_request" ? "merge_request" : "local",
  };
}

function sameSelection(
  left: InternalDoNotUseThreadDiffSelection,
  right: InternalDoNotUseThreadDiffSelection,
): boolean {
  return (
    left.repositoryPath === right.repositoryPath &&
    left.mergeRequestKey === right.mergeRequestKey &&
    left.view === right.view
  );
}

export function createThreadDiffSelectionStore(
  storage: () => ThreadDiffSelectionStorage | null,
): ThreadDiffSelectionStore {
  const memory = new Map<string, InternalDoNotUseThreadDiffSelection>();
  const listeners = new Set<() => void>();
  function read(threadId: string): InternalDoNotUseThreadDiffSelection {
    try {
      return parseThreadDiffSelection(
        storage()?.getItem(`${STORAGE_KEY_PREFIX}${threadId}`) ?? null,
      );
    } catch {
      return EMPTY_THREAD_DIFF_SELECTION;
    }
  }
  return {
    get(threadId) {
      const known = memory.get(threadId);
      if (known !== undefined) return known;
      const loaded = read(threadId);
      memory.set(threadId, loaded);
      return loaded;
    },
    set(threadId, selection) {
      const next: InternalDoNotUseThreadDiffSelection = {
        repositoryPath: selection.repositoryPath,
        mergeRequestKey: selection.mergeRequestKey,
        view: selection.view,
      };
      const current = memory.get(threadId) ?? read(threadId);
      if (sameSelection(current, next)) return;
      memory.set(threadId, next);
      try {
        storage()?.setItem(
          `${STORAGE_KEY_PREFIX}${threadId}`,
          JSON.stringify(next),
        );
      } catch {
        return;
      } finally {
        for (const listener of listeners) listener();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
