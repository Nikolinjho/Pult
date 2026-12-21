import type { ExperimentalDiffLineCommentRequest } from "@pult/plugin-sdk";
import { useCallback, useSyncExternalStore } from "react";
import { z } from "zod";

const STORAGE_KEY_PREFIX = "pult-git:diff-review:";

const quotedLineSchema = z.object({
  prefix: z.enum(["+", "-", " "]),
  text: z.string(),
});

const reviewCommentSchema = z.object({
  id: z.string().min(1),
  repository: z.string().min(1).optional(),
  mergeRequestUrl: z.string().min(1).optional(),
  path: z.string().min(1),
  side: z.enum(["old", "new"]),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  lines: z.array(quotedLineSchema),
  body: z.string(),
  createdAt: z.number(),
});

const storedReviewSchema = z.object({
  version: z.literal(1),
  comments: z.array(reviewCommentSchema),
});

export type DiffReviewComment = z.infer<typeof reviewCommentSchema>;

export type NewDiffReviewComment = Omit<
  DiffReviewComment,
  "id" | "body" | "createdAt"
>;

const EMPTY_COMMENTS: readonly DiffReviewComment[] = [];
const NO_PENDING_COMMENTS: ReadonlySet<string> = new Set();

const cache = new Map<string, readonly DiffReviewComment[]>();
const pendingSends = new Map<string, ReadonlySet<string>>();
const editors = new Map<string, string | null>();
const listeners = new Set<() => void>();
let editingVersion = 0;

function storageKey(threadId: string): string {
  return `${STORAGE_KEY_PREFIX}${threadId}`;
}

function readStorage(threadId: string): readonly DiffReviewComment[] {
  try {
    const raw = window.localStorage.getItem(storageKey(threadId));
    if (raw === null) return EMPTY_COMMENTS;
    const parsed = storedReviewSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.comments : EMPTY_COMMENTS;
  } catch {
    return EMPTY_COMMENTS;
  }
}

function writeStorage(
  threadId: string,
  comments: readonly DiffReviewComment[],
): void {
  try {
    if (comments.length === 0) {
      window.localStorage.removeItem(storageKey(threadId));
      return;
    }
    window.localStorage.setItem(
      storageKey(threadId),
      JSON.stringify({ version: 1, comments }),
    );
  } catch {
    return;
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

function handleStorageEvent(event: StorageEvent): void {
  if (event.key === null) {
    cache.clear();
    notify();
    return;
  }
  if (!event.key.startsWith(STORAGE_KEY_PREFIX)) return;
  cache.delete(event.key.slice(STORAGE_KEY_PREFIX.length));
  notify();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== "undefined") {
    window.addEventListener("storage", handleStorageEvent);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorageEvent);
    }
  };
}

export function getReviewComments(
  threadId: string,
): readonly DiffReviewComment[] {
  const cached = cache.get(threadId);
  if (cached !== undefined) return cached;
  const stored = readStorage(threadId);
  cache.set(threadId, stored);
  return stored;
}

function setReviewComments(
  threadId: string,
  update: (
    current: readonly DiffReviewComment[],
  ) => readonly DiffReviewComment[],
): void {
  const current = getReviewComments(threadId);
  const next = update(current);
  if (next === current) return;
  cache.set(threadId, next);
  writeStorage(threadId, next);
  notify();
}

function createCommentId(): string {
  return `rc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function addReviewComment(
  threadId: string,
  comment: NewDiffReviewComment,
): string {
  const existing = getReviewComments(threadId).find(
    (candidate) =>
      candidate.repository === comment.repository &&
      candidate.mergeRequestUrl === comment.mergeRequestUrl &&
      candidate.path === comment.path &&
      candidate.side === comment.side &&
      candidate.endLine === comment.endLine &&
      candidate.startLine === comment.startLine,
  );
  if (existing !== undefined) {
    setReviewCommentEditing(existing.id, true);
    return existing.id;
  }
  const id = createCommentId();
  setReviewComments(threadId, (current) => [
    ...current,
    { ...comment, id, body: "", createdAt: Date.now() },
  ]);
  setReviewCommentEditing(id, true);
  return id;
}

export function updateReviewCommentBody(
  threadId: string,
  id: string,
  body: string,
): void {
  setReviewComments(threadId, (current) =>
    current.some((comment) => comment.id === id && comment.body !== body)
      ? current.map((comment) =>
          comment.id === id ? { ...comment, body } : comment,
        )
      : current,
  );
}

export function updateReviewCommentQuote(
  threadId: string,
  id: string,
  { side, startLine, endLine, lines }: ExperimentalDiffLineCommentRequest,
): void {
  if (
    pendingSends.get(threadId)?.has(id) ||
    !Number.isSafeInteger(startLine) ||
    startLine < 1 ||
    startLine > endLine ||
    lines.length !== endLine - startLine + 1 ||
    lines.some(({ prefix }) => prefix === (side === "old" ? "+" : "-"))
  ) {
    return;
  }
  setReviewComments(threadId, (current) => {
    const comment = current.find((candidate) => candidate.id === id);
    if (
      comment === undefined ||
      comment.side !== side ||
      comment.endLine !== endLine ||
      comment.startLine === startLine
    ) {
      return current;
    }
    return current.map((candidate) =>
      candidate === comment
        ? { ...comment, startLine, lines: lines.map((line) => ({ ...line })) }
        : candidate,
    );
  });
}

export function removeReviewComments(
  threadId: string,
  ids: ReadonlySet<string>,
): void {
  setReviewComments(threadId, (current) =>
    current.some((comment) => ids.has(comment.id))
      ? current.filter((comment) => !ids.has(comment.id))
      : current,
  );
  for (const id of ids) editors.delete(id);
}

export function restoreReviewComments(
  threadId: string,
  comments: readonly DiffReviewComment[],
): void {
  setReviewComments(threadId, (current) => {
    const present = new Set(current.map((comment) => comment.id));
    const missing = comments.filter((comment) => !present.has(comment.id));
    return missing.length === 0 ? current : [...current, ...missing];
  });
}

export function setReviewCommentEditing(id: string, editing: boolean): void {
  if (editors.has(id) === editing) return;
  if (editing) editors.set(id, null);
  else editors.delete(id);
  editingVersion += 1;
  notify();
}

export function setReviewCommentDraft(id: string, body: string): void {
  editors.set(id, body);
  editingVersion += 1;
  notify();
}

function withDraft(comment: DiffReviewComment): DiffReviewComment {
  const body = editors.get(comment.id);
  return body == null || body === comment.body ? comment : { ...comment, body };
}

export function useReviewCommentDraft(comment: DiffReviewComment): string {
  return useSyncExternalStore(
    subscribe,
    () => editors.get(comment.id) ?? comment.body,
    () => comment.body,
  );
}

export function useReviewDrafts(
  threadId: string,
): readonly DiffReviewComment[] {
  const comments = useReviewComments(threadId);
  useSyncExternalStore(subscribe, getEditingVersion, getEditingVersion);
  return comments.map(withDraft);
}

export function isSubmittableReviewComment(
  comment: DiffReviewComment,
): boolean {
  return comment.body.trim().length > 0;
}

export function useReviewComments(
  threadId: string,
): readonly DiffReviewComment[] {
  const getSnapshot = useCallback(
    () => getReviewComments(threadId),
    [threadId],
  );
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_COMMENTS);
}

export function beginReviewSend(
  threadId: string,
  ids: ReadonlySet<string>,
): readonly DiffReviewComment[] {
  if (pendingSends.has(threadId)) return EMPTY_COMMENTS;
  const sent = getReviewComments(threadId)
    .filter((comment) => ids.has(comment.id))
    .map(withDraft)
    .filter(isSubmittableReviewComment);
  if (sent.length === 0) return EMPTY_COMMENTS;

  const versions = new Map(sent.map((comment) => [comment.id, comment]));
  pendingSends.set(threadId, new Set(versions.keys()));
  for (const id of versions.keys()) {
    if (editors.has(id)) editors.set(id, null);
  }
  setReviewComments(threadId, (current) =>
    current.map((comment) => versions.get(comment.id) ?? comment),
  );
  return sent;
}

export function finishReviewSend(
  threadId: string,
  delivered: readonly DiffReviewComment[],
): void {
  const pending = pendingSends.get(threadId);
  pendingSends.delete(threadId);
  const versions = new Set(delivered);
  setReviewComments(threadId, (current) =>
    current.flatMap((comment) => {
      if (!pending?.has(comment.id)) return [comment];
      if (editors.get(comment.id) != null) {
        const updated = withDraft(comment);
        editors.set(comment.id, null);
        return [updated];
      }
      if (!versions.has(comment)) return [comment];
      editors.delete(comment.id);
      return [];
    }),
  );
}

export function usePendingReviewSend(threadId: string): ReadonlySet<string> {
  const getSnapshot = useCallback(
    () => pendingSends.get(threadId) ?? NO_PENDING_COMMENTS,
    [threadId],
  );
  return useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => NO_PENDING_COMMENTS,
  );
}

function getEditingVersion(): number {
  return editingVersion;
}

export function useIsReviewCommentEditing(comment: DiffReviewComment): boolean {
  return useSyncExternalStore(
    subscribe,
    () => editors.has(comment.id) || !isSubmittableReviewComment(comment),
    () => !isSubmittableReviewComment(comment),
  );
}

export function resetReviewCommentsStoreForTests(): void {
  cache.clear();
  pendingSends.clear();
  editors.clear();
  editingVersion = 0;
}
