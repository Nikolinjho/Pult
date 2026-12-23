// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";

import type { PluginBrowserPultSdk } from "@pult/plugin-sdk/app";
import type { Usage } from "./usage.js";

const app = await loadPluginApp(() => import("./app"));

const scrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);

afterEach(() => {
  cleanup();
  if (scrollIntoView === undefined) {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  } else {
    Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  }
});

const emptyUsage: Usage = {
  runningCount: 0,
  runningByHost: {},
  waiting: [],
  pushes: [],
};
const sdk = { subscribe: () => () => {} };

const hosts = [
  {
    id: "host-a",
    name: "Laptop",
    status: "connected" as const,
    availableParallelism: 8,
    totalMemoryBytes: 16 * 1024 ** 3,
    automaticLimit: 4,
    effectiveLimit: 4,
    override: null,
    pushLimit: { setting: "auto" as const, automatic: 1, effective: 1 },
  },
  {
    id: "host-b",
    name: "Studio",
    status: "disconnected" as const,
    availableParallelism: null,
    totalMemoryBytes: null,
    automaticLimit: 1,
    effectiveLimit: 1,
    override: null,
    pushLimit: { setting: "auto" as const, automatic: 1, effective: 1 },
  },
];

interface ConfigurationInput {
  globalLimit: number | null;
  hostOverrides: Array<{ hostId: string; limit: number }>;
}

function configurationInput(input: unknown): ConfigurationInput {
  if (typeof input !== "object" || input === null) {
    throw new Error("Expected configuration input");
  }
  const globalLimit = Reflect.get(input, "globalLimit");
  const rawOverrides = Reflect.get(input, "hostOverrides");
  if (
    (globalLimit !== null && typeof globalLimit !== "number") ||
    !Array.isArray(rawOverrides)
  ) {
    throw new Error("Expected configuration input");
  }
  const hostOverrides = rawOverrides.map((rawOverride) => {
    if (typeof rawOverride !== "object" || rawOverride === null) {
      throw new Error("Expected host override");
    }
    const hostId = Reflect.get(rawOverride, "hostId");
    const limit = Reflect.get(rawOverride, "limit");
    if (typeof hostId !== "string" || typeof limit !== "number") {
      throw new Error("Expected host override");
    }
    return { hostId, limit };
  });
  return { globalLimit, hostOverrides };
}

describe("Concurrency limit settings", () => {
  it("shows compact automatic per-host defaults", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        sdk,
        rpc: {
          getUsage: () => emptyUsage,
          getConfiguration: () => ({
            globalLimit: null,
            hostOverrides: [],
            hosts,
          }),
          setConfiguration: (input) => ({
            ...configurationInput(input),
            hosts,
          }),
        },
      },
    );

    expect(await slot.findByText("Host limits")).toBeTruthy();
    expect(
      slot.getByText("Auto follows the processors and memory of each host."),
    ).toBeTruthy();
    expect(slot.getByText("8 processors · 16 GB")).toBeTruthy();
    expect(slot.getByText("Offline")).toBeTruthy();
    expect(
      slot
        .getByRole("spinbutton", { name: "Laptop thread limit" })
        .getAttribute("placeholder"),
    ).toBe("Auto (4)");
  });

  it("saves overall and per-host limits without accepting invalid numbers", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        sdk,
        rpc: {
          getUsage: () => emptyUsage,
          getConfiguration: () => ({
            globalLimit: null,
            hostOverrides: [],
            hosts,
          }),
          setConfiguration: (input) => {
            const configuration = configurationInput(input);
            return {
              ...configuration,
              hosts: hosts.map((host) => {
                const override = configuration.hostOverrides.find(
                  (candidate) => candidate.hostId === host.id,
                );
                return override === undefined
                  ? host
                  : {
                      ...host,
                      effectiveLimit: override.limit,
                      override: override.limit,
                    };
              }),
            };
          },
        },
      },
    );

    const overall = await slot.findByRole("spinbutton", {
      name: "Overall thread limit",
    });
    fireEvent.change(overall, { target: { value: "1.5" } });
    fireEvent.blur(overall);
    expect((await slot.findByRole("alert")).textContent).toBe(
      "Use a whole number from 0 to 10000, or leave blank.",
    );
    expect(
      slot.rpcCalls.filter((call) => call.method === "setConfiguration"),
    ).toHaveLength(0);

    fireEvent.change(overall, { target: { value: "3" } });
    fireEvent.blur(overall);
    await waitFor(() =>
      expect(slot.rpcCalls).toContainEqual({
        method: "setConfiguration",
        input: { globalLimit: 3, hostOverrides: [] },
      }),
    );

    const laptop = slot.getByRole("spinbutton", {
      name: "Laptop thread limit",
    });
    fireEvent.change(laptop, { target: { value: "2" } });
    fireEvent.blur(laptop);
    await waitFor(() =>
      expect(slot.rpcCalls).toContainEqual({
        method: "setConfiguration",
        input: {
          globalLimit: 3,
          hostOverrides: [{ hostId: "host-a", limit: 2 }],
        },
      }),
    );
  });
});

describe("Очередь тредов в настройках", () => {
  const limits = {
    globalLimit: 10,
    hostOverrides: [{ hostId: "host-a", limit: 4 }],
    hosts: [{ ...hosts[0]!, effectiveLimit: 4, override: 4 }, hosts[1]!],
  };

  function withQueue(): Usage {
    return {
      runningCount: 6,
      runningByHost: { "host-a": 4 },
      pushes: [],
      waiting: [
        {
          id: "thr_a",
          title: "Сводка",
          hostId: "host-a",
          queuedAt: Date.now() - 8 * 60_000,
        },
        {
          id: "thr_b",
          title: "Проверка",
          hostId: "host-a",
          queuedAt: Date.now() - 1_000,
        },
      ],
    };
  }

  it("выбирает загруженную машину, показывает время и открывает выбранный тред", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        uiPreferences: { "appearance.language": "ru" },
        sdk,
        rpc: {
          getConfiguration: () => ({
            ...limits,
            hosts: [...limits.hosts].reverse(),
          }),
          getUsage: withQueue,
        },
      },
    );
    expect(await slot.findByText("Занято 6 из 10")).toBeTruthy();
    const laptop = slot.getByRole("button", { name: /Laptop/, pressed: true });
    expect(within(laptop).getByText("Занято 4 из 4")).toBeTruthy();
    expect(within(laptop).getByText("Ждут 2")).toBeTruthy();
    expect(slot.getByText("Ограничение на Laptop")).toBeTruthy();
    expect(slot.getByText("8 мин")).toBeTruthy();
    expect(slot.getByText("< 1 мин")).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: /Сводка/ }));
    expect(slot.navigateCalls).toEqual([
      { method: "toThread", threadId: "thr_a" },
    ]);
    fireEvent.click(slot.getByRole("button", { name: /Studio/ }));
    expect(slot.getByText("На Studio нет ожидающих тредов.")).toBeTruthy();
    expect(slot.queryByText("Сводка")).toBeNull();
    expect(slot.getByText("Не в сети")).toBeTruthy();
    fireEvent.click(laptop);
    expect(slot.getByText("Сводка")).toBeTruthy();
    expect(
      slot.rpcCalls.some(({ method }) => method === "setConfiguration"),
    ).toBe(false);
  });

  it("объясняет общий лимит раньше лимита машины и различает паузу и отсутствие лимита", async () => {
    let globalLimit: number | null = 6;
    let hostLimit = 4;
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        sdk,
        rpc: {
          getUsage: withQueue,
          getConfiguration: () => ({
            globalLimit,
            hostOverrides: [{ hostId: "host-a", limit: hostLimit }],
            hosts: [
              { ...hosts[0]!, effectiveLimit: hostLimit, override: hostLimit },
            ],
          }),
        },
      },
    );
    expect(
      await slot.findByText("Overall limit reached across all hosts · Laptop"),
    ).toBeTruthy();
    expect(slot.getByText("8 min")).toBeTruthy();
    globalLimit = 0;
    await slot.emitRealtime("configuration-changed", {});
    expect(
      await slot.findByText("Starts paused on all hosts · Laptop"),
    ).toBeTruthy();
    expect(slot.getByText("6 running · Paused")).toBeTruthy();
    hostLimit = 0;
    globalLimit = null;
    await slot.emitRealtime("configuration-changed", {});
    expect(await slot.findByText("Starts paused on Laptop")).toBeTruthy();
    expect(slot.getByText("6 running · Unlimited")).toBeTruthy();
    expect(slot.getByText("4 running · Paused")).toBeTruthy();
  });

  it("оставляет доступ к ожидающему треду без машины", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        sdk,
        rpc: {
          getConfiguration: () => ({
            globalLimit: 0,
            hostOverrides: [],
            hosts: [],
          }),
          getUsage: () => ({
            ...emptyUsage,
            waiting: [
              {
                id: "thr_c",
                title: "Review",
                hostId: null,
                queuedAt: Date.now(),
              },
            ],
          }),
        },
      },
    );
    expect(await slot.findByText("No hosts available.")).toBeTruthy();
    expect(
      slot.getByText("No matching host · Starts paused on all hosts"),
    ).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: /Review/ }));
    expect(slot.navigateCalls).toEqual([
      { method: "toThread", threadId: "thr_c" },
    ]);
  });

  it("обновляет очередь без потери черновика и объединяет частые события", async () => {
    type Subscription = Parameters<PluginBrowserPultSdk["subscribe"]>[0];
    const subscriptions: Subscription[] = [];
    const unsubscribe = vi.fn();
    const getUsage = vi
      .fn()
      .mockReturnValueOnce(withQueue())
      .mockReturnValue(emptyUsage);
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        sdk: {
          subscribe(subscription) {
            subscriptions.push(subscription);
            return unsubscribe;
          },
        },
        rpc: { getConfiguration: () => limits, getUsage },
      },
    );
    expect(await slot.findByText("Сводка")).toBeTruthy();
    const input = slot.getByRole("spinbutton", { name: "Laptop thread limit" });
    fireEvent.change(input, { target: { value: "12" } });
    const subscription = subscriptions.find(
      (item) => item.event === "thread:changed",
    );
    if (subscription?.event !== "thread:changed")
      throw new Error("Нет подписки");
    for (const change of ["queue-changed", "status-changed"] as const) {
      subscription.callback({
        type: "changed",
        entity: "thread",
        changes: [change],
      });
    }
    expect(
      await slot.findByText("No threads are waiting on Laptop."),
    ).toBeTruthy();
    expect(slot.queryByText("Сводка")).toBeNull();
    expect(slot.getByDisplayValue("12")).toBe(input);
    expect(getUsage).toHaveBeenCalledTimes(2);
    slot.unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("после переподключения сверяет очередь с новыми лимитами и сохраняет ввод", async () => {
    let globalLimit = 10;
    const getUsage = vi.fn(withQueue);
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        sdk,
        rpc: { getConfiguration: () => ({ ...limits, globalLimit }), getUsage },
      },
    );
    expect(await slot.findByText("Host limit reached on Laptop")).toBeTruthy();
    const field = slot.getByRole("spinbutton", { name: "Laptop thread limit" });
    fireEvent.change(field, { target: { value: "7" } });
    await slot.setRealtimeConnectionState("reconnecting");
    expect(slot.queryByText("Сводка")).toBeNull();
    globalLimit = 6;
    await slot.setRealtimeConnectionState("connected");
    expect(
      await slot.findByText("Overall limit reached across all hosts · Laptop"),
    ).toBeTruthy();
    expect(getUsage).toHaveBeenCalledTimes(2);
    expect(slot.getByDisplayValue("7")).toBe(field);
    expect(slot.getByText("4 of 4 in use")).toBeTruthy();
  });

  it("сохраняет форму при ошибке загрузки и повторяет запрос", async () => {
    const getUsage = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValue(withQueue());
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        uiPreferences: { "appearance.language": "ru" },
        sdk,
        rpc: { getConfiguration: () => limits, getUsage },
      },
    );
    expect(await slot.findByRole("alert")).toBeTruthy();
    expect(
      slot.getByRole("spinbutton", { name: "Лимит тредов на Laptop" }),
    ).toBeTruthy();
    expect(slot.queryByText(/Ждут 0/)).toBeNull();
    fireEvent.click(slot.getByRole("button", { name: "Повторить" }));
    expect(await slot.findByText("Сводка")).toBeTruthy();
  });
});

describe("Очередь git push в настройках", () => {
  it("показывает очередь push, открывает ждущий тред и меняет лимит", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        uiPreferences: { "appearance.language": "ru" },
        sdk,
        rpc: {
          getUsage: () => ({
            ...emptyUsage,
            pushes: [
              {
                requestId: "req_a",
                threadId: "thr_a",
                title: "Корзина",
                hostId: "host-a",
                running: true,
                since: Date.now(),
              },
              {
                requestId: "req_b",
                threadId: "thr_b",
                title: "Каталог",
                hostId: "host-a",
                running: false,
                since: Date.now() - 3 * 60_000,
              },
            ],
          }),
          getConfiguration: () => ({
            globalLimit: null,
            hostOverrides: [],
            hosts: [hosts[0]!],
          }),
          setPushLimit: () => ({
            globalLimit: null,
            hostOverrides: [],
            hosts: [
              {
                ...hosts[0]!,
                pushLimit: { setting: "off", automatic: 1, effective: null },
              },
            ],
          }),
        },
      },
    );
    expect(await slot.findByText("Занято 1 из 1")).toBeTruthy();
    expect(slot.getByText("Ждут push на Laptop")).toBeTruthy();
    expect(slot.queryByText("Корзина")).toBeNull();
    fireEvent.click(slot.getByRole("button", { name: /Каталог/ }));
    expect(slot.navigateCalls).toEqual([
      { method: "toThread", threadId: "thr_b" },
    ]);

    const trigger = slot.getByRole("combobox", {
      name: "Лимит push на Laptop",
    });
    expect(trigger.textContent).toContain("Авто (1)");
    Element.prototype.scrollIntoView = () => {};
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.click(await slot.findByRole("option", { name: "Без очереди" }));
    await waitFor(() =>
      expect(slot.rpcCalls).toContainEqual({
        method: "setPushLimit",
        input: { hostId: "host-a", limit: "off" },
      }),
    );
    expect(await slot.findByText("Запущено 1 · Без лимита")).toBeTruthy();
  });
});
