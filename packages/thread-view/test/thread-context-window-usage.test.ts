import { describe, expect, it } from "vitest";
import { threadScope, turnScope, type ContextSnapshot } from "@pult/domain";
import type { ThreadEventWithMeta } from "../src/build-event-projection.js";
import { extractThreadContextWindowUsage } from "../src/thread-context-window-usage.js";

const snapshot: ContextSnapshot = {
  capturedAt: "2026-09-11T12:00:00.000Z",
  providerSessionId: "session-1",
  providerTurnId: null,
  model: "claude-test",
  usedTokens: 100,
  contextWindowTokens: 1_000,
  autoCompactAtTokens: null,
  estimated: true,
  categories: [
    { id: "custom", label: "Custom", kind: "used", tokens: 100, entries: [] },
  ],
};

function event(
  seq: number,
  usage: {
    usedTokens: number | null;
    modelContextWindow: number | null;
    snapshot?: ContextSnapshot;
    cost?: { amount: number; currency: string };
  },
): ThreadEventWithMeta {
  return {
    meta: {
      seq,
      id: `event-${seq}`,
      createdAt: Date.parse(snapshot.capturedAt),
    },
    event: {
      type: "thread/contextWindowUsage/updated",
      threadId: "thread-1",
      providerThreadId: "session-1",
      scope: threadScope(),
      contextWindowUsage: { ...usage, estimated: true },
    },
  };
}
const first = event(1, {
  usedTokens: 100,
  modelContextWindow: 1_000,
  snapshot,
});

describe("session cost", () => {
  it("carries the latest reported cost and omits the field when none was reported", () => {
    expect(
      extractThreadContextWindowUsage([
        event(1, {
          usedTokens: 100,
          modelContextWindow: 1_000,
          cost: { amount: 0.1, currency: "USD" },
        }),
        event(2, {
          usedTokens: 200,
          modelContextWindow: 1_000,
          cost: { amount: 0.25, currency: "USD" },
        }),
      ]),
    ).toEqual({
      usedTokens: 200,
      modelContextWindow: 1_000,
      estimated: true,
      cost: { amount: 0.25, currency: "USD" },
    });
    expect(
      extractThreadContextWindowUsage([
        event(1, { usedTokens: 100, modelContextWindow: 1_000 }),
      ]),
    ).toEqual({ usedTokens: 100, modelContextWindow: 1_000, estimated: true });
  });
});

describe("context snapshot projection", () => {
  it("retains a matching snapshot through event decoding", () => {
    expect(extractThreadContextWindowUsage([first])).toEqual({
      usedTokens: 100,
      modelContextWindow: 1_000,
      estimated: true,
      snapshot,
    });
  });
  it("оставляет последний снимок сессии, когда новый расход пришёл без него", () => {
    expect(
      extractThreadContextWindowUsage([
        first,
        event(2, { usedTokens: 200, modelContextWindow: 1_000 }),
      ]),
    ).toEqual({
      usedTokens: 200,
      modelContextWindow: 1_000,
      estimated: true,
      snapshot,
    });
  });
  it("не переносит снимок в другую сессию провайдера", () => {
    const other = event(2, { usedTokens: 200, modelContextWindow: 1_000 });
    expect(
      extractThreadContextWindowUsage([
        first,
        {
          ...other,
          event: { ...other.event, providerThreadId: "session-2" },
        } as ThreadEventWithMeta,
      ]),
    ).not.toHaveProperty("snapshot");
  });
  it("invalidates prior usage on reset and restores only the new measurement", () => {
    const reset = event(2, { usedTokens: null, modelContextWindow: null });
    expect(extractThreadContextWindowUsage([first, reset])).toBeNull();
    expect(
      extractThreadContextWindowUsage([
        first,
        reset,
        event(3, { usedTokens: 200, modelContextWindow: 1_000 }),
      ]),
    ).toEqual({
      usedTokens: 200,
      modelContextWindow: 1_000,
      estimated: true,
      snapshot,
    });
  });
  it("не показывает снимок до сжатия", () => {
    const compacted: ThreadEventWithMeta = {
      meta: { seq: 2, id: "event-2", createdAt: first.meta.createdAt },
      event: {
        type: "thread/compacted",
        threadId: "thread-1",
        providerThreadId: "session-1",
        scope: turnScope("turn-1"),
      },
    };
    expect(
      extractThreadContextWindowUsage([
        first,
        compacted,
        event(3, { usedTokens: 200, modelContextWindow: 1_000 }),
      ]),
    ).not.toHaveProperty("snapshot");
  });
});

describe("auto-compact display window", () => {
  const compactSnapshot = {
    ...snapshot,
    usedTokens: 128_000,
    contextWindowTokens: 256_000,
    autoCompactAtTokens: 230_000,
    categories: [],
  };
  const captured = event(1, {
    usedTokens: 128_000,
    modelContextWindow: 256_000,
    snapshot: compactSnapshot,
  });

  it("keeps the snapshot window across successive estimates and replaces it with a new snapshot", () => {
    const events = [captured];
    expect(extractThreadContextWindowUsage(events)?.modelContextWindow).toBe(
      256_000,
    );
    for (const [seq, usedTokens] of [
      [2, 140_000],
      [3, 150_000],
    ]) {
      events.push(event(seq, { usedTokens, modelContextWindow: 1_000_000 }));
      expect(extractThreadContextWindowUsage([...events].reverse())).toEqual({
        usedTokens,
        modelContextWindow: 256_000,
        estimated: true,
        snapshot: compactSnapshot,
      });
    }
    const nextSnapshot = {
      ...compactSnapshot,
      usedTokens: 160_000,
      contextWindowTokens: 300_000,
    };
    events.push(
      event(4, {
        usedTokens: 160_000,
        modelContextWindow: 300_000,
        snapshot: nextSnapshot,
      }),
    );
    expect(extractThreadContextWindowUsage(events)).toEqual({
      usedTokens: 160_000,
      modelContextWindow: 300_000,
      estimated: true,
      snapshot: nextSnapshot,
    });
  });

  it.each(["reset", "disabled", "session"])(
    "stops retaining the old window after %s",
    (boundary) => {
      const update = event(3, {
        usedTokens: 160_000,
        modelContextWindow: 1_000_000,
      });
      if (
        boundary === "session" &&
        update.event.type === "thread/contextWindowUsage/updated"
      ) {
        update.event.providerThreadId = "session-2";
      }
      const middle =
        boundary === "disabled"
          ? event(2, {
              usedTokens: 140_000,
              modelContextWindow: 1_000_000,
              snapshot: {
                ...compactSnapshot,
                usedTokens: 140_000,
                contextWindowTokens: 1_000_000,
                autoCompactAtTokens: null,
              },
            })
          : event(2, { usedTokens: null, modelContextWindow: null });
      expect(
        extractThreadContextWindowUsage(
          boundary === "session"
            ? [captured, update]
            : [captured, middle, update],
        ),
      ).toEqual({
        usedTokens: 160_000,
        modelContextWindow: 1_000_000,
        estimated: true,
        ...(boundary === "session"
          ? {}
          : {
              snapshot: expect.objectContaining({
                usedTokens: boundary === "disabled" ? 140_000 : 128_000,
              }),
            }),
      });
    },
  );
});
