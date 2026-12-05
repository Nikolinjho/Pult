import { describe, expect, it } from "vitest";
import { formatRowRelativeTime } from "./RowRelativeTime.js";

const NOW = Date.UTC(2026, 5, 15, 12, 0, 0);
const MINUTE = 60_000;

describe("относительное время в строке треда", () => {
  it.each([
    [30_000, "now"],
    [5 * MINUTE, "5m"],
    [3 * 60 * MINUTE, "3h"],
    [2 * 24 * 60 * MINUTE, "2d"],
    [10 * 24 * 60 * MINUTE, "1w"],
  ])("через %i мс показывает %s", (elapsed, label) => {
    expect(formatRowRelativeTime(NOW - elapsed, NOW)).toBe(label);
  });

  it("для старых тредов показывает дату вместо счётчика", () => {
    expect(formatRowRelativeTime(NOW - 60 * 24 * 60 * MINUTE, NOW)).not.toMatch(
      /^\d+[mhdw]$/,
    );
  });
});
