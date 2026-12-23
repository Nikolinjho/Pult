import { describe, expect, it, vi } from "vitest";
import {
  PUSH_HOLDER_LEASE_MS,
  PUSH_WAITER_LEASE_MS,
  PushQueue,
  type PushClaim,
} from "./push-queue.js";

function setup() {
  let time = 0;
  const onChange = vi.fn();
  const queue = new PushQueue({ now: () => time, onChange });
  return {
    queue,
    onChange,
    advance: (milliseconds: number) => {
      time += milliseconds;
    },
    claim: (id: string, overrides: Partial<PushClaim> = {}) =>
      queue.claim({
        hostId: "host-a",
        threadId: `thr_${id}`,
        requestId: `req_${id}`,
        holding: false,
        limit: 1,
        ...overrides,
      }),
  };
}

describe("PushQueue", () => {
  it("пускает push по одному в порядке прихода", () => {
    const { queue, claim } = setup();
    expect(claim("a")).toEqual({ status: "granted" });
    expect(claim("b")).toEqual({
      status: "waiting",
      ahead: 0,
      runningThreadIds: ["thr_a"],
    });
    expect(claim("c")).toMatchObject({ status: "waiting", ahead: 1 });
    queue.release("req_a");
    expect(claim("c")).toMatchObject({ status: "waiting", ahead: 1 });
    expect(claim("b")).toEqual({ status: "granted" });
  });

  it("не смешивает машины и не ограничивает выключенную очередь", () => {
    const { claim } = setup();
    claim("a");
    expect(claim("b", { hostId: "host-b" }).status).toBe("granted");
    expect(claim("c", { limit: null }).status).toBe("granted");
  });

  it("освобождает место упавшего push и ушедшего из очереди", () => {
    const { queue, claim, advance } = setup();
    claim("a");
    claim("b");
    advance(PUSH_WAITER_LEASE_MS + 1);
    expect(claim("c")).toMatchObject({ status: "waiting", ahead: 0 });
    advance(PUSH_HOLDER_LEASE_MS - PUSH_WAITER_LEASE_MS);
    expect(claim("c")).toEqual({ status: "granted" });
    expect(queue.list().map((entry) => entry.requestId)).toEqual(["req_c"]);
  });

  it("сохраняет место, пока push продлевает его", () => {
    const { claim, advance } = setup();
    claim("a");
    for (let step = 0; step < 5; step += 1) {
      advance(PUSH_HOLDER_LEASE_MS / 2);
      claim("a", { holding: true });
    }
    expect(claim("b").status).toBe("waiting");
  });

  it("возвращает место идущему push после перезапуска плагина", () => {
    const { claim } = setup();
    claim("b");
    expect(claim("a", { holding: true })).toEqual({ status: "granted" });
    expect(claim("c")).toMatchObject({
      runningThreadIds: ["thr_b", "thr_a"],
    });
  });
});
