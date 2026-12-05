import type { SnoozePreset, SnoozePresetDay } from "@pult/domain";

const MINUTE_MS = 60_000;

const WEEKDAY_INDEX = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
} satisfies Record<Exclude<SnoozePresetDay, "today" | "tomorrow">, number>;

const WEEKDAY_LABEL = {
  sunday: "Sunday",
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
} satisfies Record<keyof typeof WEEKDAY_INDEX, string>;

export function parsePresetTime(time: string): {
  hour: number;
  minute: number;
} {
  const [hour = "0", minute = "0"] = time.split(":");
  return {
    hour: Number.parseInt(hour, 10),
    minute: Number.parseInt(minute, 10),
  };
}

function atLocalTime(now: number, dayOffset: number, time: string): number {
  const { hour, minute } = parsePresetTime(time);
  const date = new Date(now);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

function dayOffsetFor(day: SnoozePresetDay, now: number, time: string) {
  if (day === "today") {
    return atLocalTime(now, 0, time) > now ? 0 : 1;
  }
  if (day === "tomorrow") return 1;
  const today = new Date(now).getDay();
  const offset = (WEEKDAY_INDEX[day] - today + 7) % 7;
  return offset === 0 ? 7 : offset;
}

export function resolveSnoozePreset(preset: SnoozePreset, now: number): number {
  if (preset.kind === "after") return now + preset.minutes * MINUTE_MS;
  return atLocalTime(now, dayOffsetFor(preset.day, now, preset.time), preset.time);
}

function formatPresetTime(time: string): string {
  const { hour, minute } = parsePresetTime(time);
  return `${hour}:${String(minute).padStart(2, "0")}`;
}

export function formatSnoozeDuration(minutes: number): string {
  if (minutes % (60 * 24) === 0) {
    const days = minutes / (60 * 24);
    return days === 1 ? "1 day" : `${days} days`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

export function snoozePresetLabel(preset: SnoozePreset, now: number): string {
  if (preset.kind === "after") {
    return `In ${formatSnoozeDuration(preset.minutes)}`;
  }
  const time = formatPresetTime(preset.time);
  if (preset.day === "today") {
    return dayOffsetFor("today", now, preset.time) === 0
      ? `Today at ${time}`
      : `Tomorrow at ${time}`;
  }
  if (preset.day === "tomorrow") return `Tomorrow at ${time}`;
  return `Next ${WEEKDAY_LABEL[preset.day]} at ${time}`;
}

export interface SnoozeMenuOption {
  id: string;
  label: string;
  until: number;
}

export function listSnoozeMenuOptions(
  presets: readonly SnoozePreset[],
  now: number,
): SnoozeMenuOption[] {
  const seen = new Set<number>();
  const options: SnoozeMenuOption[] = [];
  presets.forEach((preset, index) => {
    const until = resolveSnoozePreset(preset, now);
    if (until <= now || seen.has(until)) return;
    seen.add(until);
    options.push({
      id: `preset:${index}`,
      label: snoozePresetLabel(preset, now),
      until,
    });
  });
  return options;
}

export function formatSnoozeWakeTime(at: number, now: number): string {
  const date = new Date(at);
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  const startOfDay = (value: number) => {
    const day = new Date(value);
    day.setHours(0, 0, 0, 0);
    return day.getTime();
  };
  const days = Math.round((startOfDay(at) - startOfDay(now)) / (24 * 60 * MINUTE_MS));
  if (days <= 0) return time;
  if (days === 1) return `Tomorrow ${time}`;
  if (days < 7) {
    return `${date.toLocaleDateString("en-US", { weekday: "short" })} ${time}`;
  }
  return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${time}`;
}
