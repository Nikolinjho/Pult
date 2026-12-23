import type {
  PultPluginApi,
  MessageDispatchHookContext,
  PluginDispatchAttemptKind,
} from "@pult/plugin-sdk";
import {
  createFakePluginHost,
  makeHostResponse,
  makeMessageDispatchHookContext,
  makeThreadResponse,
  makeQueueEntry,
  type FakeSdkOverrides,
} from "@pult/plugin-sdk/testing";
import { describe, expect, it, vi } from "vitest";
import plugin from "./server.js";

type RunningThread = Awaited<
  ReturnType<PultPluginApi["sdk"]["threads"]["listRunning"]>
>[number];
type HostResponse = ReturnType<typeof makeHostResponse>;
type SdkSubscription = Parameters<PultPluginApi["sdk"]["subscribe"]>[0];
type HostChangedSubscription = Extract<
  SdkSubscription,
  { event: "host:changed" }
>;

function isHostChangedSubscription(
  subscription: SdkSubscription,
): subscription is HostChangedSubscription {
  return subscription.event === "host:changed";
}

const PLUGIN_ID = "concurrency-limit";
function hostRecord(
  id: string,
  status: "connected" | "disconnected" = "connected",
  name = id,
): HostResponse {
  return makeHostResponse({ id, name, status });
}

function running(overrides: Partial<RunningThread> = {}): RunningThread {
  return { id: "thr_running", hostId: "host-a", ...overrides };
}

interface GateContextOverrides {
  hostId?: string | null;
  hostName?: string;
  thread?: Partial<MessageDispatchHookContext["thread"]>;
  attempt?: PluginDispatchAttemptKind;
}

function dispatchContext(overrides: GateContextOverrides = {}) {
  const hostId = overrides.hostId === undefined ? "host-a" : overrides.hostId;
  return makeMessageDispatchHookContext({
    thread: {
      id: "thr_1",
      status: "pending",
      ...overrides.thread,
    },
    attempt: overrides.attempt ?? "start-turn",
    host:
      hostId === null
        ? null
        : { id: hostId, name: overrides.hostName ?? hostId },
  });
}

interface SetupOptions {
  configuration?: {
    globalLimit: number | null;
    hostOverrides: Array<{ hostId: string; limit: number }>;
  };
  capacities?: Array<{
    hostId: string;
    availableParallelism: number;
    totalMemoryBytes?: number;
  }>;
  hosts?: HostResponse[] | (() => HostResponse[]);
  running?: RunningThread[];
  threads?: FakeSdkOverrides["threads"];
  detectedParallelism?: number;
  environments?: FakeSdkOverrides["environments"];
  subscribe?: PultPluginApi["sdk"]["subscribe"];
}

async function setup(options: SetupOptions = {}) {
  const subscribe: PultPluginApi["sdk"]["subscribe"] = () => () => {};
  const fake = createFakePluginHost({
    pluginId: PLUGIN_ID,
    sdk: {
      subscribe: options.subscribe ?? subscribe,
      hosts: {
        list: async () =>
          typeof options.hosts === "function"
            ? options.hosts()
            : (options.hosts ?? []),
      },
      ...(options.environments === undefined
        ? {}
        : { environments: options.environments }),
      threads: {
        listRunning: async () => options.running ?? [],
        ...options.threads,
      },
    },
    experimental_callHostRpc: () => ({
      availableParallelism: options.detectedParallelism ?? 8,
      totalMemoryBytes: 64 * 1024 ** 3,
    }),
  });
  if (options.configuration !== undefined) {
    await fake.pult.storage.kv.set("configuration", options.configuration);
  }
  if (options.capacities !== undefined) {
    await fake.pult.storage.kv.set("host-capacities", options.capacities);
  }
  await plugin(fake.pult);
  const hook = fake.harness.registrations.hooks["message.dispatch"];
  if (hook === null) throw new Error("message.dispatch was not registered");
  return { ...fake, hook };
}

function hostChanges(): {
  emitHostChanges(
    hostId: string,
    changes: Parameters<HostChangedSubscription["callback"]>[0]["changes"],
  ): void;
  subscribe: PultPluginApi["sdk"]["subscribe"];
} {
  let callback: HostChangedSubscription["callback"] | null = null;
  return {
    emitHostChanges(hostId, changes) {
      callback?.({
        type: "changed",
        entity: "host",
        id: hostId,
        changes,
      });
    },
    subscribe(subscription) {
      if (isHostChangedSubscription(subscription)) {
        callback = subscription.callback;
      }
      return () => {
        if (isHostChangedSubscription(subscription)) callback = null;
      };
    },
  };
}

describe("configuration", () => {
  it("uses a custom settings section rather than generic setting descriptors", async () => {
    const { harness } = await setup();

    expect(harness.registrations.settingsDescriptors).toEqual({});
  });

  it("returns each host's detected automatic limit and retained offline capacity", async () => {
    const { harness } = await setup({
      hosts: [
        hostRecord("host-a", "connected", "Laptop"),
        hostRecord("host-b", "disconnected", "Studio"),
      ],
      capacities: [
        {
          hostId: "host-a",
          availableParallelism: 8,
          totalMemoryBytes: 16 * 1024 ** 3,
        },
        { hostId: "host-b", availableParallelism: 16 },
      ],
    });

    await expect(harness.behavior.callRpc("getConfiguration")).resolves.toEqual(
      {
        globalLimit: null,
        hostOverrides: [],
        hosts: [
          {
            id: "host-a",
            name: "Laptop",
            status: "connected",
            availableParallelism: 8,
            totalMemoryBytes: 16 * 1024 ** 3,
            automaticLimit: 4,
            effectiveLimit: 4,
            override: null,
            pushLimit: { setting: "auto", automatic: 1, effective: 1 },
          },
          {
            id: "host-b",
            name: "Studio",
            status: "disconnected",
            availableParallelism: 16,
            totalMemoryBytes: null,
            automaticLimit: 16,
            effectiveLimit: 16,
            override: null,
            pushLimit: { setting: "auto", automatic: 1, effective: 1 },
          },
        ],
      },
    );
  });

  it("rejects invalid and duplicate limits at the RPC boundary", async () => {
    const { harness } = await setup();

    await expect(
      harness.behavior.callRpc("setConfiguration", {
        globalLimit: 1.5,
        hostOverrides: [],
      }),
    ).rejects.toThrow();
    await expect(
      harness.behavior.callRpc("setConfiguration", {
        globalLimit: null,
        hostOverrides: [
          { hostId: "host-a", limit: 1 },
          { hostId: "host-a", limit: 2 },
        ],
      }),
    ).rejects.toThrow(/rpc input validation failed/u);
  });

  it("persists validated configuration and rechecks waiting dispatches", async () => {
    const { pult, harness } = await setup({ hosts: [hostRecord("host-a")] });

    await harness.behavior.callRpc("setConfiguration", {
      globalLimit: 3,
      hostOverrides: [{ hostId: "host-a", limit: 0 }],
    });

    await expect(pult.storage.kv.get("configuration")).resolves.toEqual({
      globalLimit: 3,
      hostOverrides: [{ hostId: "host-a", limit: 0 }],
    });
    expect(harness.recheckCount).toBe(1);
  });

  it("detects connected host capacity in the background", async () => {
    const { pult, harness } = await setup({
      hosts: [hostRecord("host-a")],
      detectedParallelism: 12,
    });
    const service = harness.behavior.runService("capacity-detector");

    await vi.waitFor(() => {
      expect(harness.experimental_hostRpcCalls).toHaveLength(1);
    });
    await expect(pult.storage.kv.get("host-capacities")).resolves.toEqual([
      {
        hostId: "host-a",
        availableParallelism: 12,
        totalMemoryBytes: 64 * 1024 ** 3,
      },
    ]);
    await expect(
      harness.behavior.callRpc("getConfiguration"),
    ).resolves.toMatchObject({
      hosts: [
        {
          id: "host-a",
          availableParallelism: 12,
          automaticLimit: 12,
          effectiveLimit: 12,
        },
      ],
    });

    service.controller.abort();
    await service.done;
  });

  it("detects a host when it connects after startup", async () => {
    const changes = hostChanges();
    let status: HostResponse["status"] = "disconnected";
    const { harness } = await setup({
      hosts: () => [hostRecord("host-a", status)],
      subscribe: changes.subscribe,
    });
    const service = harness.behavior.runService("capacity-detector");
    await vi.waitFor(() => {
      expect(harness.inspection.sdk.callsTo("hosts.list")).toHaveLength(1);
    });
    expect(harness.experimental_hostRpcCalls).toHaveLength(0);

    status = "connected";
    changes.emitHostChanges("host-a", ["host-connected"]);
    await vi.waitFor(() => {
      expect(harness.experimental_hostRpcCalls).toHaveLength(1);
    });

    service.controller.abort();
    await service.done;
  });

  it("ignores host messages that only report a provider model catalog change", async () => {
    const changes = hostChanges();
    const { harness } = await setup({
      hosts: [hostRecord("host-a")],
      subscribe: changes.subscribe,
    });
    const service = harness.behavior.runService("capacity-detector");
    await vi.waitFor(() => {
      expect(harness.experimental_hostRpcCalls).toHaveLength(1);
      expect(harness.realtimeSignals).toHaveLength(1);
    });
    const hostListCalls = harness.inspection.sdk.callsTo("hosts.list").length;

    changes.emitHostChanges("host-a", ["provider-model-catalog-changed"]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(harness.realtimeSignals).toHaveLength(1);
    expect(harness.experimental_hostRpcCalls).toHaveLength(1);
    expect(harness.inspection.sdk.callsTo("hosts.list")).toHaveLength(
      hostListCalls,
    );

    changes.emitHostChanges("host-a", ["host-disconnected"]);
    expect(harness.realtimeSignals).toHaveLength(2);

    service.controller.abort();
    await service.done;
  });

  it("provides CLI parity for global and host overrides", async () => {
    const { harness } = await setup({
      hosts: [hostRecord("host-a", "connected", "Laptop")],
      capacities: [{ hostId: "host-a", availableParallelism: 8 }],
    });

    await expect(
      harness.behavior.runCli(["global", "3"]),
    ).resolves.toMatchObject({
      exitCode: 0,
      stdout: "3",
    });
    await expect(
      harness.behavior.runCli(["host", "host-a", "0"]),
    ).resolves.toMatchObject({
      exitCode: 0,
      stdout: "Laptop: 0 (8 processors, connected)",
    });
    await expect(
      harness.behavior.runCli(["host", "host-a", "auto"]),
    ).resolves.toMatchObject({
      exitCode: 0,
      stdout: "Laptop: auto, 8 (8 processors, connected)",
    });
    await expect(
      harness.behavior.runCli(["global", "1.5"]),
    ).resolves.toMatchObject({ exitCode: 1 });
  });

  it("documents the limit range in help and reports errors as JSON", async () => {
    const { harness } = await setup({
      hosts: [hostRecord("host-a", "connected", "Laptop")],
      capacities: [{ hostId: "host-a", availableParallelism: 8 }],
    });

    const help = (await harness.behavior.runCli(["host", "--help"])).stdout;
    expect(help).toContain("pult concurrency-limit host");
    expect(help).toContain("0 to 10000");

    const envelope = await harness.behavior.runCli([
      "host",
      "host-b",
      "--json",
    ]);
    expect(envelope.exitCode).toBe(1);
    expect(JSON.parse(envelope.stdout)).toEqual({
      ok: false,
      error: {
        code: "unknown_host",
        message: "Unknown host: host-b",
        hint: "Run `pult machine list` for the enrolled host ids.",
      },
    });
    expect(envelope.stderr).toContain("Unknown host: host-b");

    const badLimit = await harness.behavior.runCli(["host", "host-a", "many"]);
    expect(badLimit.exitCode).toBe(1);
    expect(badLimit.stderr).toContain(
      "Limit must be auto or a whole number from 0 to 10000",
    );
  });
});

describe("Загрузка и очередь тредов", () => {
  function waiting(threadId: string, createdAt: number) {
    return makeQueueEntry({
      threadId,
      createdAt,
      waitingOn: { kind: "plugin", pluginId: PLUGIN_ID, reason: "Waiting" },
    });
  }

  it("считает места без машины в общем лимите и сортирует треды по первому сообщению", async () => {
    const { harness } = await setup({
      running: [running(), running({ id: "thr_other", hostId: null })],
      threads: {
        queue: {
          list: () => [
            waiting("thr_a", 40),
            waiting("thr_b", 30),
            waiting("thr_a", 10),
            waiting("thr_removed", 20),
            makeQueueEntry({ threadId: "thr_other_plugin" }),
            makeQueueEntry({
              threadId: "thr_busy",
              waitingOn: { kind: "thread-busy" },
            }),
            waiting("thr_started", 15),
            { ...waiting("thr_failed", 1), state: "failed_retrying" },
            { ...waiting("thr_claimed", 2), state: "claimed" },
          ],
        },
        list: () => [
          {
            id: "thr_b",
            title: null,
            environmentHostId: null,
            status: "pending",
          },
          {
            id: "thr_a",
            title: " ",
            titleFallback: "Сводка",
            environmentHostId: "host-a",
            status: "idle",
          },
          {
            id: "thr_started",
            title: "Запуск",
            environmentHostId: "host-a",
            status: "starting",
          },
        ],
      },
    });

    await expect(harness.behavior.callRpc("getUsage")).resolves.toEqual({
      runningCount: 2,
      runningByHost: { "host-a": 1 },
      waiting: [
        { id: "thr_a", title: "Сводка", hostId: "host-a", queuedAt: 10 },
        { id: "thr_b", title: "thr_b", hostId: null, queuedAt: 30 },
      ],
      pushes: [],
    });
    expect(harness.inspection.sdk.callsTo("threads.queue.list")[0]).toEqual([
      { waitHolder: "plugin:concurrency-limit" },
    ]);
    expect(harness.inspection.sdk.callsTo("threads.list")[0]).toEqual([
      {
        threadIds: ["thr_a", "thr_b", "thr_removed", "thr_started"],
        limit: 4,
        includeHidden: true,
        archived: false,
      },
    ]);
  });

  it("запрашивает длинную очередь пачками и пропускает запрос при пустой очереди", async () => {
    const queue = Array.from({ length: 201 }, (_, i) => waiting(`thr_${i}`, i));
    const { harness } = await setup({
      threads: {
        queue: { list: () => queue },
        list: ({ threadIds }) =>
          threadIds?.map((id) => ({
            id,
            title: id,
            environmentHostId: "host-a",
            status: "pending",
          })),
      },
    });
    const usage = await harness.behavior.callRpc("getUsage");
    expect(usage).toMatchObject({
      waiting: expect.arrayContaining([
        expect.objectContaining({ id: "thr_200" }),
      ]),
    });
    queue.length = 0;
    await expect(harness.behavior.callRpc("getUsage")).resolves.toMatchObject({
      waiting: [],
    });
    expect(harness.inspection.sdk.callsTo("threads.list")).toHaveLength(2);
  });

  it.each([
    { globalLimit: 1, blockedBy: "global" },
    { globalLimit: null, blockedBy: "host" },
  ])(
    "показывает в CLI причину ожидания $blockedBy при общем лимите $globalLimit",
    async ({ globalLimit, blockedBy }) => {
      const { harness } = await setup({
        configuration: { globalLimit, hostOverrides: [] },
        hosts: [hostRecord("host-a"), hostRecord("host-b")],
        running: [running()],
        threads: {
          queue: { list: () => [waiting("thr_a", 10), waiting("thr_b", 20)] },
          list: () => [
            {
              id: "thr_a",
              title: "Отчёт",
              environmentHostId: "host-a",
              status: "pending",
            },
            {
              id: "thr_b",
              title: "Проверка",
              environmentHostId: null,
              status: "pending",
            },
          ],
        },
      });
      const result = await harness.behavior.runCli(["status", "--json"]);
      expect(JSON.parse(result.stdout)).toMatchObject({
        runningCount: 1,
        waitingCount: 2,
        hosts: [
          {
            id: "host-a",
            runningCount: 1,
            blockedBy,
            waiting: [{ id: "thr_a", queuedAt: 10 }],
          },
          { id: "host-b", runningCount: 0, waiting: [] },
        ],
        unassigned: [{ id: "thr_b" }],
      });
      const text = (await harness.behavior.runCli(["status"])).stdout;
      expect(text).toContain(`${blockedBy} limit`);
      expect(text).toContain("thr_a Отчёт");
      expect(text).toContain("thr_b Проверка");
    },
  );
});

describe("message.dispatch", () => {
  it("uses a conservative limit of one until a host is detected", async () => {
    const { hook } = await setup({ running: [running()] });

    await expect(hook(dispatchContext())).resolves.toEqual({
      action: "wait",
      reason: "1 of 1 running on host host-a",
    });
  });

  it("uses each host's detected automatic limit", async () => {
    const { hook } = await setup({
      capacities: [{ hostId: "host-a", availableParallelism: 8 }],
      running: [
        running({ id: "a" }),
        running({ id: "b" }),
        running({ id: "c" }),
        running({ id: "d" }),
        running({ id: "e" }),
        running({ id: "f" }),
        running({ id: "g" }),
        running({ id: "h" }),
      ],
    });

    await expect(hook(dispatchContext())).resolves.toEqual({
      action: "wait",
      reason: "8 of 8 running on host host-a",
    });
  });

  it("keeps host pools separate and honors explicit overrides", async () => {
    const { hook } = await setup({
      configuration: {
        globalLimit: null,
        hostOverrides: [{ hostId: "host-a", limit: 1 }],
      },
      running: [running({ hostId: "host-a" })],
    });

    await expect(hook(dispatchContext({ hostId: "host-a" }))).resolves.toEqual({
      action: "wait",
      reason: "1 of 1 running on host host-a",
    });
    await expect(hook(dispatchContext({ hostId: "host-b" }))).resolves.toEqual({
      action: "proceed",
    });
  });

  it("applies the overall limit before a host limit", async () => {
    const { hook } = await setup({
      configuration: { globalLimit: 1, hostOverrides: [] },
      running: [running()],
    });

    await expect(hook(dispatchContext())).resolves.toEqual({
      action: "wait",
      reason: "1 of 1 running on all hosts",
    });
  });

  it("treats zero as a pause rather than as unlimited", async () => {
    const global = await setup({
      configuration: { globalLimit: 0, hostOverrides: [] },
    });
    await expect(
      global.hook(dispatchContext({ hostId: null })),
    ).resolves.toEqual({
      action: "wait",
      reason: "0 of 0 running on all hosts",
    });

    const host = await setup({
      configuration: {
        globalLimit: null,
        hostOverrides: [{ hostId: "host-a", limit: 0 }],
      },
    });
    await expect(host.hook(dispatchContext())).resolves.toEqual({
      action: "wait",
      reason: "0 of 0 running on host host-a",
    });
  });

  it("skips host enforcement when no host has been selected", async () => {
    const { harness, hook } = await setup({ running: [running()] });

    await expect(hook(dispatchContext({ hostId: null }))).resolves.toEqual({
      action: "proceed",
    });
    expect(harness.inspection.sdk.callsTo("threads.listRunning")).toHaveLength(
      0,
    );
  });

  it("does not re-admit running threads or join-turn attempts", async () => {
    const { hook } = await setup({
      configuration: { globalLimit: 0, hostOverrides: [] },
    });

    await expect(
      hook(dispatchContext({ thread: { status: "active" } })),
    ).resolves.toEqual({ action: "proceed" });
    await expect(
      hook(
        dispatchContext({
          attempt: "join-turn",
          thread: { status: "idle" },
        }),
      ),
    ).resolves.toEqual({ action: "proceed" });
  });
});

describe("capacity wake events", () => {
  it("rechecks queued work when a running thread stops occupying capacity", async () => {
    const { harness } = await setup();
    const thread = makeThreadResponse({ id: "thr_freed", status: "idle" });

    await harness.behavior.emitThreadEvent("thread.idle", {
      thread,
      lastAssistantText: null,
    });
    await harness.behavior.emitThreadEvent("thread.failed", {
      thread,
      error: null,
    });
    await harness.behavior.emitThreadEvent("thread.archived", { thread });
    await harness.behavior.emitThreadEvent("thread.deleted", { thread });

    expect(harness.recheckCount).toBe(4);
  });
});

describe("очередь git push", () => {
  const threads: FakeSdkOverrides["threads"] = {
    get: async ({ threadId }) =>
      makeThreadResponse({ id: threadId, environmentId: "env_a" }),
    list: async (args) =>
      (args?.threadIds ?? []).map((id) => ({
        ...makeThreadResponse({ id, title: `Тред ${id}` }),
        environmentHostId: "host-a",
      })) as never,
    queue: { list: async () => [] },
  } as FakeSdkOverrides["threads"];
  const options: SetupOptions = {
    hosts: [hostRecord("host-a", "connected", "Laptop")],
    capacities: [
      {
        hostId: "host-a",
        availableParallelism: 8,
        totalMemoryBytes: 16 * 1024 ** 3,
      },
    ],
    threads,
    environments: {
      get: async () => ({ id: "env_a", hostId: "host-a" }),
    } as unknown as FakeSdkOverrides["environments"],
  };
  const claim = (id: string) => ({
    threadId: `thr_${id}`,
    requestId: `req_${id}`,
    holding: false,
  });

  it("на 16 ГБ держит второй push, пока идёт первый", async () => {
    const { harness } = await setup(options);
    await expect(
      harness.behavior.callRpc("claimPushSlot", claim("a")),
    ).resolves.toEqual({ status: "granted" });
    await expect(
      harness.behavior.callRpc("claimPushSlot", claim("b")),
    ).resolves.toEqual({
      status: "waiting",
      ahead: 0,
      running: ["Тред thr_a"],
    });
    await expect(harness.behavior.callRpc("getUsage")).resolves.toMatchObject({
      pushes: [
        { threadId: "thr_a", title: "Тред thr_a", running: true },
        { threadId: "thr_b", title: "Тред thr_b", running: false },
      ],
    });
    await harness.behavior.callRpc("releasePushSlot", { requestId: "req_a" });
    await expect(
      harness.behavior.callRpc("claimPushSlot", claim("b")),
    ).resolves.toEqual({ status: "granted" });
  });

  it("меняет лимит через CLI, хранит его и сразу применяет", async () => {
    const { pult, harness } = await setup(options);
    await harness.behavior.callRpc("claimPushSlot", claim("a"));
    await expect(
      harness.behavior.runCli(["push", "host-a"]),
    ).resolves.toMatchObject({ exitCode: 0, stdout: "Laptop: auto, 1" });
    await expect(
      harness.behavior.runCli(["push", "host-a", "off"]),
    ).resolves.toMatchObject({ exitCode: 0, stdout: "Laptop: off" });
    await expect(pult.storage.kv.get("push-limits")).resolves.toEqual([
      { hostId: "host-a", limit: "off" },
    ]);
    await expect(
      harness.behavior.callRpc("claimPushSlot", claim("b")),
    ).resolves.toEqual({ status: "granted" });
    await expect(
      harness.behavior.runCli(["push", "host-a", "0"]),
    ).resolves.toMatchObject({ exitCode: 1 });
    await harness.behavior.runCli(["push", "host-a", "auto"]);
    await expect(pult.storage.kv.get("push-limits")).resolves.toEqual([]);
  });
});
