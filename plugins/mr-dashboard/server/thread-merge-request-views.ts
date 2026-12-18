import {
  internal_DO_NOT_USE_mergeRequestDiffContract as mergeRequestDiffContract,
  type InternalDoNotUseThreadMergeRequest,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import type {
  AttentionReason,
  MergeRequest,
  MergeRequestChanges,
  ThreadMergeRequestBadge,
  ThreadMergeRequestEntry,
  ThreadMergeRequests,
  WatchState,
} from "../contract.js";
import type { createThreadMergeRequestCollector } from "./thread-merge-requests.js";

type Collector = ReturnType<typeof createThreadMergeRequestCollector>;

const ACTION_REASONS: readonly AttentionReason[] = [
  "pipeline_failed",
  "conflicts",
  "unresolved_discussions",
];

function isLive(mergeRequest: MergeRequest): boolean {
  return mergeRequest.state === "open" || mergeRequest.state === "draft";
}

export function toProviderMergeRequest({
  mergeRequest,
  repositoryPath,
  origins,
}: ThreadMergeRequestEntry): InternalDoNotUseThreadMergeRequest {
  const status = mergeRequest.pipeline?.status;
  return {
    key: mergeRequest.key,
    reference: `${mergeRequest.projectPath}!${mergeRequest.iid}`,
    iid: mergeRequest.iid,
    title: mergeRequest.title,
    state: mergeRequest.state,
    needsAttention: mergeRequest.attention.some((reason) =>
      ACTION_REASONS.includes(reason),
    ),
    pipelineRunning:
      isLive(mergeRequest) && (status === "running" || status === "pending"),
    webUrl: mergeRequest.webUrl,
    sourceBranch: mergeRequest.sourceBranch,
    targetBranch: mergeRequest.targetBranch,
    repositoryPath,
    isInherited: origins.includes("source"),
  };
}

export function createThreadMergeRequestViews(options: {
  collector: Pick<Collector, "collect" | "remembered">;
  watchStates: (keys: readonly string[]) => Promise<Record<string, WatchState>>;
}) {
  return {
    async threadMergeRequests(threadId: string): Promise<ThreadMergeRequests> {
      const collected = await options.collector.collect(threadId);
      const keys = collected.entries.map((entry) => entry.mergeRequest.key);
      const watches =
        keys.length === 0 ? {} : await options.watchStates(keys);
      return {
        threadId,
        environmentId: collected.environmentId,
        mergeRequests: collected.entries.map((entry) => ({
          ...entry,
          watch: watches[entry.mergeRequest.key] ?? null,
        })),
      };
    },
    async badges(
      threadIds: readonly string[],
    ): Promise<Record<string, ThreadMergeRequestBadge>> {
      const rows = await Promise.all(
        threadIds.map(async (threadId) => {
          const entries = await options.collector.remembered(threadId);
          const first = entries?.[0];
          const badge: ThreadMergeRequestBadge =
            entries === null
              ? { outcome: "unknown" }
              : first === undefined
                ? { outcome: "absent" }
                : {
                    outcome: "available",
                    mergeRequest: first.mergeRequest,
                    others: entries.length - 1,
                  };
          return [threadId, badge] as const;
        }),
      );
      return Object.fromEntries(rows);
    },
  };
}

export type ThreadMergeRequestViews = ReturnType<
  typeof createThreadMergeRequestViews
>;

export function registerMergeRequestDiffProvider(
  rpc: PultPluginApi["rpc"],
  options: {
    threadMergeRequests: (threadId: string) => Promise<ThreadMergeRequests>;
    changes: (key: string) => Promise<MergeRequestChanges>;
    setViewed: (key: string, paths: string[], viewed: boolean) => Promise<void>;
  },
): void {
  rpc.register(
    mergeRequestDiffContract,
    {
      async internal_DO_NOT_USE_threadMergeRequests({ threadId }) {
        const { mergeRequests } = await options.threadMergeRequests(threadId);
        return {
          mergeRequests: mergeRequests.map(toProviderMergeRequest),
        };
      },
      async internal_DO_NOT_USE_mergeRequestDiff({ key }) {
        const changes = await options.changes(key);
        return {
          headSha: changes.headSha,
          complete: changes.complete,
          files: changes.files,
        };
      },
      async internal_DO_NOT_USE_setMergeRequestDiffViewed({ key, paths, viewed }) {
        await options.setViewed(key, paths, viewed);
        return { ok: true as const };
      },
    },
    {
      experimental_discoverable: true,
      experimental_description:
        "Merge requests of a thread and their diffs with Viewed marks, for the Diff tab.",
    },
  );
}
