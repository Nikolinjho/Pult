import {
  getTurnTokenUsageTrackedSince,
  sumTurnTokenUsage,
  type DbConnection,
  type TurnTokenUsageSum,
} from "@pult/db";
import type {
  SystemUsageReport,
  SystemUsageReportAmounts,
  SystemUsageReportQuery,
  SystemUsageReportRow,
} from "@pult/server-contract";
import {
  estimateCostUsd,
  findModelPrice,
  MODEL_PRICES_CHECKED_AT,
} from "./model-prices.js";

const DAY_MS = 24 * 60 * 60_000;
const PERIOD_DAYS = { "7": 7, "30": 30, "90": 90 } as const;

function emptyAmounts(): SystemUsageReportAmounts {
  return {
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: null,
    unpricedTokens: 0,
  };
}

function addUsage(
  amounts: SystemUsageReportAmounts,
  usage: TurnTokenUsageSum,
): void {
  const cacheWriteTokens =
    usage.cacheWriteShortTokens + usage.cacheWriteLongTokens;
  const totalTokens =
    usage.inputTokens +
    usage.cacheReadTokens +
    cacheWriteTokens +
    usage.outputTokens;
  amounts.inputTokens += usage.inputTokens;
  amounts.cacheReadTokens += usage.cacheReadTokens;
  amounts.cacheWriteTokens += cacheWriteTokens;
  amounts.outputTokens += usage.outputTokens;
  amounts.totalTokens += totalTokens;
  const modelPrice = usage.model === null ? null : findModelPrice(usage.model);
  if (modelPrice === null) {
    amounts.unpricedTokens += totalTokens;
  } else {
    amounts.estimatedCostUsd =
      (amounts.estimatedCostUsd ?? 0) + estimateCostUsd(modelPrice, usage);
  }
}

export function buildUsageReport(
  db: DbConnection,
  query: SystemUsageReportQuery,
  now: number,
): SystemUsageReport {
  const days = PERIOD_DAYS[query.days];
  const totals = emptyAmounts();
  const rowsById = new Map<string | null, SystemUsageReportRow>();
  for (const usage of sumTurnTokenUsage(db, {
    createdFrom: now - days * DAY_MS,
  })) {
    const identity =
      query.by === "model"
        ? { id: usage.model, name: usage.model }
        : { id: usage.projectId, name: usage.projectName };
    const row = rowsById.get(identity.id) ?? { ...identity, ...emptyAmounts() };
    addUsage(row, usage);
    addUsage(totals, usage);
    rowsById.set(identity.id, row);
  }
  return {
    days,
    by: query.by,
    trackedSince: getTurnTokenUsageTrackedSince(db),
    pricesCheckedAt: MODEL_PRICES_CHECKED_AT,
    rows: [...rowsById.values()].sort(
      (left, right) => right.totalTokens - left.totalTokens,
    ),
    totals,
  };
}
