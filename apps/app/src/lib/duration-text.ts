import type { InterfaceLanguage } from "@pult/domain";
import { durationToCompactString } from "@pult/thread-view";

const RUSSIAN_UNITS: Readonly<Record<string, string>> = {
  ms: "\u00a0мс",
  s: "\u00a0с",
  m: "\u00a0мин",
  h: "\u00a0ч",
};

export function durationText(
  durationMs: number,
  language: InterfaceLanguage,
): string {
  const text = durationToCompactString(durationMs);
  return language === "ru"
    ? text.replace(/ms|h|m|s/gu, (unit) => RUSSIAN_UNITS[unit] ?? unit)
    : text;
}
