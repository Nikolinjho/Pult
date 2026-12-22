import { describe, expect, it } from "vitest";
import {
  allocateCategoryCells,
  calculateContextWindowUsagePercent,
  CONTEXT_METER_CELL_COUNT,
  contextWindowTone,
  formatUsageCost,
} from "./thread-context-window-usage";

describe("calculateContextWindowUsagePercent", () => {
  it.each([
    { usedTokens: 1000, modelContextWindow: 10000, expected: 10 },
    { usedTokens: 1234, modelContextWindow: 10000, expected: 12 },
    { usedTokens: 15000, modelContextWindow: 10000, expected: 100 },
    { usedTokens: 1000, modelContextWindow: 0, expected: 0 },
  ])(
    "reports $usedTokens of $modelContextWindow tokens as $expected%",
    ({ usedTokens, modelContextWindow, expected }) => {
      expect(
        calculateContextWindowUsagePercent({
          usedTokens,
          modelContextWindow,
          estimated: false,
        }),
      ).toBe(expected);
    },
  );
});

describe("formatUsageCost", () => {
  it("formats a reported session cost with two decimals", () => {
    expect(formatUsageCost({ amount: 1.5, currency: "USD" })).toMatch(/1\.50/);
  });
});

describe("allocateCategoryCells", () => {
  it("заполняет шкалу пропорционально и не теряет мелкие категории", () => {
    const cells = allocateCategoryCells([180_000, 2_000, 0, 500], 1_000_000);
    expect(cells).toEqual([7, 1, 0, 1]);
  });

  it("отдаёт штрихи самым крупным категориям, когда всем места не хватает", () => {
    expect(allocateCategoryCells([100, 300, 200], 15_000)).toEqual([0, 1, 1]);
  });

  it("не выходит за шкалу при переполнении и не заполняет пустую", () => {
    const full = allocateCategoryCells([300_000, 100_000], 200_000);
    expect(full.reduce((sum, count) => sum + count, 0)).toBe(
      CONTEXT_METER_CELL_COUNT,
    );
    expect(allocateCategoryCells([0, 0], 200_000)).toEqual([0, 0]);
    expect(allocateCategoryCells([], 200_000)).toEqual([]);
  });
});

describe("contextWindowTone", () => {
  const usage = (usedTokens: number) => ({
    usedTokens,
    modelContextWindow: 200_000,
    estimated: false,
  });

  it("считает предупреждение от порога автосжатия, если он известен", () => {
    expect(contextWindowTone(usage(89_000), 100_000)).toBe("normal");
    expect(contextWindowTone(usage(90_000), 100_000)).toBe("warning");
  });

  it("без порога сравнивает расход с размером окна", () => {
    expect(contextWindowTone(usage(140_000), null)).toBe("normal");
    expect(contextWindowTone(usage(150_000), null)).toBe("warning");
    expect(contextWindowTone(usage(180_000), null)).toBe("critical");
  });
});
