import { outputJson } from "../../command-result.js";
import { Command } from "commander";
import {
  getAutoCompactEstimate,
  getCurrentContextSnapshot,
} from "@pult/thread-view";
import { action } from "../../action.js";
import { createCliPultSdk } from "../../client.js";
import { requireThreadIdOrSelf } from "../helpers.js";

export function registerContextCommand(
  parent: Command,
  getUrl: () => string,
): void {
  parent
    .command("context [id]")
    .description(
      "Show the latest recorded context window usage and available breakdown",
    )
    .option("--self", "Use the current thread")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (
          id: string | undefined,
          opts: { self?: boolean; json?: boolean },
        ) => {
          const threadId = requireThreadIdOrSelf(id, opts);
          const result = await createCliPultSdk(getUrl()).threads.context({
            threadId,
          });
          if (outputJson(opts, result)) return;
          const usage = result.usage;
          if (!usage) {
            console.log("Context usage is not available yet.");
            return;
          }
          const count = (value: number) => value.toLocaleString("en-US");
          console.log(
            `${usage.estimated ? "Estimated context" : "Context window"}: ${count(usage.usedTokens)} / ${count(usage.modelContextWindow)} tokens`,
          );
          if (usage.cost) {
            console.log(
              `Session cost: ${usage.cost.amount} ${usage.cost.currency}`,
            );
          }
          if (usage.compactions) {
            console.log(
              `Compactions: ${count(usage.compactions.count)} (last: ${usage.compactions.lastCompactedAt})`,
            );
          }
          const { snapshot } = usage;
          if (!snapshot?.categories.length) {
            console.log(
              "No context breakdown yet. Not every provider reports it.",
            );
          }
          if (!snapshot) return;
          const current = getCurrentContextSnapshot(usage);
          const estimate = getAutoCompactEstimate(current);
          if (estimate) {
            console.log(
              `Until auto-compaction: ≈ ${count(estimate.remainingTokens)} tokens (threshold: ${count(estimate.thresholdTokens)})`,
            );
          }
          console.log(`Captured: ${snapshot.capturedAt}`);
          if (!current) {
            console.log(
              `Breakdown is older than the current usage. Shares of ${count(snapshot.contextWindowTokens)} tokens.`,
            );
          }
          const share = (tokens: number) =>
            (tokens / snapshot.contextWindowTokens).toLocaleString("en-US", {
              style: "percent",
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            });
          for (const category of snapshot.categories) {
            const kind = category.kind === "used" ? "" : ` (${category.kind})`;
            const percent =
              category.kind === "deferred"
                ? ""
                : ` (${share(category.tokens)})`;
            console.log(
              `${category.label}${kind}: ${count(category.tokens)}${percent}`,
            );
            for (const entry of category.entries)
              console.log(`  ${entry.label}: ${count(entry.tokens)}`);
          }
        },
      ),
    );
}
