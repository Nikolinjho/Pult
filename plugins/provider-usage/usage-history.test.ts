import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import { expect, it, vi } from "vitest";
import plugin, { providerUsageRpcContract } from "./server.js";
import {
  usageListMethod,
  usageFetchInputSchema,
} from "./usage-source-contract.js";
import { openUsageDatabase } from "./usage-database.js";
import { createUsageHistoryStore } from "./usage-history-store.js";
import { usageSnapshotSchema, type ProviderUsage } from "./usage-schema.js";

const minute = 60_000;
const request = {
  force: true,
  machineIds: ["source:pool"],
  providerIds: ["agent"],
  maxAgeMs: 0,
};

function fixture() {
  const start = Date.now() - 3 * 60 * minute;
  const state: {
    key: string;
    failed: boolean;
    observedAt: number | null;
    used: number;
  } = {
    key: "key-a",
    failed: false,
    observedAt: start,
    used: 0,
  };
  const hooks = { beforeMeasurement: async () => {} };
  const host = createFakePluginHost({
    settings: { notificationFrequency: "Off" },
    sdk: {
      hosts: { list: async () => [] },
      providers: { list: async () => [] },
      system: { config: async () => ({ primaryHostId: null }) },
      plugins: {
        experimental_discoverRpc: async () => [
          { pluginId: "pool", displayName: "Pool", method: usageListMethod },
        ],
        callRpc: async ({ method, input }) => {
          if (method === usageListMethod)
            return {
              resources: ["a", "b", "c"].map((id) => ({
                id,
                providerId: "agent",
                label: id,
                scope: { kind: "shared" },
                accountKey: id === "a" ? state.key : null,
              })),
            };
          const { resourceId } = usageFetchInputSchema.parse(input);
          const first = resourceId === "a";
          const key = state.key;
          if (first) await hooks.beforeMeasurement();
          if (state.failed && first) throw new Error("Offline");
          const window = {
            label: "Limit",
            id: "base",
            kind: "five-hour",
            model: null,
            cost: null,
            resetsAt: new Date(start + 5 * minute).toISOString(),
            usedPercent: first ? state.used : resourceId === "b" ? 80 : 7,
          };
          return {
            accountKey: first ? key : null,
            observedAt: state.observedAt,
            usage: {
              status: "ok",
              accountEmail: "same@example.com",
              planLabel: null,
              windows: [
                window,
                { ...window, kind: "weekly", model: "small", usedPercent: 99 },
                ...(resourceId === "c"
                  ? []
                  : [
                      {
                        ...window,
                        kind: "weekly",
                        usedPercent: first ? 83 : 32,
                        resetsAt: null,
                      },
                    ]),
              ],
            },
          };
        },
      },
    },
  });
  plugin(host.pult);
  return { host, start, state, hooks };
}

it("хранит только успешные замеры, отличает пропуск от сброса и сохраняет историю после перезапуска", async () => {
  const fixtureData = fixture();
  const { state, start } = fixtureData;
  let { host } = fixtureData;
  const load = async () => {
    const snapshot = usageSnapshotSchema.parse(
      await host.harness.behavior.callRpc("getUsage", request),
    );
    return snapshot.machines[0]!.providers;
  };
  const history = async (historyId: string) =>
    providerUsageRpcContract.getUsageHistory.output.parse(
      await host.harness.behavior.callRpc("getUsageHistory", { historyId }),
    ).samples;
  try {
    const accounts = await load();
    const ids = accounts.flatMap(({ usage }) =>
      usage?.status === "ok" ? usage.windows.map((w) => w.historyId) : [],
    );
    expect(new Set(ids).size).toBe(8);
    const id = ids[0]!;
    await load();
    expect(await history(id)).toHaveLength(1);
    expect(await history(ids[1]!)).toMatchObject([{ usedPercent: 99 }]);
    expect(await history(ids[2]!)).toMatchObject([{ usedPercent: 83 }]);
    expect(await history(ids[3]!)).toMatchObject([{ usedPercent: 80 }]);
    expect(await history(ids[6]!)).toMatchObject([{ usedPercent: 7 }]);
    state.failed = true;
    expect((await load())[0]).toMatchObject({
      refreshError: "Usage could not be refreshed.",
      usage: { observedAt: start },
    });
    state.failed = false;
    expect((await load())[0]).toHaveProperty("refreshError");
    state.observedAt = start + minute;
    state.used = 55;
    expect((await load())[0]).not.toHaveProperty("refreshError");
    state.observedAt = start + 5 * minute;
    state.used = 3;
    await load();
    state.observedAt = start + 40 * minute;
    state.used = 18;
    await load();
    state.observedAt = null;
    await load();
    host = await host.harness.lifecycle.reload(plugin);
    expect(await history(id)).toMatchObject([
      {
        observedAt: start,
        usedPercent: 0,
        gapBefore: false,
        resetBefore: false,
      },
      { usedPercent: 55, gapBefore: true, resetBefore: false },
      { usedPercent: 3, gapBefore: false, resetBefore: true },
      { usedPercent: 18, gapBefore: true, resetBefore: false },
    ]);
    await expect(history("invalid")).rejects.toThrow();
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

it("при смене аккаунта не показывает старое значение и не дописывает замеры в прежнее окно", async () => {
  const { host, state, start } = fixture();
  const load = async () =>
    usageSnapshotSchema.parse(
      await host.harness.behavior.callRpc("getUsage", request),
    ).machines[0]!.providers[0]!.usage;
  try {
    const first = await load();
    if (first?.status !== "ok") throw new Error("Нет замера");
    state.key = "key-z";
    state.failed = true;
    expect(await load()).toMatchObject({ status: "error" });
    state.failed = false;
    state.observedAt = start + minute;
    const second = await load();
    if (second?.status !== "ok") throw new Error("Нет второго замера");
    expect(second.windows[0]!.historyId).not.toBe(first.windows[0]!.historyId);
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

it("игнорирует запоздалый замер после смены аккаунта во время запроса", async () => {
  const { host, state, hooks } = fixture();
  const load = async () =>
    usageSnapshotSchema.parse(
      await host.harness.behavior.callRpc("getUsage", request),
    ).machines[0]!.providers[0]!.usage;
  let entered = () => {};
  let resume = () => {};
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const blocker = new Promise<void>((resolve) => {
    resume = resolve;
  });
  hooks.beforeMeasurement = async () => {
    entered();
    await blocker;
  };
  try {
    const first = load();
    await started;
    state.key = "key-z";
    hooks.beforeMeasurement = async () => {};
    const second = await load();
    resume();
    expect(await first).toEqual(second);
    expect(second?.status).toBe("ok");
  } finally {
    resume();
    await host.harness.lifecycle.dispose();
  }
});

it("RPC сравнивает только общие квоты выбранного периода и учитывает порог включительно", async () => {
  const { host } = fixture();
  const compare = (period: string, highOnly: boolean) =>
    host.harness.behavior.callRpc("compareUsage", {
      machineId: "source:pool",
      providerId: "agent",
      comparison: { period, sort: "usage", highOnly },
    });
  try {
    expect(
      host.harness.registrations.experimental_publishedRpcMethods
        .map(({ method }) => method)
        .sort(),
    ).toEqual(["compareUsage", "getUsage", "getUsageHistory"]);
    expect(await compare("weekly", false)).toMatchObject({
      rows: [
        { account: { id: "pool:a" }, quota: { usedPercent: 83 } },
        { account: { id: "pool:b" }, quota: { usedPercent: 32 } },
        { account: { id: "pool:c" }, quota: null },
      ],
    });
    expect(await compare("five-hour", true)).toMatchObject({
      rows: [{ account: { id: "pool:b" }, quota: { usedPercent: 80 } }],
    });
    await expect(compare("daily", true)).rejects.toThrow();
  } finally {
    await host.harness.lifecycle.dispose();
  }
});

it("ограничивает число точек на окно, удаляет старые замеры и не принимает будущие даты", async () => {
  const host = createFakePluginHost();
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    const db = openUsageDatabase(host.pult.storage);
    const history = createUsageHistoryStore(db);
    const record = (observedAt: number, historyId = "one") => {
      const usage: ProviderUsage = {
        status: "ok",
        observedAt,
        accountEmail: null,
        planLabel: null,
        windows: [
          {
            label: "Limit",
            id: "x",
            historyId,
            kind: "custom",
            model: null,
            cost: null,
            usedPercent: 120,
            resetsAt: null,
          },
        ],
      };
      history.record(undefined, usage);
    };
    for (let i = 513; i >= 0; i--) record(now - i * minute);
    record(now + minute);
    record(now, "two");
    const samples = history.samples("one");
    expect(samples).toHaveLength(512);
    expect(samples[0]?.observedAt).toBe(now - 511 * minute);
    expect(samples.at(-1)).toMatchObject({ observedAt: now, usedPercent: 120 });
    expect(history.samples("two")).toHaveLength(1);
    clock.mockReturnValue(now + 15 * 24 * 60 * minute);
    expect(history.samples("one")).toEqual([]);
    record(now);
    expect(
      db.prepare("SELECT count(*) AS total FROM usage_samples").get(),
    ).toEqual({ total: 0 });
  } finally {
    clock.mockRestore();
    await host.harness.lifecycle.dispose();
  }
});
