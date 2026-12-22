import {
  toPositiveNumber,
  type ContextSnapshot,
  type ThreadUsageCost,
} from "@pult/domain";
import type { ThreadContextWindowUsage } from "@pult/server-contract";
import type { ThreadEventWithMeta } from "./build-event-projection.js";

interface ThreadContextWindowSignal {
  providerThreadId: string | null;
  snapshot: ContextSnapshot | undefined;
  estimated: boolean;
  modelContextWindow: number | null;
  usedTokens: number | null;
  cost: ThreadUsageCost | undefined;
}

function toNonNegativeNumber(value: number): number | null {
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

function decodeContextWindowSignal(
  eventWithMeta: ThreadEventWithMeta,
): ThreadContextWindowSignal | null {
  const { event } = eventWithMeta;
  if (event.type !== "thread/contextWindowUsage/updated") {
    return null;
  }
  const { contextWindowUsage } = event;
  return {
    providerThreadId: event.providerThreadId,
    snapshot: contextWindowUsage.snapshot,
    usedTokens:
      contextWindowUsage.usedTokens === null
        ? null
        : toNonNegativeNumber(contextWindowUsage.usedTokens),
    modelContextWindow:
      contextWindowUsage.modelContextWindow === null
        ? null
        : (toPositiveNumber(contextWindowUsage.modelContextWindow) ?? null),
    estimated: contextWindowUsage.estimated,
    cost: contextWindowUsage.cost,
  };
}

function getOrderedContextWindowEvents(
  events: readonly ThreadEventWithMeta[],
): readonly ThreadEventWithMeta[] {
  for (let index = 1; index < events.length; index += 1) {
    if (events[index - 1].meta.seq > events[index].meta.seq) {
      return [...events].sort((left, right) => left.meta.seq - right.meta.seq);
    }
  }
  return events;
}

export function getCurrentContextSnapshot({
  snapshot,
  usedTokens,
  modelContextWindow,
}: Pick<
  ThreadContextWindowUsage,
  "snapshot" | "usedTokens" | "modelContextWindow"
>): ContextSnapshot | undefined {
  return snapshot &&
    snapshot.usedTokens === usedTokens &&
    snapshot.contextWindowTokens === modelContextWindow
    ? snapshot
    : undefined;
}

export function getAutoCompactEstimate(snapshot: ContextSnapshot | undefined) {
  const thresholdTokens = snapshot?.autoCompactAtTokens;
  if (
    !snapshot ||
    thresholdTokens == null ||
    thresholdTokens <= 0 ||
    thresholdTokens > snapshot.contextWindowTokens
  ) {
    return null;
  }
  return {
    thresholdTokens,
    remainingTokens: Math.max(0, thresholdTokens - snapshot.usedTokens),
  };
}

function findContextSnapshot(
  orderedEvents: readonly ThreadEventWithMeta[],
): ContextSnapshot | undefined {
  let providerThreadId: string | null | undefined;
  for (let index = orderedEvents.length - 1; index >= 0; index -= 1) {
    if (orderedEvents[index].event.type === "thread/compacted") return;
    const signal = decodeContextWindowSignal(orderedEvents[index]);
    if (!signal) continue;
    if (providerThreadId === undefined) {
      providerThreadId = signal.providerThreadId;
    }
    if (signal.providerThreadId !== providerThreadId) return;
    if (signal.snapshot) return signal.snapshot;
  }
}

export function extractThreadContextWindowUsage(
  events: readonly ThreadEventWithMeta[],
): ThreadContextWindowUsage | null {
  let estimated: boolean | undefined;
  let modelContextWindow: number | undefined;
  let usedTokens: number | undefined;
  let usageIsUnknown = false;
  let retainedWindow: number | undefined;
  let windowResolved = false;
  let providerThreadId: string | null | undefined;
  let cost: ThreadUsageCost | undefined;
  const orderedEvents = getOrderedContextWindowEvents(events);

  for (let index = orderedEvents.length - 1; index >= 0; index -= 1) {
    const signal = decodeContextWindowSignal(orderedEvents[index]);
    if (!signal) continue;

    if (providerThreadId === undefined) {
      providerThreadId = signal.providerThreadId;
    }
    if (
      cost === undefined &&
      signal.cost !== undefined &&
      signal.providerThreadId === providerThreadId
    ) {
      cost = signal.cost;
    }
    if (!windowResolved) {
      if (
        signal.providerThreadId !== providerThreadId ||
        signal.usedTokens === null ||
        !signal.estimated
      ) {
        windowResolved = true;
      } else if (signal.snapshot) {
        if (signal.snapshot.autoCompactAtTokens !== null) {
          retainedWindow = signal.snapshot.contextWindowTokens;
        }
        windowResolved = true;
      }
    }

    if (usedTokens === undefined && !usageIsUnknown) {
      if (signal.usedTokens === null) {
        usageIsUnknown = true;
        estimated = signal.estimated;
      } else {
        usedTokens = signal.usedTokens;
        estimated = signal.estimated;
      }
    }

    if (
      modelContextWindow === undefined &&
      signal.modelContextWindow !== null
    ) {
      modelContextWindow = signal.modelContextWindow;
    }

    if (
      (usedTokens !== undefined || usageIsUnknown) &&
      modelContextWindow !== undefined &&
      windowResolved
    ) {
      break;
    }
  }

  if (usedTokens === undefined || modelContextWindow === undefined) {
    return null;
  }

  modelContextWindow = retainedWindow ?? modelContextWindow;

  const snapshot = findContextSnapshot(orderedEvents);
  return {
    ...(snapshot ? { snapshot } : {}),
    estimated: estimated ?? false,
    modelContextWindow,
    usedTokens,
    ...(cost === undefined ? {} : { cost }),
  };
}
