import { useEffect, useMemo, useState } from "react";
import { useSdk } from "@pult/plugin-sdk/app";
import {
  buildAttentionPreview,
  type AttentionPreview,
} from "../model/attention-preview.js";
import type { SidebarThread } from "../model/sidebar-thread.js";

interface PreviewRequest {
  threadId: string;
  version: string;
}

interface CachedPreview {
  version: string;
  preview: AttentionPreview | null;
}

const EMPTY_PREVIEWS: ReadonlyMap<string, AttentionPreview> = new Map();
const previewCache = new Map<string, CachedPreview>();

export function resetAttentionPreviewCacheForTest(): void {
  previewCache.clear();
}

function previewVersion(thread: SidebarThread): string {
  return `${thread.latestAttentionAt}:${thread.updatedAt}`;
}

function readCachedPreviews(
  requests: readonly PreviewRequest[],
): ReadonlyMap<string, AttentionPreview> {
  const previews = new Map<string, AttentionPreview>();
  for (const request of requests) {
    const cached = previewCache.get(request.threadId);
    if (cached?.version === request.version && cached.preview !== null) {
      previews.set(request.threadId, cached.preview);
    }
  }
  return previews.size === 0 ? EMPTY_PREVIEWS : previews;
}

export function useAttentionPreviews(
  threads: readonly SidebarThread[],
): ReadonlyMap<string, AttentionPreview> {
  const sdk = useSdk();
  const requestKey = threads
    .filter((thread) => thread.hasPendingInteraction)
    .map((thread) => `${thread.id}@${previewVersion(thread)}`)
    .join(" ");
  const requests = useMemo<PreviewRequest[]>(
    () =>
      requestKey === ""
        ? []
        : requestKey.split(" ").map((entry) => {
            const separator = entry.indexOf("@");
            return {
              threadId: entry.slice(0, separator),
              version: entry.slice(separator + 1),
            };
          }),
    [requestKey],
  );
  const [revision, setRevision] = useState(0);
  const previews = useMemo(
    () => (revision >= 0 ? readCachedPreviews(requests) : EMPTY_PREVIEWS),
    [requests, revision],
  );
  useEffect(() => {
    const controller = new AbortController();
    const stale = requests.filter(
      (request) =>
        previewCache.get(request.threadId)?.version !== request.version,
    );
    for (const request of stale) {
      void sdk.threads.interactions
        .list({ threadId: request.threadId, signal: controller.signal })
        .then((interactions) => {
          previewCache.set(request.threadId, {
            version: request.version,
            preview: buildAttentionPreview(request.threadId, interactions),
          });
          if (!controller.signal.aborted) {
            setRevision((current) => current + 1);
          }
        })
        .catch(() => undefined);
    }
    return () => controller.abort();
  }, [requests, sdk]);
  return previews;
}
