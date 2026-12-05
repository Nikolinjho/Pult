import { describe, expect, it } from "vitest";
import { DEFAULT_SNOOZE_PRESETS } from "@pult/domain";
import {
  formatSnoozeWakeTime,
  listSnoozeMenuOptions,
  resolveSnoozePreset,
  snoozePresetLabel,
} from "./snooze-time";

const WEDNESDAY_NOON = new Date(2026, 7, 26, 12, 0, 0, 0).getTime();
const WEDNESDAY_EVENING = new Date(2026, 7, 26, 19, 30, 0, 0).getTime();
const MONDAY_MORNING = new Date(2026, 7, 24, 8, 0, 0, 0).getTime();

function local(day: number, hour: number, minute = 0): number {
  return new Date(2026, 7, day, hour, minute, 0, 0).getTime();
}

describe("время пробуждения отложенного треда", () => {
  it("считает длительность от текущего момента", () => {
    expect(
      resolveSnoozePreset({ kind: "after", minutes: 90 }, WEDNESDAY_NOON),
    ).toBe(WEDNESDAY_NOON + 90 * 60_000);
  });

  it("переносит «сегодня» на завтра, когда время уже прошло", () => {
    const preset = { kind: "at", day: "today", time: "18:00" } as const;
    expect(resolveSnoozePreset(preset, WEDNESDAY_NOON)).toBe(local(26, 18));
    expect(snoozePresetLabel(preset, WEDNESDAY_NOON)).toBe("Today at 18:00");
    expect(resolveSnoozePreset(preset, WEDNESDAY_EVENING)).toBe(local(27, 18));
    expect(snoozePresetLabel(preset, WEDNESDAY_EVENING)).toBe(
      "Tomorrow at 18:00",
    );
  });

  it("выбирает следующий день недели, а в тот же день — через неделю", () => {
    const preset = { kind: "at", day: "monday", time: "09:00" } as const;
    expect(resolveSnoozePreset(preset, WEDNESDAY_NOON)).toBe(local(31, 9));
    expect(resolveSnoozePreset(preset, MONDAY_MORNING)).toBe(local(31, 9));
    expect(snoozePresetLabel(preset, WEDNESDAY_NOON)).toBe(
      "Next Monday at 9:00",
    );
  });

  it("строит меню из пресетов по умолчанию без повторов", () => {
    const options = listSnoozeMenuOptions(
      [...DEFAULT_SNOOZE_PRESETS, { kind: "at", day: "tomorrow", time: "09:00" }],
      WEDNESDAY_NOON,
    );
    expect(options.map((option) => option.label)).toEqual([
      "In 1 hour",
      "Today at 18:00",
      "Tomorrow at 9:00",
      "Next Monday at 9:00",
    ]);
  });

  it("подписывает время пробуждения относительно сегодняшнего дня", () => {
    expect(formatSnoozeWakeTime(local(26, 18), WEDNESDAY_NOON)).toBe("18:00");
    expect(formatSnoozeWakeTime(local(27, 9), WEDNESDAY_NOON)).toBe(
      "Tomorrow 9:00",
    );
    expect(formatSnoozeWakeTime(local(31, 9), WEDNESDAY_NOON)).toBe("Mon 9:00");
    expect(formatSnoozeWakeTime(local(5, 9) + 31 * 86_400_000, WEDNESDAY_NOON)).toMatch(
      /^Sep \d+ 9:00$/,
    );
  });
});
