import type { UsageWindow } from "./usage-schema.js";

export function formatUsagePercent(value: number, ru: boolean) {
  return (
    value.toLocaleString(ru ? "ru" : "en", { maximumFractionDigits: 2 }) + "%"
  );
}

export function formatMeasurementTime(time: number, ru: boolean) {
  return new Date(time).toLocaleString(ru ? "ru" : "en", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export function usageLabel(window: UsageWindow, ru: boolean) {
  if (!ru || window.kind === "custom") return window.label;
  const label = {
    "five-hour": "Лимит за 5 часов",
    weekly: "Лимит за неделю",
    daily: "Лимит за сутки",
  }[window.kind];
  return window.model ? `${label} · ${window.model}` : label;
}

export function usageBarColorClass(usedPercent: number): string {
  if (usedPercent >= 95) return "bg-destructive";
  if (usedPercent >= 80) return "bg-warning";
  return "bg-primary";
}

export function formatUsageReset(
  resetsAt: string | null,
  ru = false,
): string | null {
  if (resetsAt === null) return null;
  const reset = new Date(resetsAt);
  if (Number.isNaN(reset.getTime())) return null;
  const diffMs = reset.getTime() - Date.now();
  if (diffMs <= 0) return ru ? "Лимит сбрасывается" : "Resetting now";
  const minutes = Math.ceil(diffMs / 60_000);
  if (minutes < 60)
    return ru ? `Сброс через ${minutes} мин` : `Resets in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const remainingMinutes = minutes % 60;
    if (ru)
      return (
        `Сброс через ${hours} ч` +
        (remainingMinutes ? ` ${remainingMinutes} мин` : "")
      );
    return remainingMinutes === 0
      ? `Resets in ${hours} hr`
      : `Resets in ${hours} hr ${remainingMinutes} min`;
  }
  const withinWeek = diffMs < 7 * 24 * 60 * 60_000;
  const formatted = reset.toLocaleString(ru ? "ru" : "en", {
    weekday: withinWeek ? "short" : undefined,
    month: withinWeek ? undefined : "short",
    day: withinWeek ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return ru ? `Сброс · ${formatted}` : `Resets ${formatted}`;
}

export function formatUsdCents(
  cents: number,
  alwaysShowCents: boolean,
  ru = false,
): string {
  return new Intl.NumberFormat(ru ? "ru" : "en", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: alwaysShowCents || cents % 100 !== 0 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatResetCountdown(
  resetsAt: string | null,
  ru = false,
): string | null {
  if (resetsAt === null) return null;
  const remaining = new Date(resetsAt).getTime() - Date.now();
  if (!Number.isFinite(remaining)) return null;
  if (remaining <= 0) return ru ? "сейчас" : "now";
  const minutes = Math.ceil(remaining / 60_000);
  if (ru) {
    if (minutes < 60) return `${minutes} мин`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24)
      return `${hours} ч` + (minutes % 60 ? ` ${minutes % 60} мин` : "");
    return (
      `${Math.floor(hours / 24)} д` + (hours % 24 ? ` ${hours % 24} ч` : "")
    );
  }
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return hours % 24 === 0 ? `${days}d` : `${days}d ${hours % 24}h`;
}

export function formatTokens(tokens: number, ru: boolean): string {
  return new Intl.NumberFormat(ru ? "ru" : "en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(tokens);
}

export function formatEstimatedUsd(usd: number, ru: boolean): string {
  return usd > 0 && usd < 0.01
    ? `< ${formatUsdCents(1, true, ru)}`
    : formatUsdCents(usd * 100, true, ru);
}

export function formatReportDate(
  date: number | string,
  ru: boolean,
  timeZone?: "UTC",
): string {
  return new Date(date).toLocaleDateString(ru ? "ru" : "en", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  });
}
