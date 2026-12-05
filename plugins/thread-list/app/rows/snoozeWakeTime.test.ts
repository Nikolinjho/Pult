import { describe, expect, it } from "vitest";
import { formatSnoozeWakeTime } from "./snoozeWakeTime.js";

const NOW = new Date(2026, 7, 26, 12, 0, 0, 0).getTime();

function local(day: number, hour: number): number {
  return new Date(2026, 7, day, hour, 0, 0, 0).getTime();
}

describe("подпись времени пробуждения в строке треда", () => {
  it("показывает только время для сегодняшнего дня", () => {
    expect(formatSnoozeWakeTime(local(26, 18), NOW)).toBe("18:00");
  });

  it("называет завтрашний день и день недели в пределах недели", () => {
    expect(formatSnoozeWakeTime(local(27, 9), NOW)).toBe("Tomorrow 9:00");
    expect(formatSnoozeWakeTime(local(31, 9), NOW)).toBe("Mon 9:00");
  });

  it("показывает дату для времени дальше недели", () => {
    expect(formatSnoozeWakeTime(local(26, 9) + 14 * 86_400_000, NOW)).toBe(
      "Sep 9 9:00",
    );
  });
});
