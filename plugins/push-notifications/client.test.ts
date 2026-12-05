// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PultDesktopWindowStateChangeHandler } from "@pult/desktop-contract";
import { createClientDelivery } from "./client.js";

class TestNotification {
  static permission: NotificationPermission = "granted";
  static instances: TestNotification[] = [];
  onclick: (() => void) | null = null;
  onclose: (() => void) | null = null;
  close = vi.fn();
  constructor(
    readonly title: string,
    readonly options: NotificationOptions,
  ) {
    TestNotification.instances.push(this);
  }
  get tag(): string {
    return this.options.tag ?? "";
  }
}
const message = {
  id: "event-1",
  title: "Finished",
  body: "Ready",
  threadId: "thread-1",
  channels: ["web"],
  actions: null,
};

function stubLocks() {
  const held = new Map<string, number>();
  const queued: (() => void)[] = [];
  const state = {
    paused: false,
    grant() {
      for (const run of queued.splice(0)) run();
    },
  };
  function request(
    name: string,
    ...args:
      | [LockOptions, LockGrantedCallback<unknown>]
      | [LockGrantedCallback<unknown>]
  ): Promise<unknown> {
    const callback = args.length === 2 ? args[1] : args[0];
    const run = async () => {
      held.set(name, (held.get(name) ?? 0) + 1);
      try {
        return await callback(null);
      } finally {
        const count = (held.get(name) ?? 1) - 1;
        if (count === 0) held.delete(name);
        else held.set(name, count);
      }
    };
    if (!state.paused || name !== "pult-notifications-web") return run();
    return new Promise((resolve, reject) =>
      queued.push(() => void run().then(resolve, reject)),
    );
  }
  vi.stubGlobal("navigator", {
    locks: {
      request,
      query: async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        return { held: [...held.keys()].map((name) => ({ name })) };
      },
    },
  });
  return state;
}

beforeEach(() => {
  TestNotification.permission = "granted";
  TestNotification.instances = [];
  localStorage.clear();
  vi.stubGlobal("Notification", TestNotification);
  vi.stubGlobal("isSecureContext", true);
  vi.spyOn(window, "focus").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Системные уведомления клиента", () => {
  it.each([
    { platform: "macos", icon: undefined },
    { platform: "linux", icon: "http://localhost:3000/icon-192.png" },
    { platform: "web", icon: "http://localhost:3000/icon-192.png" },
  ])(
    "выбирает иконку для $platform",
    async ({ platform, icon }) => {
      if (platform !== "web") vi.stubGlobal("pultDesktop", { platform });
      const delivery = createClientDelivery(vi.fn());
      await delivery.deliver(
        { ...message, channels: [platform === "web" ? "web" : "desktop"] },
        true,
      );
      expect(TestNotification.instances).toHaveLength(1);
      expect(TestNotification.instances[0]?.options.icon).toBe(icon);
      delivery.dispose();
    },
  );

  it.each([
    { platform: "linux", native: true },
    { platform: "macos", native: true },
    { platform: "windows", native: true },
    { platform: "web", native: false },
    { platform: "older-linux", native: false },
  ])(
    "активирует окно уведомления на $platform",
    async ({ platform, native }) => {
      const focusWindow = vi.fn();
      if (platform !== "web") {
        vi.stubGlobal(
          "pultDesktop",
          platform === "older-linux"
            ? { platform: "linux" }
            : { platform, focusWindow },
        );
      }
      const navigate = vi.fn();
      const delivery = createClientDelivery(navigate);
      await delivery.deliver(
        {
          ...message,
          channels: [platform === "web" ? "web" : "desktop"],
        },
        true,
      );
      expect(focusWindow).not.toHaveBeenCalled();
      const notification = TestNotification.instances[0]!;
      notification.onclick?.();
      expect(focusWindow).toHaveBeenCalledTimes(native ? 1 : 0);
      expect(window.focus).toHaveBeenCalledOnce();
      expect(navigate).toHaveBeenCalledWith(message.threadId);
      expect(notification.close).toHaveBeenCalled();
      delivery.dispose();
    },
  );

  it("повторно проверяет фокус треда после ожидания межоконной блокировки", async () => {
    let focused = false;
    vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const locks = stubLocks();
    locks.paused = true;
    const delivery = createClientDelivery(vi.fn(), () => "thread-1");
    const first = delivery.deliver(message, true);
    focused = true;
    locks.grant();
    await first;
    expect(TestNotification.instances).toHaveLength(0);
    focused = false;
    const second = delivery.deliver({ ...message, id: "background" }, true);
    locks.grant();
    await second;
    expect(TestNotification.instances).toHaveLength(1);
    delivery.dispose();
  });

  it("учитывает фокус в другом окне и возобновляет доставку после потери фокуса", async () => {
    stubLocks();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const focusedWindow = createClientDelivery(vi.fn(), () => "thread-1");
    hasFocus.mockReturnValue(false);
    const backgroundWindow = createClientDelivery(vi.fn(), () => "thread-2");
    await backgroundWindow.deliver(message, true);
    await focusedWindow.deliver(message, true);
    expect(TestNotification.instances).toHaveLength(0);
    window.dispatchEvent(new Event("blur"));
    await focusedWindow.deliver(message, true);
    expect(TestNotification.instances).toHaveLength(0);
    await backgroundWindow.deliver({ ...message, id: "event-2" }, true);
    expect(TestNotification.instances).toHaveLength(1);
    focusedWindow.dispose();
    backgroundWindow.dispose();
  });

  it("сохраняет тишину при фокусе во встроенном браузере до перехода в другое окно", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const listeners = new Set<PultDesktopWindowStateChangeHandler>();
    vi.stubGlobal("pultDesktop", {
      platform: "linux",
      getWindowState: async () => ({ isFullScreen: false, isFocused: true }),
      onWindowStateChange(listener: PultDesktopWindowStateChangeHandler) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    const delivery = createClientDelivery(vi.fn(), () => message.threadId);
    const desktopMessage = { ...message, channels: ["desktop"] };
    await delivery.deliver(desktopMessage, true);
    expect(TestNotification.instances).toHaveLength(0);
    for (const listener of listeners) {
      listener({ isFullScreen: false, isFocused: false });
    }
    await delivery.deliver({ ...desktopMessage, id: "after-blur" }, true);
    expect(TestNotification.instances).toHaveLength(1);
    delivery.dispose();
    expect(listeners.size).toBe(0);
  });

  it.each([
    {
      focused: true,
      visible: "visible",
      threadId: "other-thread",
      delivered: true,
    },
    { focused: true, visible: "hidden", threadId: "thread-1", delivered: true },
    {
      focused: true,
      visible: "visible",
      threadId: "thread-1",
      delivered: false,
    },
  ] as const)(
    "проверяет тред $threadId, видимость $visible и фокус $focused",
    async ({ focused, visible, threadId, delivered }) => {
      vi.spyOn(document, "hasFocus").mockReturnValue(focused);
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(visible);
      const delivery = createClientDelivery(vi.fn(), () => threadId);
      await delivery.deliver(message, true);
      expect(TestNotification.instances).toHaveLength(delivered ? 1 : 0);
      delivery.dispose();
    },
  );

  it("устраняет дубликаты между окнами до обновления их локального списка", async () => {
    stubLocks();
    vi.spyOn(Storage.prototype, "getItem").mockReturnValue(null);
    const first = createClientDelivery(vi.fn());
    const second = createClientDelivery(vi.fn());
    await first.deliver(message, true);
    await second.deliver(message, true);
    expect(TestNotification.instances).toHaveLength(1);
    first.dispose();
    second.dispose();
  });

  it("показывает один баннер на несколько окон, открывает тред и освобождает ресурсы", async () => {
    const navigate = vi.fn();
    const first = createClientDelivery(navigate);
    const second = createClientDelivery(navigate);
    await first.deliver(message, true);
    await second.deliver(message, true);
    expect(TestNotification.instances).toHaveLength(1);
    const notification = TestNotification.instances[0]!;
    expect(notification.options.body).toBe("Ready");
    notification.onclick?.();
    expect(window.focus).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith("thread-1");
    await first.deliver({ ...message, id: "event-2" }, true);
    first.dispose();
    expect(TestNotification.instances[1]?.close).toHaveBeenCalled();
    await first.deliver({ ...message, id: "event-3" }, true);
    expect(TestNotification.instances).toHaveLength(2);
    second.dispose();
  });

  it("закрывает уведомление только прочитанного треда", async () => {
    const delivery = createClientDelivery(vi.fn());
    await delivery.deliver(message, true);
    await delivery.deliver(
      { ...message, id: "event-2", threadId: "thread-2" },
      true,
    );
    const [read, other] = TestNotification.instances;

    delivery.dismiss({ threadId: "thread-1" });
    delivery.dismiss({ threadId: "thread-1" });
    delivery.dismiss({ thread: "thread-2" });

    expect(read?.close).toHaveBeenCalledOnce();
    expect(other?.close).not.toHaveBeenCalled();
    delivery.dispose();
  });

  it("учитывает канал, разрешение, отключение и ошибочный формат события", async () => {
    const delivery = createClientDelivery(vi.fn());
    await delivery.deliver(message, false);
    await delivery.deliver({ ...message, channels: ["desktop"] }, true);
    await delivery.deliver({ ...message, threadId: 3 }, true);
    TestNotification.permission = "denied";
    await delivery.deliver(message, true);
    expect(TestNotification.instances).toHaveLength(0);
    vi.stubGlobal("pultDesktop", {});
    TestNotification.permission = "granted";
    await delivery.deliver(message, true);
    await delivery.deliver({ ...message, channels: ["desktop"] }, true);
    expect(TestNotification.instances).toHaveLength(1);
    delivery.dispose();
  });

  it("пропускает мобильный WebView и продолжает доставку без локального хранилища", async () => {
    const delivery = createClientDelivery(vi.fn());
    vi.stubGlobal("pult", { native: {} });
    await delivery.deliver(message, true);
    expect(TestNotification.instances).toHaveLength(0);
    vi.stubGlobal("pult", undefined);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Unavailable");
    });
    await delivery.deliver(message, true);
    expect(TestNotification.instances).toHaveLength(1);
    delivery.dispose();
  });
});

describe("Режимы в фокусе, присутствие и действия", () => {
  it.each([
    { foreground: "full", threadId: "other", delivered: true },
    { foreground: "full", threadId: "thread-1", delivered: false },
    { foreground: "quiet", threadId: "other", delivered: false },
    { foreground: "off", threadId: "other", delivered: false },
  ] as const)(
    "в режиме $foreground при открытом треде $threadId показывает баннер: $delivered",
    async ({ foreground, threadId, delivered }) => {
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      const delivery = createClientDelivery(vi.fn(), () => threadId);
      await delivery.deliver(message, true, undefined, foreground);
      expect(TestNotification.instances).toHaveLength(delivered ? 1 : 0);
      delivery.dispose();
    },
  );

  it("в тихом режиме молчит, пока в фокусе любое окно того же адреса", async () => {
    stubLocks();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const focusedWindow = createClientDelivery(vi.fn(), () => null);
    hasFocus.mockReturnValue(false);
    const backgroundWindow = createClientDelivery(vi.fn(), () => null);
    await backgroundWindow.deliver(message, true, undefined, "quiet");
    expect(TestNotification.instances).toHaveLength(0);
    window.dispatchEvent(new Event("blur"));
    await backgroundWindow.deliver({ ...message, id: "later" }, true, undefined, "quiet");
    expect(TestNotification.instances).toHaveLength(1);
    focusedWindow.dispose();
    backgroundWindow.dispose();
  });

  it("сообщает о фокусе, активности не чаще раза в 30 секунд и о потере фокуса", () => {
    vi.stubGlobal("pultDesktop", { platform: "macos" });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    let now = 0;
    const reportPresence = vi.fn();
    const delivery = createClientDelivery(vi.fn(), () => null, {
      reportPresence,
      now: () => now,
    });
    expect(reportPresence).toHaveBeenLastCalledWith(
      expect.objectContaining({ channel: "desktop", focused: true }),
    );
    now = 10_000;
    window.dispatchEvent(new Event("keydown"));
    expect(reportPresence).toHaveBeenCalledTimes(1);
    now = 31_000;
    window.dispatchEvent(new Event("pointerdown"));
    expect(reportPresence).toHaveBeenCalledTimes(2);
    hasFocus.mockReturnValue(false);
    window.dispatchEvent(new Event("blur"));
    expect(reportPresence).toHaveBeenLastCalledWith(
      expect.objectContaining({ focused: false }),
    );
    now = 100_000;
    window.dispatchEvent(new Event("keydown"));
    expect(reportPresence).toHaveBeenCalledTimes(3);
    const clientIds = new Set(
      reportPresence.mock.calls.map(([report]) => report.clientId),
    );
    expect(clientIds.size).toBe(1);
    delivery.dispose();
    expect(reportPresence).toHaveBeenCalledTimes(3);
  });

  it("не сообщает о присутствии из мобильного WebView и без фокуса", () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const reportPresence = vi.fn();
    const background = createClientDelivery(vi.fn(), () => null, {
      reportPresence,
    });
    background.dispose();
    vi.stubGlobal("pult", { native: {} });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const mobile = createClientDelivery(vi.fn(), () => null, {
      reportPresence,
    });
    mobile.dispose();
    expect(reportPresence).not.toHaveBeenCalled();
  });

  const actionable = {
    ...message,
    channels: ["desktop"],
    actions: {
      interactionId: "interaction-1",
      buttons: [
        { label: "Allow once", answer: { kind: "decision", decision: "allow_once" } },
        { label: "Deny", answer: { kind: "decision", decision: "deny" } },
      ],
      reply: null,
    },
  };

  function actionableDesktop(response: unknown) {
    const showActionableNotification = vi.fn(async () => response);
    const showNotification = vi.fn(async () => false);
    const focusWindow = vi.fn();
    vi.stubGlobal("pultDesktop", {
      platform: "macos",
      showActionableNotification,
      showNotification,
      focusWindow,
    });
    return { showActionableNotification, showNotification, focusWindow };
  }

  it("передаёт кнопки в уведомление Mac и отвечает выбранной кнопкой", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const desktop = actionableDesktop({ kind: "action", index: 1 });
    const answer = vi.fn(async () => undefined);
    const navigate = vi.fn();
    const delivery = createClientDelivery(navigate, () => null, { answer });
    await delivery.deliver(actionable, true, "Tick");
    await vi.waitFor(() => expect(answer).toHaveBeenCalledOnce());
    expect(desktop.showActionableNotification).toHaveBeenCalledWith({
      tag: "pult-thread-1",
      title: "Finished",
      body: "Ready",
      sound: "Tick",
      actions: ["Allow once", "Deny"],
      reply: null,
    });
    expect(answer).toHaveBeenCalledWith("thread-1", "interaction-1", {
      kind: "decision",
      decision: "deny",
    });
    expect(navigate).not.toHaveBeenCalled();
    delivery.dispose();
  });

  it.each([
    { response: { kind: "reply", text: "  Use staging  " }, answered: { kind: "reply", text: "Use staging" }, opened: false },
    { response: { kind: "reply", text: "   " }, answered: null, opened: true },
    { response: { kind: "click" }, answered: null, opened: true },
    { response: { kind: "closed" }, answered: null, opened: false },
    { response: { kind: "action", index: 3 }, answered: null, opened: true },
    { response: "garbage", answered: null, opened: false },
  ])("обрабатывает ответ $response", async ({ response, answered, opened }) => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    actionableDesktop(response);
    const answer = vi.fn(async () => undefined);
    const navigate = vi.fn();
    const delivery = createClientDelivery(navigate, () => null, { answer });
    await delivery.deliver(
      { ...actionable, actions: { ...actionable.actions, reply: { placeholder: "Reply" } } },
      true,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (answered === null) expect(answer).not.toHaveBeenCalled();
    else expect(answer).toHaveBeenCalledWith("thread-1", "interaction-1", answered);
    expect(navigate).toHaveBeenCalledTimes(opened ? 1 : 0);
    delivery.dispose();
  });

  it("открывает тред, если ответ из уведомления не прошёл", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const desktop = actionableDesktop({ kind: "action", index: 0 });
    const answer = vi.fn(async () => {
      throw new Error("Interaction is already resolved");
    });
    const navigate = vi.fn();
    const delivery = createClientDelivery(navigate, () => null, { answer });
    await delivery.deliver(actionable, true);
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("thread-1"));
    expect(desktop.focusWindow).toHaveBeenCalled();
    delivery.dispose();
  });

  it("показывает обычное уведомление в старом приложении и без обработчика ответа", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const showNotification = vi.fn(async () => false);
    vi.stubGlobal("pultDesktop", { platform: "macos", showNotification });
    const answer = vi.fn(async () => undefined);
    const older = createClientDelivery(vi.fn(), () => null, { answer });
    await older.deliver(actionable, true);
    expect(showNotification).toHaveBeenCalledOnce();
    older.dispose();
    localStorage.clear();
    const desktop = actionableDesktop({ kind: "click" });
    const withoutAnswer = createClientDelivery(vi.fn(), () => null);
    await withoutAnswer.deliver({ ...actionable, id: "event-2" }, true);
    expect(desktop.showActionableNotification).not.toHaveBeenCalled();
    expect(desktop.showNotification).toHaveBeenCalledOnce();
    withoutAnswer.dispose();
  });
});
