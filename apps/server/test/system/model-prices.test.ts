import { describe, expect, it } from "vitest";
import {
  estimateCostUsd,
  findModelPrice,
} from "../../src/services/system/model-prices.js";

describe("цены моделей", () => {
  it("складывает стоимость всех частей хода", () => {
    const price = findModelPrice("claude-opus-5-6");
    if (price === null) throw new Error("Expected a price");

    expect(
      estimateCostUsd(price, {
        inputTokens: 1_000_000,
        cacheReadTokens: 10_000_000,
        cacheWriteShortTokens: 0,
        cacheWriteLongTokens: 1_000_000,
        outputTokens: 100_000,
      }),
    ).toBeCloseTo(16, 10);
  });

  it.each([
    ["claude-opus-5-6[1m]", "claude-opus-5-6"],
    ["claude-haiku-4-5-20251001", "claude-haiku-4-5"],
    ["anthropic/claude-opus-5-6", "claude-opus-5-6"],
    ["openai-codex/gpt-6-sol", "gpt-6-sol"],
  ])("находит цену %s как у %s", (variant, model) => {
    expect(findModelPrice(variant)).not.toBeNull();
    expect(findModelPrice(variant)).toEqual(findModelPrice(model));
  });

  it.each(["model-x", "openrouter/anthropic/claude-opus-5-6", "claude-opus"])(
    "не выдумывает цену для %s",
    (model) => {
      expect(findModelPrice(model)).toBeNull();
    },
  );
});
