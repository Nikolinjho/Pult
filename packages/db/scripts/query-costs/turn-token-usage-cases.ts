import {
  getTurnTokenUsageTrackedSince,
  pruneTurnTokenUsage,
  recordTurnTokenUsage,
  sumTurnTokenUsage,
  TURN_TOKEN_USAGE_RETENTION_MS,
} from "../../src/data/turn-token-usage.js";
import { turnTokenUsage } from "../../src/schema.js";
import { registerCostGroup, scaled, type QueryCostCase } from "./case.js";

const USAGE = "packages/db/src/data/turn-token-usage.ts";
const RECORDED_TURNS = 20_000;
const TURNS_PER_THREAD = 100;
const TURNS_PER_BATCH = 500;
const PRUNE_BATCH = 100;
const DAY_MS = 24 * 60 * 60_000;

const CASES: readonly QueryCostCase[] = [
  {
    name: `${USAGE}#recordTurnTokenUsage`,
    run: (db, fixture) =>
      db.transaction((tx) => {
        const breakdown = {
          totalTokens: 100,
          inputTokens: 90,
          cachedInputTokens: 0,
          outputTokens: 10,
          reasoningOutputTokens: 0,
        };
        recordTurnTokenUsage(tx, {
          threadId: fixture.liveTurn.threadId,
          turnId: fixture.liveTurn.turnId,
          providerThreadId: fixture.liveTurn.providerThreadId,
          data: JSON.stringify({
            tokenUsage: {
              total: breakdown,
              last: breakdown,
              modelContextWindow: null,
            },
          }),
          now: Date.now(),
          resolveModel: () => "model-a",
        });
      }),
  },
  {
    name: `${USAGE}#pruneTurnTokenUsage`,
    run: (db) =>
      pruneTurnTokenUsage(db, {
        createdBefore: Date.now() - TURN_TOKEN_USAGE_RETENTION_MS,
        limit: PRUNE_BATCH,
      }),
  },
  {
    name: `${USAGE}#getTurnTokenUsageTrackedSince`,
    run: (db) => getTurnTokenUsageTrackedSince(db),
  },
  {
    name: `${USAGE}#sumTurnTokenUsage`,
    growsWith: {
      history:
        "Sums every turn recorded in the reported period, and the seed grows the turns recorded in it",
    },
    run: (db) =>
      sumTurnTokenUsage(db, {
        createdFrom: Date.now() - TURN_TOKEN_USAGE_RETENTION_MS,
      }),
  },
];

export const TURN_TOKEN_USAGE_COST_GROUP = registerCostGroup({
  name: "turn-token-usage",
  seed: (db, fixture, scale) => {
    const turns = scaled(RECORDED_TURNS, scale);
    const now = Date.now();
    for (let start = 0; start < turns; start += TURNS_PER_BATCH) {
      db.insert(turnTokenUsage)
        .values(
          Array.from(
            { length: Math.min(TURNS_PER_BATCH, turns - start) },
            (_, offset) => {
              const index = start + offset;
              const createdAt = now - (index % 100) * DAY_MS;
              return {
                threadId: `thr_usage_${Math.floor(index / TURNS_PER_THREAD)}`,
                turnId: `turn_usage_${index}`,
                providerThreadId: "",
                projectId: fixture.projectId,
                providerId: "query-costs",
                model: `model-${index % 5}`,
                inputTokens: 1,
                cacheReadTokens: 1,
                cacheWriteShortTokens: 1,
                cacheWriteLongTokens: 1,
                outputTokens: 1,
                lastTotalTokens: 5,
                createdAt,
                updatedAt: createdAt,
              };
            },
          ),
        )
        .run();
    }
    return undefined;
  },
  cases: CASES,
});
