import type { ThreadListEntry } from "@pult/domain";
import type { PluginThreadStatus } from "@pult/plugin-sdk";
import { experimental_resolveThreadStatus } from "@pult/plugin-sdk/internal/thread-status";
import { usePromptDraftHasInput } from "@/hooks/usePromptDraftStorage";
import { useTranslate } from "@/lib/i18n";
import { toThreadStatusThread } from "@/lib/plugin-sidebar-threads";
import { usePluginThreadRowStatus } from "@/lib/plugin-thread-row-status";

interface HiddenThreads {
  threads: readonly ThreadListEntry[];
  haveDraft: boolean;
}

const NO_HIDDEN_THREADS: HiddenThreads = { threads: [], haveDraft: false };

export function useThreadListEntryStatus(
  thread: ThreadListEntry,
  hidden: HiddenThreads = NO_HIDDEN_THREADS,
): PluginThreadStatus {
  const hasDraft = usePromptDraftHasInput({
    kind: "thread",
    projectId: thread.projectId,
    threadId: thread.id,
  });
  const rowStatus = usePluginThreadRowStatus(thread.id);
  const t = useTranslate();
  const status = experimental_resolveThreadStatus({
    thread: toThreadStatusThread(thread),
    hiddenThreads: hidden.threads.map(toThreadStatusThread),
    hasUnsubmittedDraft: hasDraft || hidden.haveDraft,
    rowStatus,
  });
  return status.indicator === "waiting-for-host" && status.label
    ? { ...status, label: t(status.label) }
    : status;
}
