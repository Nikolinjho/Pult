import type { InterfaceLanguage } from "@pult/domain";
import type { ThreadContextWindowUsage } from "@pult/server-contract";

const compactOptions = {
  notation: "compact",
  maximumFractionDigits: 0,
} satisfies Intl.NumberFormatOptions;
const tokenFormatters = {
  en: new Intl.NumberFormat("en-US", compactOptions),
  ru: new Intl.NumberFormat("ru-RU", compactOptions),
};

export function contextWindowFillPercent(
  usage: ThreadContextWindowUsage,
): number {
  if (usage.modelContextWindow <= 0) return 0;
  const ratio = usage.usedTokens / usage.modelContextWindow;
  return Math.min(Math.max(ratio, 0), 1) * 100;
}

export function calculateContextWindowUsagePercent(
  usage: ThreadContextWindowUsage,
): number {
  return Math.round(contextWindowFillPercent(usage));
}

export function formatCompactTokenCount(
  value: number,
  language: InterfaceLanguage = "en",
): string {
  const safeValue = Math.max(0, Math.round(value));
  return tokenFormatters[language].format(safeValue).toLowerCase();
}

export function formatCategoryTokenCount(
  value: number,
  language: InterfaceLanguage,
): string {
  return new Intl.NumberFormat(language === "ru" ? "ru-RU" : "en-US", {
    notation: "compact",
    maximumFractionDigits: value < 100_000 ? 1 : 0,
  })
    .format(value)
    .toLowerCase();
}

export const CONTEXT_METER_CELL_COUNT = 50;

const COMPACTION_WARNING_RATIO = 0.9;

export type ContextWindowTone = "normal" | "warning" | "critical";

export function contextWindowTone(
  usage: ThreadContextWindowUsage,
  thresholdTokens: number | null,
): ContextWindowTone {
  if (thresholdTokens !== null) {
    return usage.usedTokens >= thresholdTokens * COMPACTION_WARNING_RATIO
      ? "warning"
      : "normal";
  }
  const usedPercent = calculateContextWindowUsagePercent(usage);
  if (usedPercent >= 90) return "critical";
  return usedPercent >= 75 ? "warning" : "normal";
}

export function countFilledCells(tokens: number, capacity: number): number {
  if (tokens <= 0 || capacity <= 0) return 0;
  return Math.min(
    CONTEXT_METER_CELL_COUNT,
    Math.max(1, Math.round((tokens / capacity) * CONTEXT_METER_CELL_COUNT)),
  );
}

export function allocateCategoryCells(
  tokens: readonly number[],
  capacity: number,
): number[] {
  const total = tokens.reduce((sum, value) => sum + value, 0);
  const filled = countFilledCells(total, capacity);
  const cells = tokens.map(() => 0);
  const byTokens = tokens
    .map((value, index) => ({ value, index }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value);
  for (const { index } of byTokens.slice(0, filled)) cells[index] = 1;
  let rest = filled - Math.min(filled, byTokens.length);
  while (rest > 0) {
    let neediest = byTokens[0]!.index;
    let largestDeficit = -Infinity;
    for (const { value, index } of byTokens) {
      const deficit = (value / total) * filled - cells[index]!;
      if (deficit > largestDeficit) {
        largestDeficit = deficit;
        neediest = index;
      }
    }
    cells[neediest]! += 1;
    rest -= 1;
  }
  return cells;
}

export function formatUsageCost(
  cost: { amount: number; currency: string },
  language?: InterfaceLanguage,
): string {
  try {
    return new Intl.NumberFormat(language, {
      style: "currency",
      currency: cost.currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: cost.amount < 1 ? 4 : 2,
    }).format(cost.amount);
  } catch {
    return `${cost.amount} ${cost.currency}`;
  }
}
