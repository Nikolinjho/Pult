import {
  experimental_PultHttpError,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import { z } from "zod";

export const RETRY_DECISION_WAIT_MS = 60_000;

const PROVIDER_RETRY_PLUGIN_ID = "provider-retry";
const PROVIDER_RETRY_DECISION_METHOD = "decision.get";

type Sdk = PultPluginApi["sdk"];
export type RetryHandoffApi = Pick<PultPluginApi, "log"> & {
  sdk: {
    threads: Pick<Sdk["threads"], "get"> & {
      queue: Pick<Sdk["threads"]["queue"], "list">;
      events: Pick<Sdk["threads"]["events"], "list">;
    };
    plugins: Pick<Sdk["plugins"], "experimental_discoverRpc" | "callRpc">;
  };
};

export interface FailedTurn {
  threadId: string;
  turnRequestId: string;
}

export type RetryHandoff =
  | { kind: "stand-down"; reason: string }
  | { kind: "wait" }
  | { kind: "re-run"; failedTurn: FailedTurn | null };

const turnRequestSchema = z
  .object({
    requestId: z.string(),
    retryOfRequestId: z.string().optional(),
  })
  .passthrough();

const providerRetryDecisionSchema = z
  .object({
    requestId: z.string(),
    decision: z.object({ kind: z.string(), reason: z.string() }).optional(),
  })
  .passthrough()
  .nullable();

function isThreadGoneError(error: unknown): boolean {
  return error instanceof experimental_PultHttpError && error.status === 404;
}

async function readProviderRetryDecision(
  pult: RetryHandoffApi,
  threadId: string,
): Promise<z.infer<typeof providerRetryDecisionSchema> | "absent"> {
  const sources = await pult.sdk.plugins.experimental_discoverRpc({
    pluginId: PROVIDER_RETRY_PLUGIN_ID,
    method: PROVIDER_RETRY_DECISION_METHOD,
  });
  if (sources.length === 0) return "absent";
  return pult.sdk.plugins.callRpc({
    pluginId: PROVIDER_RETRY_PLUGIN_ID,
    method: PROVIDER_RETRY_DECISION_METHOD,
    input: { threadId },
    outputSchema: providerRetryDecisionSchema,
    signal: AbortSignal.timeout(5_000),
  });
}

export async function readRetryHandoff(
  pult: RetryHandoffApi,
  args: { threadId: string; failedAt: number; now: number },
): Promise<RetryHandoff> {
  const { threadId } = args;
  let thread;
  try {
    thread = await pult.sdk.threads.get({ threadId });
  } catch (error) {
    if (isThreadGoneError(error)) return { kind: "re-run", failedTurn: null };
    throw error;
  }
  if (thread.archivedAt !== null || thread.deletedAt !== null) {
    return { kind: "re-run", failedTurn: null };
  }
  const decision = await readProviderRetryDecision(pult, threadId).catch(
    (error: unknown) => {
      if (args.now - args.failedAt < RETRY_DECISION_WAIT_MS) throw error;
      pult.log.warn(
        `Could not read the provider retry decision for thread ${threadId}; re-running its failed turn: ${String(error)}`,
      );
      return "absent" as const;
    },
  );
  const queued = (await pult.sdk.threads.queue.list({ threadId })).find(
    (row) => row.payload.kind === "retry",
  );
  if (queued?.payload.kind === "retry") {
    return {
      kind: "stand-down",
      reason: `a retry (${queued.payload.reason}) is queued in thread ${threadId}`,
    };
  }
  const [latest] = await pult.sdk.threads.events.list({
    threadId,
    types: ["client/turn/requested"],
    order: "desc",
    limit: "1",
  });
  const request =
    latest === undefined ? null : turnRequestSchema.parse(latest.data);
  if (thread.status !== "error") {
    return request?.retryOfRequestId === undefined
      ? { kind: "re-run", failedTurn: null }
      : {
          kind: "stand-down",
          reason: `a retry of the failed turn ran in thread ${threadId}`,
        };
  }
  if (
    decision !== null &&
    decision !== "absent" &&
    decision.requestId === request?.requestId &&
    decision.decision?.kind === "decline" &&
    decision.decision.reason === "context-requires-manual-retry"
  ) {
    return {
      kind: "stand-down",
      reason: `the rate-limit retry requires confirmation in thread ${threadId}`,
    };
  }
  if (request === null) return { kind: "re-run", failedTurn: null };
  if (
    decision === "absent" ||
    decision?.requestId === request.requestId ||
    args.now - args.failedAt >= RETRY_DECISION_WAIT_MS
  ) {
    return {
      kind: "re-run",
      failedTurn: { threadId, turnRequestId: request.requestId },
    };
  }
  return { kind: "wait" };
}
