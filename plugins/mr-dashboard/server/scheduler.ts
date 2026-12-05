import type { PluginLogger } from "@pult/plugin-sdk";
import { FAST_REFRESH_INTERVAL_MS, type SyncResult } from "../contract.js";
import type { SyncEngine } from "./sync.js";
import { toSourceError } from "./sync.js";

export type TickPlan =
  | { kind: "full" }
  | { kind: "fast" }
  | { kind: "wait"; delayMs: number };

export function planTick(input: {
  now: number;
  lastFullAt: number | null;
  lastFastAt: number;
  intervalMs: number;
  hasActivePipelines: boolean;
}): TickPlan {
  if (input.lastFullAt === null) return { kind: "full" };
  const fullDue = input.lastFullAt + input.intervalMs;
  if (input.now >= fullDue) return { kind: "full" };
  if (!input.hasActivePipelines)
    return { kind: "wait", delayMs: fullDue - input.now };
  const fastDue = input.lastFastAt + FAST_REFRESH_INTERVAL_MS;
  if (input.now >= fastDue) return { kind: "fast" };
  return { kind: "wait", delayMs: Math.min(fullDue, fastDue) - input.now };
}

export interface SyncScheduler {
  run(signal: AbortSignal): Promise<void>;
  syncNow(): Promise<SyncResult>;
  wake(): void;
}

export function createSyncScheduler(options: {
  engine: SyncEngine;
  intervalMs: () => Promise<number>;
  hasActivePipelines: () => boolean;
  now: () => number;
  log: PluginLogger;
}): SyncScheduler {
  let lastFullAt: number | null = null;
  let lastFastAt = 0;
  let wakeUp: (() => void) | null = null;

  function wake(): void {
    const resolve = wakeUp;
    wakeUp = null;
    resolve?.();
  }

  async function full(): Promise<SyncResult> {
    const startedAt = options.now();
    try {
      return await options.engine.syncAll();
    } finally {
      lastFullAt = startedAt;
      lastFastAt = options.now();
    }
  }

  function sleep(delayMs: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        if (wakeUp === finish) wakeUp = null;
        resolve();
      };
      const timer = setTimeout(finish, Math.max(0, delayMs));
      signal.addEventListener("abort", finish, { once: true });
      wakeUp = finish;
    });
  }

  return {
    async run(signal) {
      while (!signal.aborted) {
        const plan = planTick({
          now: options.now(),
          lastFullAt,
          lastFastAt,
          intervalMs: await options.intervalMs(),
          hasActivePipelines: options.hasActivePipelines(),
        });
        try {
          if (plan.kind === "full") {
            await full();
            continue;
          }
          if (plan.kind === "fast") {
            lastFastAt = options.now();
            await options.engine.refreshActivePipelines();
            continue;
          }
        } catch (error) {
          options.log.warn(`sync tick failed: ${toSourceError(error).message}`);
          lastFastAt = options.now();
        }
        if (signal.aborted) break;
        if (plan.kind === "wait") await sleep(plan.delayMs, signal);
      }
    },
    async syncNow() {
      const result = await full();
      wake();
      return result;
    },
    wake,
  };
}
