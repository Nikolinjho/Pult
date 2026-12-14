import {
  internal_DO_NOT_USE_MERGE_REQUEST_DIFF_DISCOVERY_METHOD as DISCOVERY_METHOD,
  internal_DO_NOT_USE_mergeRequestDiffSchema as mergeRequestDiffSchema,
  internal_DO_NOT_USE_threadMergeRequestSchema as threadMergeRequestSchema,
  type InternalDoNotUseMergeRequestDiff as MergeRequestDiff,
  type InternalDoNotUseThreadMergeRequest as ThreadMergeRequest,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import { z } from "zod";

const PROVIDERS_TTL_MS = 10_000;

const threadMergeRequestsOutputSchema = z
  .object({ mergeRequests: z.array(threadMergeRequestSchema) })
  .strict();

export interface ProviderMergeRequest extends ThreadMergeRequest {
  providerId: string;
}

export interface MergeRequestProviders {
  pluginIds(): Promise<string[]>;
  threadMergeRequests(threadId: string): Promise<ProviderMergeRequest[]>;
  diff(providerId: string, key: string): Promise<MergeRequestDiff>;
}

export function matchesMergeRequestRef(
  mergeRequest: ThreadMergeRequest,
  ref: string,
): boolean {
  const needle = ref.trim();
  if (needle.length === 0) return false;
  return (
    mergeRequest.key === needle ||
    mergeRequest.reference === needle ||
    mergeRequest.webUrl === needle ||
    `!${mergeRequest.iid}` === needle ||
    String(mergeRequest.iid) === needle
  );
}

export function createMergeRequestProviders(
  sdk: Pick<PultPluginApi["sdk"], "plugins">,
  now: () => number = Date.now,
): MergeRequestProviders {
  let cached: { ids: string[]; at: number } | null = null;

  async function pluginIds(): Promise<string[]> {
    if (cached !== null && now() - cached.at < PROVIDERS_TTL_MS)
      return cached.ids;
    const methods = await sdk.plugins
      .experimental_discoverRpc({ method: DISCOVERY_METHOD })
      .catch(() => []);
    const ids = [
      ...new Set(
        methods
          .filter((method) => method.method === DISCOVERY_METHOD)
          .map((method) => method.pluginId),
      ),
    ].sort();
    cached = { ids, at: now() };
    return ids;
  }

  return {
    pluginIds,
    async threadMergeRequests(threadId) {
      const ids = await pluginIds();
      const lists = await Promise.all(
        ids.map(async (providerId) => {
          const output = await sdk.plugins.callRpc({
            pluginId: providerId,
            method: DISCOVERY_METHOD,
            input: { threadId },
            outputSchema: threadMergeRequestsOutputSchema,
          });
          return output.mergeRequests.map((mergeRequest) => ({
            ...mergeRequest,
            providerId,
          }));
        }),
      );
      return lists.flat();
    },
    diff(providerId, key) {
      return sdk.plugins.callRpc({
        pluginId: providerId,
        method: "internal_DO_NOT_USE_mergeRequestDiff",
        input: { key },
        outputSchema: mergeRequestDiffSchema,
      });
    },
  };
}
