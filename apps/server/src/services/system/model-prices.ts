export const MODEL_PRICES_CHECKED_AT = "2026-12-30";

const TOKENS_PER_PRICE_UNIT = 1_000_000;

export interface ModelPrice {
  input: number;
  cacheRead: number;
  cacheWriteShort: number;
  cacheWriteLong: number;
  output: number;
}

export interface PricedTokens {
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteShortTokens: number;
  cacheWriteLongTokens: number;
  outputTokens: number;
}

function price(
  input: number,
  cacheRead: number,
  cacheWriteShort: number,
  cacheWriteLong: number,
  output: number,
): ModelPrice {
  return { input, cacheRead, cacheWriteShort, cacheWriteLong, output };
}

const MODEL_PRICES: ReadonlyMap<string, ModelPrice> = new Map([
  ["claude-fable-5-2", price(8, 0.2, 10, 16, 40)],
  ["claude-fable-5-1", price(10, 0.25, 12.5, 20, 50)],
  ["claude-opus-5-6", price(4, 0.2, 5, 8, 20)],
  ["claude-opus-5-5", price(4, 0.2, 5, 8, 20)],
  ["claude-opus-5", price(5, 0.5, 6.25, 10, 25)],
  ["claude-sonnet-5-6", price(2, 0.1, 2.5, 4, 10)],
  ["claude-sonnet-5-5", price(2, 0.1, 2.5, 4, 10)],
  ["claude-sonnet-5", price(2, 0.2, 2.5, 4, 10)],
  ["claude-haiku-5-5", price(0.1, 0.01, 0.125, 0.2, 0.5)],
  ["claude-haiku-4-5", price(1, 0.1, 1.25, 2, 5)],
  ["gpt-6.3-astra", price(8, 0.4, 10, 20, 40)],
  ["gpt-6.2-astra", price(8, 0.4, 10, 20, 40)],
  ["gpt-6-astra", price(10, 1, 12.5, 25, 50)],
  ["gpt-6.2-sol", price(2, 0.1, 2.5, 5, 10)],
  ["gpt-6.1-sol", price(2, 0.1, 2.5, 5, 10)],
  ["gpt-6-sol", price(2, 0.2, 2.5, 5, 10)],
  ["gpt-6.1-terra", price(1, 0.05, 1.25, 2.5, 5)],
  ["gpt-6-luna", price(0.1, 0.01, 0.125, 0.25, 0.5)],
]);

const FIRST_PARTY_ROUTE = /^(?:anthropic|openai|openai-codex)\//u;
const CONTEXT_VARIANT = /\[1m\]$/u;
const RELEASE_DATE = /-\d{8}$/u;

export function findModelPrice(model: string): ModelPrice | null {
  return (
    MODEL_PRICES.get(
      model
        .replace(FIRST_PARTY_ROUTE, "")
        .replace(CONTEXT_VARIANT, "")
        .replace(RELEASE_DATE, ""),
    ) ?? null
  );
}

export function estimateCostUsd(
  modelPrice: ModelPrice,
  tokens: PricedTokens,
): number {
  return (
    (tokens.inputTokens * modelPrice.input +
      tokens.cacheReadTokens * modelPrice.cacheRead +
      tokens.cacheWriteShortTokens * modelPrice.cacheWriteShort +
      tokens.cacheWriteLongTokens * modelPrice.cacheWriteLong +
      tokens.outputTokens * modelPrice.output) /
    TOKENS_PER_PRICE_UNIT
  );
}
