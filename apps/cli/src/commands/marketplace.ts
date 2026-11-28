import { Command } from "commander";
import { action } from "../action.js";
import { createCliPultSdk } from "../client.js";
import {
  outputJson,
  reportCommandResult,
  type JsonOutputOptions,
} from "../command-result.js";
import { renderBorderlessTable } from "../table.js";

function formatTimestamp(value: number | null): string {
  if (value === null) return "never";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : String(value);
}

export function registerMarketplaceCommands(
  program: Command,
  getUrl: () => string,
): void {
  const marketplace = program
    .command("marketplace")
    .description("Inspect the plugin catalog used by Pult");

  marketplace
    .command("list")
    .description("List the plugin catalogs available to Pult")
    .option("--json", "Output JSON")
    .action(
      action(async (opts: JsonOutputOptions) => {
        const marketplaces =
          await createCliPultSdk(getUrl()).plugins.marketplaces.list();
        if (opts.json) {
          outputJson(opts, marketplaces);
          return;
        }
        const showSubdirectory = marketplaces.some(
          (entry) => entry.subdirectory !== null,
        );
        console.log(
          renderBorderlessTable(
            {
              head: [
                "Name",
                "Source",
                ...(showSubdirectory ? ["Subdirectory"] : []),
                "Entries",
                "Refreshed",
              ],
              colWidths: [
                24,
                showSubdirectory ? 42 : 58,
                ...(showSubdirectory ? [16] : []),
                9,
                26,
              ],
              trimTrailingWhitespace: true,
            },
            marketplaces.map((entry) => [
              entry.displayName,
              entry.source,
              ...(showSubdirectory ? [entry.subdirectory ?? ""] : []),
              String(entry.entryCount),
              !entry.enabled
                ? "disabled"
                : entry.lastError === null
                  ? formatTimestamp(entry.lastRefreshAt)
                  : `failed: ${entry.lastError}`,
            ]),
          ),
        );
      }),
    );

  marketplace
    .command("refresh [name]")
    .description(
      "Re-read one marketplace catalog, or every one of them. Discovery metadata and icons only: a refresh never installs, updates, or runs plugin code",
    )
    .option("--json", "Output JSON")
    .action(
      action(async (name: string | undefined, opts: JsonOutputOptions) => {
        const results = await createCliPultSdk(
          getUrl(),
        ).plugins.marketplaces.refresh(name === undefined ? {} : { name });
        const failed = results.filter((result) => !result.ok);
        reportCommandResult(opts, results, {
          text: results.map((result) =>
            result.ok
              ? `${result.marketplace.displayName}: ${result.marketplace.entryCount} entries`
              : `${result.name}: refresh failed (${result.error ?? "unknown error"}); keeping the last catalog`,
          ),
          failure:
            failed.length === 0
              ? null
              : {
                  message: `${failed.length} marketplace refresh${failed.length === 1 ? "" : "es"} failed: ${failed.map((result) => result.name).join(", ")}`,
                  code: "marketplace_refresh_failed",
                  hint: null,
                },
        });
      }),
    );
}
