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
