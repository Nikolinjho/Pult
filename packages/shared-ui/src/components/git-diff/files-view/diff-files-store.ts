import { useCallback, useSyncExternalStore } from "react";
import type { VirtualItem } from "@tanstack/react-virtual";
import type { GitDiffStats } from "../git-diff-parsing";
import type { DiffFilesViewEntry as DiffFileEntry } from "./types";

export const GIT_DIFF_AUTO_COLLAPSE_FILE_THRESHOLD = 10;

export function summarizeDiffFileEntries(
  files: readonly DiffFileEntry[],
): GitDiffStats {
  let insertions = 0;
  let deletions = 0;
  for (const file of files) {
    insertions += file.additions;
    deletions += file.deletions;
  }
  return { filesCount: files.length, insertions, deletions };
}

export interface DiffFileCardUiState {
  collapsed: boolean;
  viewedRevision: string | null;
}

interface DiffFileCardInitialStateArgs {
  entry: DiffFileEntry;
  fileCount: number;
}

export function resolveDiffFileCardInitialState({
  entry,
  fileCount,
}: DiffFileCardInitialStateArgs): DiffFileCardUiState {
  const collapsed =
    fileCount > GIT_DIFF_AUTO_COLLAPSE_FILE_THRESHOLD ||
    entry.changeKind === "deleted";
  return { collapsed, viewedRevision: null };
}

export function restoreDiffScrollOffset(
  position: { key: VirtualItem["key"]; offset: number } | null,
  measuredSizes: ReadonlyMap<VirtualItem["key"], number>,
  count: number,
  getItemKey: (index: number) => VirtualItem["key"],
  estimateSize: (index: number) => number,
  padding: number,
): number {
  if (!position) return 0;
  let start = padding;
  for (let index = 0; index < count; index++) {
    const key = getItemKey(index);
    if (key === position.key) return Math.max(0, start + position.offset);
    start += measuredSizes.get(key) ?? estimateSize(index);
  }
  return 0;
}

const MAX_DIFF_VIEWS = 64;

export function createDiffStateStore<T>(initial: T) {
  const values = new Map<string, T>();
  const listeners = new Set<() => void>();

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function read(identity: string): T {
    return values.get(identity) ?? initial;
  }

  function write(identity: string, value: T) {
    values.delete(identity);
    if (!Object.is(value, initial)) values.set(identity, value);
    if (values.size > MAX_DIFF_VIEWS) {
      const oldest = values.keys().next();
      if (!oldest.done) values.delete(oldest.value);
    }
    for (const listener of listeners) listener();
  }

  return { subscribe, read, write };
}

export function useDiffState<T>(
  store: ReturnType<typeof createDiffStateStore<T>>,
  identity: string,
) {
  const value = useSyncExternalStore(store.subscribe, () =>
    store.read(identity),
  );
  const setValue = useCallback(
    (next: T) => store.write(identity, next),
    [identity, store],
  );
  return [value, setValue] as const;
}

const cardStates = createDiffStateStore<
  ReadonlyMap<string, DiffFileCardUiState>
>(new Map());

export function readDiffFileCardState(
  diffIdentity: string,
  path: string,
): DiffFileCardUiState | null {
  return cardStates.read(diffIdentity).get(path) ?? null;
}

export function writeDiffFileCardStates(
  diffIdentity: string,
  updates: readonly (readonly [path: string, state: DiffFileCardUiState])[],
): void {
  if (updates.length === 0) return;
  const states = new Map(cardStates.read(diffIdentity));
  for (const [path, state] of updates) {
    states.set(path, state);
  }
  cardStates.write(diffIdentity, states);
}

export function useDiffFileCardStates(
  diffIdentity: string,
): ReadonlyMap<string, DiffFileCardUiState> {
  return useSyncExternalStore(cardStates.subscribe, () =>
    cardStates.read(diffIdentity),
  );
}

export function resolveCardCollapsed(
  storedState: DiffFileCardUiState | null,
  entry: DiffFileEntry,
  fileCount: number,
): boolean {
  return (
    storedState?.collapsed ??
    resolveDiffFileCardInitialState({ entry, fileCount }).collapsed
  );
}

export function useSetDiffFilesCollapsed(
  diffIdentity: string,
  files: readonly DiffFileEntry[],
) {
  return useCallback(
    (collapsed: boolean) => {
      const updates: [string, DiffFileCardUiState][] = [];
      for (const entry of files) {
        const current =
          readDiffFileCardState(diffIdentity, entry.path) ??
          resolveDiffFileCardInitialState({ entry, fileCount: files.length });
        if (current.collapsed !== collapsed) {
          updates.push([entry.path, { ...current, collapsed }]);
        }
      }
      writeDiffFileCardStates(diffIdentity, updates);
    },
    [diffIdentity, files],
  );
}

export const DIFF_CARD_HEADER_HEIGHT_PX = 33;
const DIFF_CARD_LINE_HEIGHT_PX = 18;
const DIFF_CARD_BODY_PADDING_PX = 17;
const DIFF_CARD_NOTICE_HEIGHT_PX = 41;

export function estimateCardBodyHeight(entry: DiffFileEntry): number {
  if (entry.loadMode !== "auto") {
    return DIFF_CARD_NOTICE_HEIGHT_PX;
  }
  const changedLines = entry.additions + entry.deletions;
  if (changedLines === 0) {
    return 0;
  }
  return DIFF_CARD_BODY_PADDING_PX + changedLines * DIFF_CARD_LINE_HEIGHT_PX;
}

interface EstimateCardHeightArgs {
  entry: DiffFileEntry;
  collapsed: boolean;
}

export function estimateCardHeight({
  entry,
  collapsed,
}: EstimateCardHeightArgs): number {
  if (collapsed) {
    return DIFF_CARD_HEADER_HEIGHT_PX;
  }
  return DIFF_CARD_HEADER_HEIGHT_PX + estimateCardBodyHeight(entry);
}
