import { randomUUID } from "node:crypto";
import { experimental_createHostEntryHarness } from "@pult/plugin-sdk/testing/host";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHostEntry } from "./host.js";
import type { RuntimeSession } from "./runtime.js";
import type { Snapshot } from "./contracts.js";

const target = {
  hostId: "host",
  instanceId: "instance",
  generation: "generation",
  tabId: "tab",
};
const openInput = () => ({
  sessionId: randomUUID(),
  target,
  wsEndpoint: "ws://127.0.0.1:1234/private/secret",
  expiresAt: Date.now() + 60_000,
  depth: 12,
});
const snapshot = (): Snapshot => ({
  snapshotId: randomUUID(),
  target,
  url: "https://example.test",
  title: "Тест",
  tree: '- button "ОК" [ref=e1]',
  frames: [],
  truncated: false,
});
function runtimeFixture() {
  const current = snapshot();
  const runtime: RuntimeSession = {
    snapshot: vi.fn(async () => current),
    frames: async (snapshotId) => ({ snapshotId, frames: [] }),
    inspect: vi.fn(),
    click: vi.fn(async () => snapshot()),
    fill: vi.fn(async () => snapshot()),
    errors: async (snapshotId) => ({
      snapshotId,
      url: "https://example.test/",
      errors: [],
      truncated: false,
    }),
    close: vi.fn(async () => {}),
  };
  return runtime;
}
afterEach(() => vi.useRealTimers());

describe("хост инструментов браузера", () => {
  it("удерживает воркер до явного закрытия и освобождает остальные сессии при выгрузке", async () => {
    const first = runtimeFixture(),
      second = runtimeFixture();
    const factory = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    const harness = experimental_createHostEntryHarness(
      createHostEntry(factory),
    );
    const a = openInput(),
      b = openInput();
    try {
      expect((await harness.experimental_call("open", a)).target).toEqual(
        target,
      );
      await harness.experimental_call("open", b);
      expect(harness.experimental_getRetainedWorkerLeaseCount()).toBe(2);
      await harness.experimental_call("close", { sessionId: a.sessionId });
      expect(first.close).toHaveBeenCalledOnce();
      expect(second.close).not.toHaveBeenCalled();
      expect(harness.experimental_getRetainedWorkerLeaseCount()).toBe(1);
    } finally {
      await harness.experimental_dispose();
    }
    expect(second.close).toHaveBeenCalledOnce();
    expect(harness.experimental_getRetainedWorkerLeaseCount()).toBe(0);
  });

  it("истечение срока прерывает активное действие и освобождает воркер", async () => {
    vi.useFakeTimers();
    const runtime = runtimeFixture();
    runtime.click = vi.fn(
      async (_id, _ref, signal) =>
        new Promise<Snapshot>((_resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => reject(new Error("cancelled")),
            { once: true },
          );
        }),
    );
    const harness = experimental_createHostEntryHarness(
      createHostEntry(async () => runtime),
    );
    const input = { ...openInput(), expiresAt: Date.now() + 1_000 };
    try {
      const result = await harness.experimental_call("open", input);
      const pending = harness.experimental_call("click", {
        sessionId: input.sessionId,
        snapshotId: result.snapshotId,
        ref: "e1",
      });
      const rejected = expect(pending).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(1_000);
      await rejected;
      expect(runtime.close).toHaveBeenCalledOnce();
      expect(harness.experimental_getRetainedWorkerLeaseCount()).toBe(0);
      await expect(
        harness.experimental_call("snapshot", {
          sessionId: input.sessionId,
          depth: 12,
        }),
      ).rejects.toThrow(/expired|closed/i);
    } finally {
      await harness.experimental_dispose();
    }
  });

  it("отмена запроса закрывает его сессию и скрывает ошибку с адресом соединения", async () => {
    const runtime = runtimeFixture();
    runtime.fill = vi.fn(
      async (_id, _ref, _value, signal) =>
        new Promise<Snapshot>((_resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => reject(new Error("ws://127.0.0.1:1234/private/secret")),
            { once: true },
          );
        }),
    );
    const harness = experimental_createHostEntryHarness(
      createHostEntry(async () => runtime),
    );
    const input = openInput();
    try {
      const opened = await harness.experimental_call("open", input);
      const abort = new AbortController();
      const pending = harness.experimental_call(
        "fill",
        {
          sessionId: input.sessionId,
          snapshotId: opened.snapshotId,
          ref: "e1",
          value: "Ника",
        },
        { signal: abort.signal },
      );
      const rejected = expect(pending).rejects.toThrow(/cancelled/i);
      await vi.waitFor(() => expect(runtime.fill).toHaveBeenCalledOnce());
      abort.abort();
      await rejected;
      expect(runtime.close).toHaveBeenCalledOnce();
      expect(harness.experimental_getRetainedWorkerLeaseCount()).toBe(0);
    } finally {
      await harness.experimental_dispose();
    }
  });

  it("закрывает поздно подключённый runtime после отмены запуска и запрещает повторное открытие", async () => {
    let finish!: (runtime: RuntimeSession) => void;
    const factory = vi.fn(
      () =>
        new Promise<RuntimeSession>((resolve) => {
          finish = resolve;
        }),
    );
    const harness = experimental_createHostEntryHarness(
      createHostEntry(factory),
    );
    const input = openInput();
    const runtime = runtimeFixture();
    try {
      const pending = harness.experimental_call("open", input);
      const rejected = expect(pending).rejects.toThrow();
      await vi.waitFor(() => expect(factory).toHaveBeenCalledOnce());
      const closing = harness.experimental_call("close", {
        sessionId: input.sessionId,
      });
      finish(runtime);
      await closing;
      await rejected;
      expect(runtime.close).toHaveBeenCalledOnce();
      await expect(harness.experimental_call("open", input)).rejects.toThrow(
        /closed/i,
      );
      expect(harness.experimental_getRetainedWorkerLeaseCount()).toBe(0);
    } finally {
      await harness.experimental_dispose();
    }
  });

  it("освобождает удержание при ошибке подключения и не раскрывает её детали", async () => {
    const harness = experimental_createHostEntryHarness(
      createHostEntry(async () => {
        throw new Error("ws://127.0.0.1:1234/private/secret");
      }),
    );
    try {
      const result = await harness
        .experimental_call("open", openInput())
        .catch((error: unknown) => String(error));
      expect(result).toMatch(/Browser operation failed/);
      expect(result).not.toMatch(/127\.0\.0\.1|secret/);
      expect(harness.experimental_getRetainedWorkerLeaseCount()).toBe(0);
    } finally {
      await harness.experimental_dispose();
    }
  });
});
