import type { InterfaceLanguage } from "@pult/domain";
import { useLanguage } from "@/lib/i18n";

type DateLocale = "ru" | undefined;

function dateLocale(language: InterfaceLanguage): DateLocale {
  return language === "ru" ? "ru" : undefined;
}

function formatMessageDay(date: Date, now: Date, locale: DateLocale): string {
  if (date.toDateString() === now.toDateString()) {
    return locale === "ru" ? "Сегодня" : "Today";
  }
  return date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

function formatClockTime(date: Date, locale: DateLocale): string {
  return date.toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatShortMessageTime(
  timestamp: number,
  now: Date,
  language: InterfaceLanguage,
): string {
  const locale = dateLocale(language);
  const date = new Date(timestamp);
  const time = formatClockTime(date, locale);
  return date.toDateString() === now.toDateString()
    ? time
    : `${formatMessageDay(date, now, locale)}, ${time}`;
}

export function formatDayMessageTime(
  timestamp: number,
  now: Date,
  language: InterfaceLanguage,
): string {
  const locale = dateLocale(language);
  const date = new Date(timestamp);
  return `${formatMessageDay(date, now, locale)}, ${formatClockTime(date, locale)}`;
}

export function MessageTime({
  timestamp,
  label,
  className,
}: {
  timestamp: number;
  label: string;
  className?: string;
}) {
  const locale = dateLocale(useLanguage());
  const date = new Date(timestamp);
  return (
    <time
      className={className}
      dateTime={date.toISOString()}
      title={date.toLocaleString(locale, {
        dateStyle: "full",
        timeStyle: "long",
      })}
    >
      {label}
    </time>
  );
}
