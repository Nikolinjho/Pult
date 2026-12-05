export const HELPER_AGENT_TIMEOUT_MS = 10 * 60_000;

export interface HelperAgentRun {
  title: string;
  prompt: string;
}

export interface HelperAgentAnswer {
  text: string;
  generatedBy: string | null;
}

export interface HelperAgentDependencies {
  spawn: (input: HelperAgentRun) => Promise<{
    threadId: string;
    providerId: string | null;
  }>;
  providerName: (providerId: string) => Promise<string | null>;
  archive: (threadId: string) => Promise<void>;
  timeoutMs?: number;
}

interface Pending {
  providerId: string | null;
  resolve: (answer: { text: string | null; providerId: string | null }) => void;
  reject: (error: Error) => void;
}

export function createHelperAgent(dependencies: HelperAgentDependencies) {
  const pending = new Map<string, Pending>();
  const timeoutMs = dependencies.timeoutMs ?? HELPER_AGENT_TIMEOUT_MS;

  function settle(threadId: string, run: (entry: Pending) => void): void {
    const entry = pending.get(threadId);
    if (entry === undefined) return;
    pending.delete(threadId);
    run(entry);
  }

  return {
    onIdle(threadId: string, lastAssistantText: string | null): void {
      settle(threadId, (entry) =>
        entry.resolve({
          text: lastAssistantText,
          providerId: entry.providerId,
        }),
      );
    },

    onFailed(threadId: string, error: string | null): void {
      settle(threadId, (entry) =>
        entry.reject(
          new Error(
            error === null || error.trim().length === 0
              ? "The helper agent stopped with an error."
              : `The helper agent stopped with an error: ${error}`,
          ),
        ),
      );
    },

    onGone(threadId: string): void {
      settle(threadId, (entry) =>
        entry.reject(new Error("The helper thread was archived or deleted.")),
      );
    },

    async run(input: HelperAgentRun): Promise<HelperAgentAnswer> {
      const spawned = await dependencies.spawn(input);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const answer = new Promise<{
        text: string | null;
        providerId: string | null;
      }>((resolve, reject) => {
        pending.set(spawned.threadId, {
          providerId: spawned.providerId,
          resolve,
          reject,
        });
        timer = setTimeout(() => {
          settle(spawned.threadId, (entry) =>
            entry.reject(
              new Error(
                `The helper agent did not answer within ${Math.round(timeoutMs / 60_000)} minutes.`,
              ),
            ),
          );
        }, timeoutMs);
      });
      try {
        const result = await answer;
        if (result.text === null || result.text.trim().length === 0)
          throw new Error("The helper agent finished without an answer.");
        const generatedBy =
          result.providerId === null
            ? null
            : ((await dependencies
                .providerName(result.providerId)
                .catch(() => null)) ?? result.providerId);
        return { text: result.text, generatedBy };
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        await dependencies.archive(spawned.threadId).catch(() => undefined);
      }
    },

    pendingCount(): number {
      return pending.size;
    },
  };
}

export type HelperAgent = ReturnType<typeof createHelperAgent>;
