import { useEffect, useState } from "react";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

export function formatRowRelativeTime(timestamp: number, now: number): string {
  const elapsed = now - timestamp;
  if (elapsed < MINUTE_MS) return "now";
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)}m`;
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)}h`;
  if (elapsed < WEEK_MS) return `${Math.floor(elapsed / DAY_MS)}d`;
  if (elapsed < 5 * WEEK_MS) return `${Math.floor(elapsed / WEEK_MS)}w`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function useMinuteClock(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const interval = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(interval);
  }, [enabled]);
  return now;
}

export function RowRelativeTime({
  timestamp,
  now: fixedNow,
}: {
  timestamp: number;
  now?: number;
}) {
  const clockNow = useMinuteClock(fixedNow === undefined);
  const now = fixedNow ?? clockNow;
  const date = new Date(timestamp);
  return (
    <time
      dateTime={date.toISOString()}
      title={`Updated · ${date.toLocaleString()}`}
      className="shrink-0 text-2xs text-subtle-foreground tabular-nums"
    >
      {formatRowRelativeTime(timestamp, now)}
    </time>
  );
}
