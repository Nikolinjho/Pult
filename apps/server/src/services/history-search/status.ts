import {
  getSemanticIndexProgress,
  getSemanticIndexState,
  SEMANTIC_INDEX_START_CURSOR,
} from "@pult/db";
import type { ThreadSemanticIndexStatusResponse } from "@pult/server-contract";
import type { AppDeps } from "../../types.js";
import { resolveEmbeddingService } from "./embeddings.js";

export async function getHistorySearchIndexStatus(
  deps: Pick<AppDeps, "aiServices" | "db">,
): Promise<ThreadSemanticIndexStatusResponse> {
  const resolved = await resolveEmbeddingService(deps);
  const state =
    resolved.kind === "ready"
      ? getSemanticIndexState(deps.db, resolved.modelKey)
      : null;
  const projects = getSemanticIndexProgress(deps.db, {
    cursor: state?.cursor ?? SEMANTIC_INDEX_START_CURSOR,
  });
  return {
    semantic:
      resolved.kind === "ready"
        ? { kind: "ready", serviceName: resolved.service.displayName }
        : { kind: resolved.kind, message: resolved.message },
    lastError: state?.lastError ?? null,
    lastIndexedAt: state?.lastRunAt ?? null,
    totalMessages: projects.reduce((sum, row) => sum + row.totalMessages, 0),
    indexedMessages: projects.reduce(
      (sum, row) => sum + row.indexedMessages,
      0,
    ),
    projects,
  };
}
