import { turnTokenUsage } from "@pult/db";
import type { SystemUsageReport } from "@pult/server-contract";
import { describe, expect, it } from "vitest";
import { PERIODIC_SWEEP_JOBS } from "../../src/services/system/periodic-sweeps.js";
import { readJson } from "../helpers/json.js";
import { seedHost, seedProjectWithSource } from "../helpers/seed.js";
import { withTestHarness, type TestAppHarness } from "../helpers/test-app.js";

const DAY_MS = 24 * 60 * 60_000;

interface UsageFixture {
  turnId: string;
  projectId: string;
  model: string | null;
  inputTokens: number;
  ageDays?: number;
}

function insertUsage(harness: TestAppHarness, usage: UsageFixture): void {
  const createdAt = Date.now() - (usage.ageDays ?? 0) * DAY_MS;
  harness.db
    .insert(turnTokenUsage)
    .values({
      threadId: "thr_usage",
      turnId: usage.turnId,
      providerThreadId: "",
      projectId: usage.projectId,
      providerId: "claude-code",
      model: usage.model,
      inputTokens: usage.inputTokens,
      cacheReadTokens: 0,
      cacheWriteShortTokens: 0,
      cacheWriteLongTokens: 0,
      outputTokens: 0,
      lastTotalTokens: usage.inputTokens,
      createdAt,
      updatedAt: createdAt,
    })
    .run();
}

async function requestReport(
  harness: TestAppHarness,
  query: string,
): Promise<SystemUsageReport> {
  const response = await harness.app.request(
    `/api/v1/system/usage-report${query}`,
  );
  expect(response.status).toBe(200);
  return (await readJson(response)) as SystemUsageReport;
}

function seedOrchard(harness: TestAppHarness): string {
  const host = seedHost(harness.deps);
  return seedProjectWithSource(harness.deps, {
    hostId: host.id,
    name: "Orchard",
  }).project.id;
}

describe("GET /api/v1/system/usage-report", () => {
  it("по умолчанию отдаёт расход по моделям за 7 дней, крупные строки первыми", async () => {
    await withTestHarness(async (harness) => {
      const projectId = seedOrchard(harness);
      insertUsage(harness, {
        turnId: "turn-1",
        projectId,
        model: "claude-sonnet-5-6",
        inputTokens: 1_000_000,
      });
      insertUsage(harness, {
        turnId: "turn-2",
        projectId,
        model: "claude-opus-5-6",
        inputTokens: 2_000_000,
      });
      insertUsage(harness, {
        turnId: "turn-3",
        projectId,
        model: "claude-opus-5-6",
        inputTokens: 5_000_000,
        ageDays: 8,
      });

      const report = await requestReport(harness, "");
      expect(report).toMatchObject({
        days: 7,
        by: "model",
        pricesCheckedAt: "2026-12-30",
        rows: [
          {
            id: "claude-opus-5-6",
            name: "claude-opus-5-6",
            totalTokens: 2_000_000,
            estimatedCostUsd: 8,
            unpricedTokens: 0,
          },
          { id: "claude-sonnet-5-6", estimatedCostUsd: 2 },
        ],
        totals: { totalTokens: 3_000_000, estimatedCostUsd: 10 },
      });
      expect(report.trackedSince).toBeLessThan(Date.now() - 7 * DAY_MS);
      expect(
        (await requestReport(harness, "?days=30")).totals.totalTokens,
      ).toBe(8_000_000);
    });
  });

  it("по проекту складывает известные цены и отдельно считает токены без цены", async () => {
    await withTestHarness(async (harness) => {
      const projectId = seedOrchard(harness);
      insertUsage(harness, {
        turnId: "turn-1",
        projectId,
        model: "claude-opus-5-6",
        inputTokens: 1_000_000,
      });
      insertUsage(harness, {
        turnId: "turn-2",
        projectId,
        model: "model-x",
        inputTokens: 500,
      });
      insertUsage(harness, {
        turnId: "turn-3",
        projectId: "proj_removed",
        model: null,
        inputTokens: 70,
      });

      expect(await requestReport(harness, "?by=project")).toMatchObject({
        rows: [
          {
            id: projectId,
            name: "Orchard",
            estimatedCostUsd: 4,
            unpricedTokens: 500,
          },
          {
            id: "proj_removed",
            name: null,
            estimatedCostUsd: null,
            unpricedTokens: 70,
          },
        ],
        totals: { estimatedCostUsd: 4, unpricedTokens: 570 },
      });
    });
  });

  it("отдаёт пустой отчёт, когда расхода нет", async () => {
    await withTestHarness(async (harness) => {
      expect(await requestReport(harness, "?days=90")).toMatchObject({
        days: 90,
        trackedSince: null,
        rows: [],
        totals: { totalTokens: 0, estimatedCostUsd: null },
      });
    });
  });

  it.each(["?days=14", "?by=thread"])(
    "отклоняет неверный запрос %s",
    async (query) => {
      await withTestHarness(async (harness) => {
        const response = await harness.app.request(
          `/api/v1/system/usage-report${query}`,
        );

        expect(response.status).toBe(400);
        expect(await readJson(response)).toMatchObject({
          code: "invalid_request",
        });
      });
    },
  );

  it("очищает записи старше 90 дней", async () => {
    await withTestHarness(async (harness) => {
      const projectId = seedOrchard(harness);
      for (const ageDays of [89, 91]) {
        insertUsage(harness, {
          turnId: `turn-${ageDays}`,
          projectId,
          model: "claude-opus-5-6",
          inputTokens: 1,
          ageDays,
        });
      }
      const job = PERIODIC_SWEEP_JOBS.find(
        (candidate) => candidate.name === "turn-token-usage-prune",
      );
      if (job === undefined) throw new Error("Expected the prune job");
      const now = Date.now();
      const sweep = job.sweep(
        {
          ...harness.deps,
          pluginSchedules: harness.pluginService,
          plugins: harness.pluginService,
        },
        now,
      );
      await sweep.run(harness.deps, now);

      expect(
        harness.db
          .select()
          .from(turnTokenUsage)
          .all()
          .map((row) => row.turnId),
      ).toEqual(["turn-89"]);
    });
  });
});
