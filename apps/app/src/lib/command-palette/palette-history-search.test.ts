import { describe, expect, it } from "vitest";
import {
  formatMatchPercent,
  historySearchNotice,
  historyTimeRangeSince,
} from "./palette-history-search";

const NOW = Date.parse("2026-12-01T12:00:00Z");

describe("вспомогательные функции поиска по истории", () => {
  it("переводит диапазон времени в метку since", () => {
    expect(historyTimeRangeSince("any", NOW)).toBeNull();
    expect(historyTimeRangeSince("day", NOW)).toBe(NOW - 86_400_000);
    expect(historyTimeRangeSince("week", NOW)).toBe(NOW - 7 * 86_400_000);
  });

  it("форматирует совпадение в процентах в пределах 0–100", () => {
    expect(formatMatchPercent(0.914)).toBe("91% match");
    expect(formatMatchPercent(1.2)).toBe("100% match");
    expect(formatMatchPercent(-0.1)).toBe("0% match");
  });

  it("выбирает подсказку: настройка, ошибка, индексация или ничего", () => {
    expect(
      historySearchNotice({
        semantic: { kind: "off", message: "Turned off" },
        index: null,
      }),
    ).toEqual({ kind: "setup", message: "Turned off" });
    expect(
      historySearchNotice({
        semantic: { kind: "failed", message: "quota" },
        index: { indexedMessages: 1, totalMessages: 2 },
      }),
    ).toEqual({ kind: "error", message: "quota" });
    expect(
      historySearchNotice({
        semantic: { kind: "ready", serviceName: "Vectors" },
        index: { indexedMessages: 1, totalMessages: 2 },
      }),
    ).toEqual({ kind: "indexing", indexed: 1, total: 2 });
    expect(
      historySearchNotice({
        semantic: { kind: "ready", serviceName: "Vectors" },
        index: { indexedMessages: 2, totalMessages: 2 },
      }),
    ).toEqual({ kind: "none" });
  });
});
