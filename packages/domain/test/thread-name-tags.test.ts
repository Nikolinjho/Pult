import { describe, expect, it } from "vitest";
import { threadScope } from "../src/thread-event-scope.js";
import type { ThreadEvent } from "../src/provider-event.js";
import {
  fromProviderExternalThreadName,
  normalizeProviderThreadNameEvent,
  toProviderExternalThreadName,
} from "../src/thread-name-tags.js";

describe("thread name tags", () => {
  it("round-trips user-provided literal pult-prefixed titles", () => {
    const providerName = toProviderExternalThreadName("[pult] Literal");

    expect(providerName).toBe("[pult] [pult] Literal");
    expect(fromProviderExternalThreadName(providerName)).toBe("[pult] Literal");
  });

  it("normalizes provider title events by stripping one Pult tag", () => {
    const event = {
      type: "thread/name/updated",
      threadId: "t1",
      providerThreadId: "p1",
      scope: threadScope(),
      threadName: toProviderExternalThreadName("[pult] Literal"),
    } satisfies ThreadEvent;

    expect(normalizeProviderThreadNameEvent(event)).toEqual({
      ...event,
      threadName: "[pult] Literal",
    });
  });
});
