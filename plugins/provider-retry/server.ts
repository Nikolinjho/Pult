import {
  readRetryDiagnostic,
  retryDiagnosticContract,
} from "./src/diagnostics.js";
import {
  retryAvailabilityMethod,
  retryAvailabilitySchema,
  type RetryAvailability,
} from "./src/retry-contract.js";
import type { PultPluginApi } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  RETRY_CONFIRMATION_RENDERER_ID,
  retryConfirmationSchema,
} from "./src/retry-confirmation.js";
import { registerProviderRetryCli } from "./src/cli.js";
import {
  DEFAULT_MAXIMUM_WAIT_MS,
  decideRetry,
  isRateLimitFailure,
  type RetryDecision,
} from "./src/retry-policy.js";

const MAXIMUM_WAIT_OPTIONS = ["6 hours", "24 hours", "No limit"] as const;

function maximumWaitMs(value: string): number | null {
  switch (value) {
    case "6 hours":
      return DEFAULT_MAXIMUM_WAIT_MS;
    case "24 hours":
      return 24 * 60 * 60 * 1_000;
    case "No limit":
      return null;
    default:
      throw new Error(
        `Unsupported maximum provider retry wait: ${String(value)}`,
      );
  }
}

export default async function plugin(pult: PultPluginApi) {
  const settings = pult.settings.define({
    maximumWait: {
      type: "select",
      label: "Maximum automatic wait",
      description:
        "Do not schedule a subscription-limit retry when its reset is farther away than this.",
      options: [...MAXIMUM_WAIT_OPTIONS],
      default: "6 hours",
    },
    maximumContextTokens: {
      type: "number",
      label: "Context threshold for retry confirmation",
      description:
        "Ask before retrying after a rate limit when the thread has this many tokens or more. Set to 0 to disable confirmation.",
      experimental_schema: z.number().int().nonnegative(),
      default: 250_000,
    },
  });
  let retrySettings = await settings.get();
  settings.onChange((next) => {
    retrySettings = next;
  });

  pult.rpc.register(
    retryDiagnosticContract,
    {
      "decision.get": ({ threadId }) => readRetryDiagnostic(pult, threadId),
    },
    {
      experimental_discoverable: true,
      experimental_description:
        "The last automatic retry decision for a thread, recorded after a scheduled retry is queued. A plugin that re-runs failed work waits for the decision on its failed request before re-running it.",
    },
  );
  pult.events.on("turn.failed", async (event) => {
    let availability: RetryAvailability = { kind: "not-routed" };
    if (isRateLimitFailure(event)) {
      const sources = await pult.sdk.plugins.experimental_discoverRpc({
        method: retryAvailabilityMethod,
      });
      for (const source of sources) {
        try {
          const result = await pult.sdk.plugins.callRpc({
            pluginId: source.pluginId,
            method: retryAvailabilityMethod,
            input: { threadId: event.threadId, requestId: event.requestId },
            outputSchema: retryAvailabilitySchema,
            signal: AbortSignal.timeout(5_000),
          });
          if (result.kind !== "not-routed") {
            availability = result;
            break;
          }
        } catch (error) {
          pult.log.warn(
            `Retry availability failed for ${event.threadId}: ${String(error)}`,
          );
          availability = { kind: "unavailable", reason: "source-unavailable" };
        }
      }
    }
    const decision = decideRetry({
      availability,
      failure: event,
      maximumWaitMs: maximumWaitMs(retrySettings.maximumWait),
      now: Date.now(),
      random: Math.random(),
    });
    const recordDecision = (recorded: RetryDecision) =>
      pult.storage.kv.set(`decision:${event.threadId}`, {
        requestId: event.requestId,
        observedAt: Date.now(),
        availability,
        decision: recorded,
      });
    if (decision.kind === "decline") {
      await recordDecision(decision);
      pult.log.info(
        `Automatic retry skipped for ${event.threadId}: ${decision.reason}${availability.kind === "unavailable" ? ` (${availability.reason})` : ""}.`,
      );
      return;
    }
    const queueRetry = async () => {
      await pult.sdk.threads.retry({
        threadId: event.threadId,
        turnRequestId: event.requestId,
        sendAt: decision.sendAt,
        reason: decision.reason,
      });
      await recordDecision(decision);
    };
    const { maximumContextTokens } = retrySettings;
    if (decision.reason === "Rate limited" && maximumContextTokens > 0) {
      const context = await pult.sdk.threads
        .context({
          threadId: event.threadId,
          signal: AbortSignal.timeout(5_000),
        })
        .catch((error: unknown) => {
          pult.log.warn(
            `Could not read retry context for ${event.threadId}: ${String(error)}`,
          );
          return null;
        });
      const usedTokens = context?.usage?.usedTokens;
      if (usedTokens !== undefined && usedTokens >= maximumContextTokens) {
        await recordDecision({
          kind: "decline",
          reason: "context-requires-manual-retry",
        });
        const confirmation = pult.ui.requestInput({
          threadId: event.threadId,
          rendererId: RETRY_CONFIRMATION_RENDERER_ID,
          title: "Retry this conversation?",
          payload: { usedTokens },
          timeoutMs: 24 * 60 * 60 * 1_000,
          presentation: {
            label: {
              pending: "Retry needs confirmation",
              completed: "Retry confirmed",
            },
          },
          describeSubmission: (value) => {
            const answer = retryConfirmationSchema.safeParse(value);
            return {
              title:
                answer.success && answer.data.confirm
                  ? "Retry confirmed"
                  : "Retry declined",
            };
          },
        });
        void confirmation
          .then(async (result) => {
            if (result.outcome !== "submitted") return;
            const answer = retryConfirmationSchema.safeParse(result.value);
            if (answer.success && answer.data.confirm) await queueRetry();
          })
          .catch((error: unknown) => {
            pult.log.warn(
              `Could not confirm retry for ${event.threadId}: ${String(error)}`,
            );
          });
        return;
      }
    }
    await queueRetry();
  });

  registerProviderRetryCli(pult);
}
