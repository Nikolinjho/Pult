import { describe, expect, it } from "vitest";
import { planTick } from "./scheduler";

describe("расписание синхронизации", () => {
  it("сразу делает полную синхронизацию при старте", () => {
    expect(
      planTick({
        now: 0,
        lastFullAt: null,
        lastFastAt: 0,
        intervalMs: 120_000,
        hasActivePipelines: false,
      }),
    ).toEqual({ kind: "full" });
  });

  it("ждёт до следующей полной синхронизации без запущенных пайплайнов", () => {
    expect(
      planTick({
        now: 10_000,
        lastFullAt: 0,
        lastFastAt: 0,
        intervalMs: 120_000,
        hasActivePipelines: false,
      }),
    ).toEqual({ kind: "wait", delayMs: 110_000 });
  });

  it("обновляет запущенные пайплайны каждые 30 секунд", () => {
    expect(
      planTick({
        now: 31_000,
        lastFullAt: 0,
        lastFastAt: 0,
        intervalMs: 120_000,
        hasActivePipelines: true,
      }),
    ).toEqual({ kind: "fast" });
    expect(
      planTick({
        now: 40_000,
        lastFullAt: 0,
        lastFastAt: 31_000,
        intervalMs: 120_000,
        hasActivePipelines: true,
      }),
    ).toEqual({ kind: "wait", delayMs: 21_000 });
  });

  it("полная синхронизация важнее быстрой, когда подошли обе", () => {
    expect(
      planTick({
        now: 300_000,
        lastFullAt: 0,
        lastFastAt: 0,
        intervalMs: 120_000,
        hasActivePipelines: true,
      }),
    ).toEqual({ kind: "full" });
  });
});
