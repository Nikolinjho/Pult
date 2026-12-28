import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  BrowserWindow: class {},
  WebContentsView: class {},
  session: { fromPartition: () => ({}) },
  nativeImage: { createFromBuffer: () => ({}) },
}));

import {
  createDesktopBrowserBroker,
  type DesktopBrowserLogins,
} from "../src/desktop-browser-broker.js";
import type { DesktopBrowserViewManager } from "../src/desktop-browser-view.js";
import type { BrowserLogin } from "../src/browser-logins/login-store.js";

const manager = {
  listTabs: () => [],
  subscribeAutomationTabs: () => () => undefined,
} as Pick<
  DesktopBrowserViewManager,
  "listTabs" | "subscribeAutomationTabs"
> as DesktopBrowserViewManager;

const saved: BrowserLogin = {
  id: "login-1",
  origin: "https://ci.example.test",
  loginUrl: "https://ci.example.test/login",
  allowHttp: false,
  enabled: false,
  status: { state: "needs-user", at: 1, reason: "rejected" },
};

function setup(wired = true) {
  const logins = {
    store: {
      list: vi.fn(() => [saved]),
      findByOrigin: vi.fn((origin: string) =>
        origin === saved.origin ? saved : null,
      ),
      setEnabled: vi.fn(async () => undefined),
      remove: vi.fn(async () => undefined),
      persistSessions: vi.fn(() => false),
    },
    service: { signIn: vi.fn(async () => "needs-user" as const) },
    showWindow: vi.fn(),
  } satisfies DesktopBrowserLogins;
  const window = {
    webContents: { id: 7, isDestroyed: () => false, send: vi.fn() },
    isDestroyed: () => false,
  };
  const broker = createDesktopBrowserBroker({
    manager,
    product: "Chrome/1",
    ...(wired ? { browserLogins: () => logins } : {}),
  });
  broker.registerWindow(window as never);
  const [{ instanceId, generation }] = broker.listInstances();
  return {
    broker,
    logins,
    window,
    target: { instanceId, generation },
  };
}

describe("команды автовхода в broker", () => {
  it("отдаёт только origin, включение и состояние", async () => {
    const { broker, target } = setup();
    await expect(
      broker.execute({ type: "desktop.browser.list_logins", ...target }),
    ).resolves.toStrictEqual({
      persistSessions: false,
      logins: [
        {
          origin: saved.origin,
          enabled: false,
          status: saved.status,
        },
      ],
    });
    broker.dispose();
  });

  it("передаёт вход сервису и не меняет запись", async () => {
    const { broker, target, logins } = setup();
    await expect(
      broker.execute({
        type: "desktop.browser.sign_in",
        ...target,
        origin: saved.origin,
      }),
    ).resolves.toEqual({ result: "needs-user" });
    expect(logins.service.signIn).toHaveBeenCalledWith(saved.origin);
    expect(logins.store.setEnabled).not.toHaveBeenCalled();
    expect(logins.store.remove).not.toHaveBeenCalled();
    broker.dispose();
  });

  it("меняет запись по origin", async () => {
    const { broker, target, logins } = setup();
    const update = (action: "enable" | "disable" | "remove", origin: string) =>
      broker.execute({
        type: "desktop.browser.update_login",
        ...target,
        origin,
        action,
      });
    await expect(update("enable", saved.origin)).resolves.toEqual({
      updated: true,
    });
    await expect(update("disable", saved.origin)).resolves.toEqual({
      updated: true,
    });
    await expect(update("remove", saved.origin)).resolves.toEqual({
      updated: true,
    });
    expect(logins.store.setEnabled.mock.calls).toEqual([
      [saved.id, true],
      [saved.id, false],
    ]);
    expect(logins.store.remove).toHaveBeenCalledWith(saved.id);
    await expect(
      update("remove", "https://unknown.example.test"),
    ).resolves.toEqual({ updated: false });
    expect(logins.store.remove).toHaveBeenCalledTimes(1);
    broker.dispose();
  });

  it("показывает окно и открывает в нём форму", async () => {
    const { broker, target, logins, window } = setup();
    await expect(
      broker.execute({
        type: "desktop.browser.open_login_form",
        ...target,
        loginUrl: saved.loginUrl,
      }),
    ).resolves.toEqual({ ok: true });
    expect(logins.showWindow).toHaveBeenCalledWith(7);
    expect(window.webContents.send).toHaveBeenCalledWith(
      "pult-desktop:browser:open-login-form",
      { loginUrl: saved.loginUrl },
    );
    expect(logins.service.signIn).not.toHaveBeenCalled();
    broker.dispose();
  });

  it("отвечает ошибкой без сервиса и при устаревшем окне", async () => {
    const unwired = setup(false);
    await expect(
      unwired.broker.execute({
        type: "desktop.browser.list_logins",
        ...unwired.target,
      }),
    ).rejects.toThrow("Automatic sign-in is unavailable on this machine");
    unwired.broker.dispose();
    const wired = setup();
    await expect(
      wired.broker.execute({
        type: "desktop.browser.sign_in",
        instanceId: wired.target.instanceId,
        generation: "stale",
        origin: saved.origin,
      }),
    ).rejects.toThrow(/unavailable or has reconnected/);
    expect(wired.logins.service.signIn).not.toHaveBeenCalled();
    wired.broker.dispose();
  });
});
