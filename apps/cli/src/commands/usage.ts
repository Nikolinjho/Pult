import type { Command } from "commander";
import type {
  SystemUsageReport,
  SystemUsageReportAmounts,
  SystemUsageReportRow,
} from "@pult/server-contract";
import { action, CliUsageError } from "../action.js";
import { createCliPultSdk } from "../client.js";
import { outputJson } from "../command-result.js";
import { columnWidths, printBorderlessTable } from "../table.js";

interface UsageReportOptions {
  by: string;
  days: string;
  json?: boolean;
}

function parseDays(value: string): SystemUsageReport["days"] {
  switch (value) {
    case "7":
      return 7;
    case "30":
      return 30;
    case "90":
      return 90;
    default:
      throw new CliUsageError({
        code: "invalid_value",
        hint: null,
        message: "--days must be one of: 7, 30, 90.",
      });
  }
}

function parseGrouping(value: string): SystemUsageReport["by"] {
  if (value === "model" || value === "project") return value;
  throw new CliUsageError({
    code: "invalid_value",
    hint: null,
    message: "--by must be one of: model, project.",
  });
}

function formatTokens(tokens: number): string {
  return tokens.toLocaleString("en-US");
}

function formatCost(amounts: SystemUsageReportAmounts): string {
  if (amounts.estimatedCostUsd === null) return "no price";
  const cost = `$${amounts.estimatedCostUsd.toFixed(2)}`;
  return amounts.unpricedTokens === 0
    ? cost
    : `${cost} (${formatTokens(amounts.unpricedTokens)} tokens without a price)`;
}

function rowName(row: SystemUsageReportRow, by: SystemUsageReport["by"]) {
  return row.name ?? (by === "project" ? "Deleted project" : "Unknown model");
}

function amountCells(amounts: SystemUsageReportAmounts): string[] {
  return [
    formatTokens(amounts.inputTokens),
    formatTokens(amounts.cacheReadTokens),
    formatTokens(amounts.cacheWriteTokens),
    formatTokens(amounts.outputTokens),
    formatTokens(amounts.totalTokens),
    formatCost(amounts),
  ];
}

function printUsageReport(report: SystemUsageReport): void {
  if (report.rows.length === 0) {
    console.log("No usage recorded for this period.");
    return;
  }
  const head = [
    report.by === "project" ? "Project" : "Model",
    "Input",
    "Cache read",
    "Cache write",
    "Output",
    "Tokens",
    "Estimate",
  ];
  const rows = [
    ...report.rows.map((row) => [rowName(row, report.by), ...amountCells(row)]),
    ["Total", ...amountCells(report.totals)],
  ];
  printBorderlessTable(
    {
      head,
      colWidths: columnWidths(
        rows,
        head.map((title) => title.length),
      ),
      trimTrailingWhitespace: true,
    },
    rows,
  );
  console.log(
    `\nEstimated at API prices checked on ${report.pricesCheckedAt}. This is not a subscription bill.`,
  );
  if (report.trackedSince !== null) {
    console.log(
      `Usage recorded since ${new Date(report.trackedSince).toISOString()}.`,
    );
  }
}

export function registerUsageCommands(
  program: Command,
  getUrl: () => string,
): void {
  const usage = program
    .command("usage")
    .description("Report recorded token usage");
  usage
    .command("report")
    .description("Show tokens and estimated API cost by model or project")
    .option("--days <7|30|90>", "Period in days", "7")
    .option("--by <model|project>", "Group rows", "model")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: UsageReportOptions) => {
        const report = await createCliPultSdk(
          getUrl(),
        ).system.experimental_usageReport({
          days: parseDays(opts.days),
          by: parseGrouping(opts.by),
        });
        if (outputJson(opts, report)) return;
        printUsageReport(report);
      }),
    );
}
