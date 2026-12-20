import type { PultPluginApi } from "@pult/plugin-sdk";
import { z } from "zod";

const count = z.number().int().nonnegative();
export const usageSchema = z
  .object({
    runningCount: count,
    runningByHost: z.record(z.string(), count),
    waiting: z.array(
      z
        .object({
          id: z.string().min(1),
          title: z.string(),
          hostId: z.string().nullable(),
          queuedAt: z.number(),
        })
        .strict(),
    ),
  })
  .strict();

export type Usage = z.infer<typeof usageSchema>;

export async function readUsage(pult: PultPluginApi): Promise<Usage> {
  const [running, queued] = await Promise.all([
    pult.sdk.threads.listRunning(),
    pult.sdk.threads.queue.list({ waitHolder: `plugin:${pult.pluginId}` }),
  ]);
  const runningByHost = new Map<string, number>();
  for (const { hostId } of running) {
    if (hostId !== null)
      runningByHost.set(hostId, (runningByHost.get(hostId) ?? 0) + 1);
  }

  const oldest = new Map<string, number>();
  for (const { threadId, state, createdAt, waitingOn } of queued) {
    if (
      state !== "waiting" ||
      waitingOn?.kind !== "plugin" ||
      waitingOn.pluginId !== pult.pluginId
    )
      continue;
    const previous = oldest.get(threadId);
    if (previous === undefined || previous > createdAt)
      oldest.set(threadId, createdAt);
  }

  const waiting: Usage["waiting"] = [];
  const ids = [...oldest.keys()];
  const batchSize = 200;
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const threadIds = ids.slice(offset, offset + batchSize);
    const entries = await pult.sdk.threads.list({
      threadIds,
      limit: threadIds.length,
      archived: false,
      includeHidden: true,
    });
    for (const thread of entries) {
      const queuedAt = oldest.get(thread.id);
      if (
        queuedAt === undefined ||
        thread.status === "starting" ||
        thread.status === "active"
      )
        continue;
      waiting.push({
        id: thread.id,
        title:
          thread.title?.trim() || thread.titleFallback?.trim() || thread.id,
        hostId: thread.environmentHostId,
        queuedAt,
      });
    }
  }
  waiting.sort((a, b) => a.queuedAt - b.queuedAt || a.id.localeCompare(b.id));
  return {
    runningCount: running.length,
    runningByHost: Object.fromEntries(runningByHost),
    waiting,
  };
}
