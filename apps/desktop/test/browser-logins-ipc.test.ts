import { beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (event: unknown, payload?: unknown) => Promise<unknown>;

const electron = vi.hoisted(() => {
  const handlers = new Map<string, unknown>();
  const shown: Array<{
    options: { title: string; body: string };
    close: ReturnType<typeof vi.fn>;
    click: () => void;
  }> = [];
  return { handlers, shown };
});

vi.mock("electron", () => ({
  app: { getLocale: () => "en-US" },
  ipcMain: {
    handle: (channel: string, handler: unknown) =>
      electron.handlers.set(channel, handler),
  },
  Notification: class {
    static isSupported = () => true;
    private readonly listeners = new Map<string, () => void>();
    readonly close = vi.fn(() => this.listeners.get("close")?.());
    constructor(readonly options: { title: string; body: string }) {}
    once(event: string, listener: () => void) {
      this.listeners.set(event, listener);
      return this;
    }
    show() {
      electron.shown.push({
        options: this.options,
        close: this.close,
        click: () => this.listeners.get("click")?.(),
      });
    }
  },
}));

import { registerBrowserLoginsIpc } from "../src/browser-logins/login-ipc.js";
import { createLoginNotifications } from "../src/browser-logins/login-notifications.js";
import type { LoginSettings } from "../src/browser-logins/login-settings.js";
import {
  PULT_DESKTOP_BROWSER_LOGINS_CANCEL_CODE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_ENTER_CODE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_FIND_IN_KEYCHAIN_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_REMOVE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_RETRY_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SET_ENABLED_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SET_PERSIST_SESSIONS_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_MANUALLY_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_ONCE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_STOP_OFFERING_CHANNEL,
} from "../src/desktop-browser-ipc.js";

const input = {
  loginUrl: "https://ci.example.test/login",
  allowHttp: false,
  username: "robin",
  password: "s3cret",
};

describe("IPC автовхода", () => {
  const state = { persistSessions: true, logins: [] };
  const settings = {
    get: vi.fn(() => state),
    findInKeychain: vi.fn(async () => null),
    save: vi.fn(async () => ({ ok: true as const })),
    signInOnce: vi.fn(async () => ({ ok: true as const })),
    stopOffering: vi.fn(async () => undefined),
    setEnabled: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    retry: vi.fn(async () => "signed-in" as const),
    signInManually: vi.fn(),
    enterCode: vi.fn(),
    cancelCode: vi.fn(async () => undefined),
    setPersistSessions: vi.fn(async () => undefined),
    dispose: vi.fn(),
  } satisfies LoginSettings;
  let available = true;

  const calls = [
    [PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL, undefined, settings.get],
    [
      PULT_DESKTOP_BROWSER_LOGINS_FIND_IN_KEYCHAIN_CHANNEL,
      { loginUrl: input.loginUrl },
      settings.findInKeychain,
    ],
    [PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL, input, settings.save],
    [
      PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_ONCE_CHANNEL,
      input,
      settings.signInOnce,
    ],
    [
      PULT_DESKTOP_BROWSER_LOGINS_STOP_OFFERING_CHANNEL,
      { loginUrl: input.loginUrl },
      settings.stopOffering,
    ],
    [
      PULT_DESKTOP_BROWSER_LOGINS_SET_ENABLED_CHANNEL,
      { id: "a", enabled: true },
      settings.setEnabled,
    ],
    [PULT_DESKTOP_BROWSER_LOGINS_REMOVE_CHANNEL, { id: "a" }, settings.remove],
    [PULT_DESKTOP_BROWSER_LOGINS_RETRY_CHANNEL, { id: "a" }, settings.retry],
    [
      PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_MANUALLY_CHANNEL,
      { id: "a" },
      settings.signInManually,
    ],
    [
      PULT_DESKTOP_BROWSER_LOGINS_ENTER_CODE_CHANNEL,
      { requestId: "r", code: "123456" },
      settings.enterCode,
    ],
    [
      PULT_DESKTOP_BROWSER_LOGINS_CANCEL_CODE_CHANNEL,
      { requestId: "r" },
      settings.cancelCode,
    ],
    [
      PULT_DESKTOP_BROWSER_LOGINS_SET_PERSIST_SESSIONS_CHANNEL,
      { enabled: false },
      settings.setPersistSessions,
    ],
  ] as const;

  async function invoke(channel: string, event: unknown, payload?: unknown) {
    const handler = electron.handlers.get(channel) as Handler;
    return handler(event, payload);
  }

  function eventFrom(id: number, main = true) {
    const mainFrame = {};
    return { sender: { id, mainFrame }, senderFrame: main ? mainFrame : {} };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    available = true;
    electron.handlers.clear();
    registerBrowserLoginsIpc(new Set([7]), () => (available ? settings : null));
  });

  it.each(calls)(
    "%s работает только из главного фрейма окна Pult",
    async (channel, payload, method) => {
      await expect(invoke(channel, eventFrom(8), payload)).rejects.toThrow();
      await expect(
        invoke(channel, eventFrom(7, false), payload),
      ).rejects.toThrow();
      expect(method).not.toHaveBeenCalled();
      await invoke(channel, eventFrom(7), payload);
      expect(method).toHaveBeenCalledOnce();
    },
  );

  it("не повторяет пароль в ошибке о неверном запросе", async () => {
    const error = await invoke(
      PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL,
      eventFrom(7),
      { ...input, extra: 1 },
    ).catch((reason: unknown) => String(reason));
    expect(error).toContain("Error");
    expect(error).not.toContain(input.password);
    expect(settings.save).not.toHaveBeenCalled();
  });

  it("не повторяет код в ошибке о неверном запросе", async () => {
    const error = await invoke(
      PULT_DESKTOP_BROWSER_LOGINS_ENTER_CODE_CHANNEL,
      eventFrom(7),
      { requestId: "r", code: "246802".repeat(20) },
    ).catch((reason: unknown) => String(reason));
    expect(error).toContain("Error");
    expect(error).not.toContain("246802");
    expect(settings.enterCode).not.toHaveBeenCalled();
  });

  it("отклоняет вызов, когда список сайтов недоступен", async () => {
    available = false;
    await expect(
      invoke(PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL, eventFrom(7)),
    ).rejects.toThrow("unavailable");
  });
});

describe("уведомление об остановке автовхода", () => {
  const stop = {
    id: "a",
    origin: "https://wiki.example.test",
    reason: "rejected" as const,
  };

  beforeEach(() => {
    electron.shown.length = 0;
  });

  it("называет сайт и причину на языке интерфейса и открывает раздел", async () => {
    const openSection = vi.fn();
    const notifications = createLoginNotifications({
      language: async () => "ru",
      openSection,
      openWindow: () => undefined,
    });
    await notifications.show(stop);
    expect(electron.shown.map(({ options }) => options)).toEqual([
      {
        title: "wiki.example.test: нужен ты",
        body: "Пароль не подошёл. Автовход для сайта остановлен.",
      },
    ]);
    electron.shown[0].click();
    expect(openSection).toHaveBeenCalledOnce();
  });

  it("зовёт ввести код и по нажатию открывает окно Pult", async () => {
    const openSection = vi.fn();
    const openWindow = vi.fn();
    const notifications = createLoginNotifications({
      language: async () => "ru",
      openSection,
      openWindow,
    });
    await notifications.showCodeRequest({
      id: "request",
      loginUrl: "https://wiki.example.test/login",
    });
    expect(electron.shown.map(({ options }) => options)).toEqual([
      {
        title: "wiki.example.test: нужен код",
        body: "Введи код в окне Pult, и вход продолжится.",
      },
    ]);
    electron.shown[0].click();
    expect(openWindow).toHaveBeenCalledOnce();
    expect(openSection).not.toHaveBeenCalled();
  });

  it("берёт язык системы, если язык интерфейса неизвестен", async () => {
    const notifications = createLoginNotifications({
      language: async () => {
        throw new Error("offline");
      },
      openSection: () => undefined,
      openWindow: () => undefined,
    });
    await notifications.show(stop);
    expect(electron.shown[0].options.title).toBe("wiki.example.test needs you");
  });

  it("не показывает уведомление, если остановку сняли раньше", async () => {
    const notifications = createLoginNotifications({
      language: async () => "en",
      openSection: () => undefined,
      openWindow: () => undefined,
    });
    const pending = notifications.show(stop);
    notifications.close(stop.id);
    await pending;
    expect(electron.shown).toEqual([]);

    await notifications.show(stop);
    notifications.close(stop.id);
    expect(electron.shown[0].close).toHaveBeenCalledOnce();
  });
});
