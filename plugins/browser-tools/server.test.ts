import { randomUUID } from "node:crypto";
import {
  createFakePluginHost,
  makePluginAgentConfigurationContext,
  makeThreadResponse,
} from "@pult/plugin-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import plugin from "./server.js";
import {
  pageErrorsSchema,
  snapshotSchema,
  tabsSchema,
  type Snapshot,
  type Target,
} from "./contracts.js";

const target: Target = {
  hostId: "host",
  instanceId: "native",
  generation: "generation",
  tabId: "tab",
};
const privateEndpoint = "ws://127.0.0.1:9999/cdp?token=private-token";
const hosts: ReturnType<typeof createFakePluginHost>[] = [];
afterEach(async () => {
  await Promise.all(
    hosts.splice(0).map((host) => host.harness.lifecycle.dispose()),
  );
  vi.useRealTimers();
});

async function setup() {
  let generation = target.generation;
  let control: {
    leaseId: string;
    controllerLabel: string;
    expiresAt: number;
  } | null = null;
  let threadId = "thread-test";
  const events: string[] = [];
  let current: Snapshot;
  const worker = vi.fn(
    async ({
      method,
      input,
    }: {
      method: string;
      input: unknown;
    }): Promise<unknown> => {
      events.push(method);
      if (
        method === "open" ||
        method === "snapshot" ||
        method === "click" ||
        method === "fill"
      ) {
        current = {
          snapshotId: randomUUID(),
          target,
          url: "https://example.test",
          title: "Страница",
          tree: '- button "Готово" [ref=e1]',
          frames: [],
          truncated: false,
        };
        return current;
      }
      if (method === "frames")
        return { snapshotId: current.snapshotId, frames: [] };
      if (method === "inspect")
        return {
          snapshotId: current.snapshotId,
          ref: "e1",
          tagName: "BUTTON",
          aria: "button",
          text: "Готово",
          attributes: {},
          visible: true,
          enabled: true,
          editable: false,
          bounds: null,
        };
      if (method === "errors") {
        const { reload } = z.object({ reload: z.boolean() }).parse(input);
        if (reload) current = { ...current, snapshotId: randomUUID() };
        return {
          snapshotId: current.snapshotId,
          url: "https://example.test/",
          errors: [
            {
              kind: "exception",
              text: "Корзина пуста",
              url: null,
              status: null,
              count: 2,
            },
          ],
          truncated: false,
        };
      }
      if (method === "close") return { ok: true };
      throw new Error(`Unexpected ${method}: ${JSON.stringify(input)}`);
    },
  );
  const fake = createFakePluginHost({
    pluginId: "pult--browser-tools",
    agentSkillIds: ["browser-tools"],
    experimental_callHostRpc: worker,
  });
  hosts.push(fake);
  fake.harness.sdk.stub("threads.get", async () =>
    makeThreadResponse({ environmentId: "environment" }),
  );
  fake.harness.sdk.stub("environments.get", async () => ({
    id: "environment",
    hostId: "host",
  }));
  fake.harness.sdk.stub(
    "experimental_desktopBrowsers.listInstances",
    async () => ({
      instances: [
        { hostId: "host", instanceId: "native", generation, label: "Pult" },
      ],
    }),
  );
  fake.harness.sdk.stub("experimental_desktopBrowsers.listTabs", async () => ({
    tabs: [
      {
        tabId: "tab",
        threadId,
        url: "https://example.test",
        title: "Страница",
        presentation: "reveal",
        control,
      },
    ],
  }));
  fake.harness.sdk.stub(
    "experimental_desktopBrowsers.acquireControl",
    async (input) => {
      events.push("acquire");
      control = {
        leaseId: randomUUID(),
        controllerLabel: "Browser Tools",
        expiresAt: Date.now() + 600_000,
      };
      return {
        ...target,
        threadId: "thread-test",
        tabIds: ["tab"],
        ...control,
      };
    },
  );
  fake.harness.sdk.stub(
    "experimental_desktopBrowsers.openConnection",
    async () => ({
      hostId: "host",
      expiresAt: Date.now() + 600_000,
      wsEndpoint: privateEndpoint,
    }),
  );
  fake.harness.sdk.stub(
    "experimental_desktopBrowsers.releaseControl",
    async () => {
      events.push("release");
      control = null;
      return { ok: true };
    },
  );
  const subscriptions: Parameters<
    typeof fake.pult.sdk.experimental_desktopBrowsers.subscribe
  >[0][] = [];
  fake.harness.sdk.stub("experimental_desktopBrowsers.subscribe", (input) => {
    subscriptions.push(input);
    return { dispose() {} };
  });
  await plugin(fake.pult);
  const snapshot = async () =>
    snapshotSchema.parse(
      await fake.harness.behavior.callRpc("snapshot", {
        threadId: "thread-test",
        target,
      }),
    );
  return {
    ...fake,
    worker,
    events,
    subscriptions,
    snapshot,
    setGeneration(value: string) {
      generation = value;
    },
    setThread(value: string) {
      threadId = value;
    },
    takeOver() {
      control = {
        leaseId: "other",
        controllerLabel: "Human",
        expiresAt: Date.now() + 1000,
      };
    },
  };
}

describe("Сервер встроенного браузера", () => {
  it("включает нативные инструменты и навык по умолчанию", async () => {
    const h = await setup();
    const configuration = await h.harness.resolveAgentConfiguration(
      makePluginAgentConfigurationContext(),
    );
    expect(configuration.tools.map((tool) => tool.name)).toEqual([
      "browser_tabs",
      "browser_snapshot",
      "browser_frames",
      "browser_inspect",
      "browser_click",
      "browser_fill",
      "browser_errors",
      "browser_release",
    ]);
    expect(configuration.skills).toEqual(["browser-tools"]);
    await expect(
      h.harness.behavior.callAgentTool("browser_tabs", { threadId: "other" }),
    ).rejects.toThrow();
    await h.harness.behavior.callAgentTool(
      "browser_tabs",
      {},
      { threadId: "thread-test" },
    );
    expect(
      h.harness.sdk
        .callsTo("experimental_desktopBrowsers.listTabs")
        .at(-1)?.[0],
    ).toMatchObject({ threadId: "thread-test" });
  });

  it("выбирает хост окружения и перечисляет только вкладки треда", async () => {
    const h = await setup();
    const result = tabsSchema.parse(
      await h.harness.behavior.callRpc("tabs", { threadId: "thread-test" }),
    );
    expect(result.tabs[0]?.target).toEqual(target);
    expect(
      h.harness.sdk.callsTo(
        "experimental_desktopBrowsers.listInstances",
      )[0]?.[0],
    ).toEqual({ hostId: "host" });
    h.setThread("other");
    expect(
      await h.harness.behavior.callRpc("tabs", { threadId: "thread-test" }),
    ).toEqual({ tabs: [] });
  });

  it("проверяет поколение и принадлежность до захвата управления", async () => {
    const h = await setup();
    h.setGeneration("obsolete");
    await expect(h.snapshot()).rejects.toThrow(/target|generation|tabs/i);
    expect(
      h.harness.sdk.callsTo("experimental_desktopBrowsers.acquireControl"),
    ).toHaveLength(0);
    h.setGeneration(target.generation);
    h.setThread("other");
    await expect(h.snapshot()).rejects.toThrow(/thread|target|tabs/i);
    expect(
      h.harness.sdk.callsTo("experimental_desktopBrowsers.acquireControl"),
    ).toHaveLength(0);
  });

  it("хранит сессию в SQLite и передаёт приватное подключение только хосту", async () => {
    const h = await setup();
    const snapshot = await h.snapshot();
    expect(JSON.stringify(snapshot)).not.toContain("private-token");
    expect(
      h.worker.mock.calls.find(([call]) => call.method === "open")?.[0].input,
    ).toMatchObject({ wsEndpoint: privateEndpoint, target, depth: 12 });
    const row = h.pult.storage
      .database()
      .prepare("SELECT count(*) AS count FROM browser_tools_sessions")
      .get();
    expect(row).toEqual({ count: 1 });
    expect(
      h.harness.sdk.callsTo(
        "experimental_desktopBrowsers.acquireControl",
      )[0]?.[0],
    ).toMatchObject({
      ttlMs: 600_000,
      tabIds: ["tab"],
      threadId: "thread-test",
    });
  });

  it("отклоняет чужие и устаревшие снимки, возвращает свежие после действий", async () => {
    const h = await setup();
    const first = await h.snapshot();
    await expect(
      h.harness.behavior.callRpc("click", {
        threadId: "other",
        snapshotId: first.snapshotId,
        ref: "e1",
      }),
    ).rejects.toThrow(/snapshot|thread/i);
    const second = snapshotSchema.parse(
      await h.harness.behavior.callRpc("fill", {
        threadId: "thread-test",
        snapshotId: first.snapshotId,
        ref: "e1",
        value: "Ника",
      }),
    );
    expect(second.snapshotId).not.toBe(first.snapshotId);
    await expect(
      h.harness.behavior.callRpc("frames", {
        threadId: "thread-test",
        snapshotId: first.snapshotId,
      }),
    ).rejects.toThrow(/snapshot/i);
    const third = await h.snapshot();
    expect(third.snapshotId).not.toBe(second.snapshotId);
    expect(
      h.worker.mock.calls.filter(([call]) => call.method === "open"),
    ).toHaveLength(1);
  });

  it("после чтения ошибок с перезагрузкой принимает только новый снимок", async () => {
    const h = await setup();
    const first = await h.snapshot();
    const input = { threadId: "thread-test", snapshotId: first.snapshotId };
    const same = pageErrorsSchema.parse(
      await h.harness.behavior.callRpc("errors", input),
    );
    expect(same).toMatchObject({
      snapshotId: first.snapshotId,
      errors: [{ text: "Корзина пуста", count: 2 }],
    });
    const reloaded = pageErrorsSchema.parse(
      await h.harness.behavior.callRpc("errors", { ...input, reload: true }),
    );
    expect(reloaded.snapshotId).not.toBe(first.snapshotId);
    await expect(h.harness.behavior.callRpc("frames", input)).rejects.toThrow(
      /obsolete/,
    );
    await expect(
      h.harness.behavior.callRpc("errors", {
        threadId: "other",
        snapshotId: reloaded.snapshotId,
      }),
    ).rejects.toThrow(/obsolete/);
    const next = { ...input, snapshotId: reloaded.snapshotId };
    await expect(
      h.harness.behavior.callRpc("frames", next),
    ).resolves.toMatchObject({ snapshotId: reloaded.snapshotId });
    await expect(h.harness.behavior.callRpc("release", next)).resolves.toEqual({
      ok: true,
    });
  });

  it("сериализует одновременное открытие одной вкладки", async () => {
    const h = await setup();
    const first = h.snapshot();
    const second = h.snapshot();
    await Promise.all([first, second]);
    expect(
      h.worker.mock.calls.filter(([call]) => call.method === "open"),
    ).toHaveLength(1);
    expect(
      h.harness.sdk.callsTo("experimental_desktopBrowsers.acquireControl"),
    ).toHaveLength(1);
    expect(h.events).toEqual(["acquire", "open", "snapshot"]);
  });

  it("не восстанавливает управление после перехвата и закрывает соединение раньше lease", async () => {
    const h = await setup();
    const first = await h.snapshot();
    h.takeOver();
    await expect(
      h.harness.behavior.callRpc("click", {
        threadId: "thread-test",
        snapshotId: first.snapshotId,
        ref: "e1",
      }),
    ).rejects.toThrow(/control|snapshot|tabs/i);
    expect(h.events.slice(-2)).toEqual(["close", "release"]);
    expect(
      h.harness.sdk.callsTo("experimental_desktopBrowsers.acquireControl"),
    ).toHaveLength(1);
    expect(
      h.worker.mock.calls.filter(([call]) => call.method === "click"),
    ).toHaveLength(0);
  });

  it("удаляет подключения при завершении треда и сохраняет пользовательские вкладки", async () => {
    const h = await setup();
    const first = await h.snapshot();
    await h.harness.behavior.emitThreadEvent("thread.idle", {
      thread: makeThreadResponse({ id: "thread-test" }),
      lastAssistantText: null,
    });
    expect(h.events.slice(-2)).toEqual(["close", "release"]);
    await expect(
      h.harness.behavior.callRpc("frames", {
        threadId: "thread-test",
        snapshotId: first.snapshotId,
      }),
    ).rejects.toThrow(/snapshot/i);
    expect(
      h.harness.sdk.callsTo("experimental_desktopBrowsers.closeTab"),
    ).toHaveLength(0);
  });

  it("истекает через десять минут и освобождает управление", async () => {
    vi.useFakeTimers();
    const h = await setup();
    await h.snapshot();
    await vi.advanceTimersByTimeAsync(600_001);
    expect(h.events.slice(-2)).toEqual(["close", "release"]);
  });

  it("редактирует ошибки подключения и очищает незавершённое открытие", async () => {
    const h = await setup();
    h.worker.mockRejectedValueOnce(
      new Error(`Cannot connect ${privateEndpoint}`),
    );
    const error = await h.snapshot().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toMatch(/browser|snapshot|tabs/i);
    expect(String(error)).not.toContain(privateEndpoint);
    expect(String(error)).not.toContain("private-token");
    expect(String(error)).not.toContain("127.0.0.1:9999");
    expect(h.events).toContain("release");
  });
  it("не выполняет второе действие со снимком, обновлённым первым действием", async () => {
    const h = await setup();
    const first = await h.snapshot();
    const input = {
      threadId: "thread-test",
      snapshotId: first.snapshotId,
      ref: "e1",
    };
    const results = await Promise.allSettled([
      h.harness.behavior.callRpc("click", input),
      h.harness.behavior.callRpc("click", input),
    ]);
    expect(results.map((result) => result.status)).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(
      h.worker.mock.calls.filter(([call]) => call.method === "click"),
    ).toHaveLength(1);
    expect(h.events).not.toContain("close");
  });

  it("отменяет обновление снимка, даже если хост завершил запрос после отмены", async () => {
    const h = await setup();
    const first = await h.snapshot();
    const controller = new AbortController();
    h.worker.mockImplementationOnce(async () => {
      controller.abort();
      return { ...first, snapshotId: randomUUID() };
    });
    const result = await h.harness.behavior.callAgentTool(
      "browser_snapshot",
      { target },
      { signal: controller.signal },
    );
    expect(result).toMatchObject({ isError: true });
    expect(h.events.slice(-2)).toEqual(["close", "release"]);
  });

  it("объединяет повторные сигналы потери подключения в одну очистку", async () => {
    const h = await setup();
    await h.snapshot();
    h.subscriptions[0]!.onError(new Error("disconnected"));
    h.subscriptions[0]!.onError(new Error("disconnected"));
    h.subscriptions[0]!.onError(new Error("disconnected"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      h.worker.mock.calls.filter(([call]) => call.method === "close"),
    ).toHaveLength(1);
    expect(
      h.harness.sdk.callsTo("experimental_desktopBrowsers.releaseControl"),
    ).toHaveLength(1);
  });

  it("сообщает об отложенной очистке и повторяет её после восстановления хоста", async () => {
    vi.useFakeTimers();
    const h = await setup();
    const first = await h.snapshot();
    h.worker.mockRejectedValueOnce(new Error("Host disconnected"));
    await expect(
      h.harness.behavior.callRpc("release", {
        threadId: "thread-test",
        snapshotId: first.snapshotId,
      }),
    ).rejects.toThrow(/cleanup|reconnect|pending/i);
    await vi.advanceTimersByTimeAsync(1001);
    expect(
      h.pult.storage
        .database()
        .prepare("SELECT count(*) AS count FROM browser_tools_sessions")
        .get(),
    ).toEqual({ count: 0 });
  });

  it("очищает сессию при завершении хостового воркера", async () => {
    const h = await setup();
    const first = await h.snapshot();
    await h.harness.experimental_emitHostWorkerExit("host");
    await expect(
      h.harness.behavior.callRpc("inspect", {
        threadId: "thread-test",
        snapshotId: first.snapshotId,
        ref: "e1",
      }),
    ).rejects.toThrow(/snapshot/i);
    expect(h.events.slice(-2)).toEqual(["close", "release"]);
  });

  it("использует те же обработчики через официальный CLI хост", async () => {
    const h = await setup();
    const registration = h.harness.registrations.cli;
    expect(registration).toBeDefined();
    const result = await registration!.run(["tabs"], {
      threadId: "thread-test",
    });
    expect(result.exitCode).toBe(0);
    expect(
      tabsSchema.parse(JSON.parse(result.stdout!)).tabs[0]?.target,
    ).toEqual(target);
  });

  it("забывает отозванный lease и разрешает явно снять новый снимок", async () => {
    const h = await setup();
    const first = await h.snapshot();
    h.takeOver();
    h.harness.sdk.stub(
      "experimental_desktopBrowsers.releaseControl",
      async () => {
        throw new Error("Lease has been revoked");
      },
    );
    await expect(
      h.harness.behavior.callRpc("frames", {
        threadId: "thread-test",
        snapshotId: first.snapshotId,
      }),
    ).rejects.toThrow(/snapshot/i);
    const fresh = await h.snapshot();
    expect(fresh.snapshotId).not.toBe(first.snapshotId);
    expect(
      h.harness.sdk.callsTo("experimental_desktopBrowsers.acquireControl"),
    ).toHaveLength(2);
  });
  it("сохраняет очистку при успешном ответе без снятия нативного lease", async () => {
    vi.useFakeTimers();
    const h = await setup();
    const first = await h.snapshot();
    let attempts = 0;
    h.harness.sdk.stub(
      "experimental_desktopBrowsers.releaseControl",
      async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("Native release disconnected");
        return { ok: true };
      },
    );
    await expect(
      h.harness.behavior.callRpc("release", {
        threadId: "thread-test",
        snapshotId: first.snapshotId,
      }),
    ).rejects.toThrow(/cleanup|pending/i);
    const stored = () =>
      h.pult.storage
        .database()
        .prepare("SELECT count(*) AS count FROM browser_tools_sessions")
        .get();
    expect(stored()).toEqual({ count: 1 });
    await vi.advanceTimersByTimeAsync(1001);
    expect(attempts).toBe(2);
    expect(stored()).toEqual({ count: 1 });
    await expect(h.snapshot()).rejects.toThrow(/cleanup|pending/i);
    expect(
      h.harness.sdk.callsTo("experimental_desktopBrowsers.acquireControl"),
    ).toHaveLength(1);
    h.takeOver();
    await vi.advanceTimersByTimeAsync(1001);
    expect(stored()).toEqual({ count: 0 });
  });
  it("регистрируется до запуска сервера без доступа к SDK", async () => {
    const fake = createFakePluginHost({
      pluginId: "pult--browser-tools",
      agentSkillIds: ["browser-tools"],
    });
    hosts.push(fake);
    const sdk = fake.pult.sdk;
    let listening = false;
    let reads = 0;
    Object.defineProperty(fake.pult, "sdk", {
      get() {
        reads += 1;
        if (!listening)
          throw new Error(
            "pult.sdk is not available until the server is listening",
          );
        return sdk;
      },
    });
    await expect(plugin(fake.pult)).resolves.toBeUndefined();
    expect(reads).toBe(0);
    listening = true;
    fake.harness.sdk.stub(
      "experimental_desktopBrowsers.listInstances",
      async () => ({ instances: [] }),
    );
    await expect(
      fake.harness.behavior.callRpc("tabs", {
        threadId: "thread-test",
        hostId: "host",
      }),
    ).resolves.toEqual({ tabs: [] });
    expect(reads).toBeGreaterThan(0);
  });

  it("сохраняет старую сессию до запуска сервера и очищает её позже из таймера", async () => {
    vi.useFakeTimers();
    const h = await setup();
    const sessionId = randomUUID();
    const oldSnapshotId = randomUUID();
    const record = {
      sessionId,
      threadId: "thread-test",
      target,
      leaseId: "stale-lease",
      expiresAt: Date.now() + 600_000,
      snapshotId: oldSnapshotId,
      closing: false,
    };
    h.pult.storage
      .database()
      .prepare(
        "INSERT INTO browser_tools_sessions (session_id, thread_id, target_key, snapshot_id, record) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        sessionId,
        record.threadId,
        JSON.stringify([
          record.threadId,
          target.hostId,
          target.instanceId,
          target.generation,
          target.tabId,
        ]),
        oldSnapshotId,
        JSON.stringify(record),
      );
    const sdk = h.pult.sdk;
    let listening = false;
    let startupReads = 0;
    const reloaded = await h.harness.lifecycle.reload(async (pult) => {
      Object.defineProperty(pult, "sdk", {
        get() {
          if (!listening) {
            startupReads += 1;
            throw new Error(
              "pult.sdk is not available until the server is listening",
            );
          }
          return sdk;
        },
      });
      await plugin(pult);
      expect(h.worker.mock.calls).toHaveLength(0);
    });
    hosts.push(reloaded);
    expect(startupReads).toBe(0);
    const stored = reloaded.pult.storage
      .database()
      .prepare(
        "SELECT snapshot_id, record FROM browser_tools_sessions WHERE session_id = ?",
      )
      .get(sessionId);
    expect(stored).toMatchObject({
      snapshot_id: null,
      record: expect.stringContaining('"closing":true'),
    });
    listening = true;
    await vi.advanceTimersByTimeAsync(1001);
    expect(
      h.worker.mock.calls.filter(([call]) => call.method === "close"),
    ).toHaveLength(1);
    expect(
      reloaded.pult.storage
        .database()
        .prepare("SELECT count(*) AS count FROM browser_tools_sessions")
        .get(),
    ).toEqual({ count: 0 });
  });
});
