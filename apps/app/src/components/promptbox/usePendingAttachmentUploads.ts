import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";
import { nanoid } from "nanoid";

export interface PendingAttachmentUpload {
  id: string;
  file: File;
  failure?:
    | { kind: "size" | "network" | "unknown" }
    | { kind: "connectionSize"; reason: string | null }
    | { kind: "server"; reason: string };
}

const EMPTY_UPLOADS: readonly PendingAttachmentUpload[] = [];
const pendingUploadsByTarget = new Map<
  string,
  readonly PendingAttachmentUpload[]
>();
const pendingUploadListeners = new Map<string, Set<() => void>>();

export function createPendingAttachmentUploads(
  files: readonly File[],
): PendingAttachmentUpload[] {
  return files.map((file) => ({ id: nanoid(), file }));
}

export function readPendingAttachmentUploads(
  targetKey: string | null,
): readonly PendingAttachmentUpload[] {
  if (targetKey === null) return EMPTY_UPLOADS;
  return pendingUploadsByTarget.get(targetKey) ?? EMPTY_UPLOADS;
}

function writePendingAttachmentUploads(
  targetKey: string,
  uploads: readonly PendingAttachmentUpload[],
): void {
  if (uploads.length === 0) pendingUploadsByTarget.delete(targetKey);
  else pendingUploadsByTarget.set(targetKey, uploads);
  for (const listener of pendingUploadListeners.get(targetKey) ?? []) {
    listener();
  }
}

export function startPendingAttachmentUploads(
  targetKey: string,
  files: readonly File[],
): PendingAttachmentUpload[] {
  const uploads = createPendingAttachmentUploads(files);
  writePendingAttachmentUploads(targetKey, [
    ...readPendingAttachmentUploads(targetKey),
    ...uploads,
  ]);
  return uploads;
}

export function updateAttachmentUpload(
  targetKey: string,
  previous: PendingAttachmentUpload,
  next: PendingAttachmentUpload | null,
): boolean {
  const uploads = readPendingAttachmentUploads(targetKey);
  const index = uploads.indexOf(previous);
  if (index === -1) return false;
  const updated = [...uploads];
  if (next === null) updated.splice(index, 1);
  else updated[index] = next;
  writePendingAttachmentUploads(targetKey, updated);
  return true;
}

function subscribePendingAttachmentUploads(
  targetKey: string | null,
  listener: () => void,
): () => void {
  if (targetKey === null) return () => {};
  let listeners = pendingUploadListeners.get(targetKey);
  if (!listeners) {
    listeners = new Set();
    pendingUploadListeners.set(targetKey, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) pendingUploadListeners.delete(targetKey);
  };
}

export function usePendingAttachmentUploads(
  targetKey: string | null,
  transient: boolean,
) {
  useLayoutEffect(() => {
    if (!transient || targetKey === null) return;
    return () => {
      pendingUploadsByTarget.delete(targetKey);
    };
  }, [targetKey, transient]);

  return useSyncExternalStore(
    useCallback(
      (listener: () => void) =>
        subscribePendingAttachmentUploads(targetKey, listener),
      [targetKey],
    ),
    () => readPendingAttachmentUploads(targetKey),
    () => EMPTY_UPLOADS,
  );
}
