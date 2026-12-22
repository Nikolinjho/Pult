import type { InterfaceLanguage } from "@pult/domain";

interface FormatRelativeTimeArgs {
  language?: InterfaceLanguage;
  timestamp: number;
  now: number;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

export function formatRecentTime({
  timestamp,
  now,
  language,
}: FormatRelativeTimeArgs): string | null {
  const ru = language === "ru";
  const diffMs = now - timestamp;
  if (diffMs < MINUTE_MS) {
    return ru ? "только что" : "just now";
  }
  if (diffMs < HOUR_MS) {
    const minutes = Math.floor(diffMs / MINUTE_MS);
    return ru ? `${minutes} мин назад` : `${minutes}m ago`;
  }
  if (diffMs < DAY_MS) {
    const hours = Math.floor(diffMs / HOUR_MS);
    return ru ? `${hours} ч назад` : `${hours}h ago`;
  }
  const days = Math.floor(diffMs / DAY_MS);
  if (days === 1) {
    return ru ? "Вчера" : "Yesterday";
  }
  if (diffMs < WEEK_MS) {
    return ru ? `${days} дн. назад` : `${days}d ago`;
  }
  if (diffMs < 5 * WEEK_MS) {
    const weeks = Math.floor(diffMs / WEEK_MS);
    return ru ? `${weeks} нед. назад` : `${weeks}w ago`;
  }
  return null;
}

export function formatRelativeTime(args: FormatRelativeTimeArgs): string {
  return (
    formatRecentTime(args) ??
    new Date(args.timestamp).toLocaleDateString(args.language, {
      month: "short",
      day: "numeric",
    })
  );
}

interface FormatScheduledTimeArgs {
  language: InterfaceLanguage;
  timestamp: number;
  now: number;
}

export function formatScheduledTime({
  timestamp,
  now,
  language,
}: FormatScheduledTimeArgs): string {
  const locale = language === "ru" ? "ru" : undefined;
  const target = new Date(timestamp);
  const clock = target.toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTarget = new Date(timestamp);
  startOfTarget.setHours(0, 0, 0, 0);
  const daysAhead = Math.round(
    (startOfTarget.getTime() - startOfToday.getTime()) / DAY_MS,
  );
  if (daysAhead === 0) {
    return clock;
  }
  if (daysAhead === 1) {
    return `${language === "ru" ? "завтра" : "Tomorrow"} ${clock}`;
  }
  const date = target.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
  });
  return `${date} ${clock}`;
}
