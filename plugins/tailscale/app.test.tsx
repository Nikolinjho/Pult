// @vitest-environment jsdom
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import type { TailscaleStatus } from "@/src/types";

const app = await loadPluginApp(() => import("./app"));

afterEach(() => {
  cleanup();
});

function status(overrides: Partial<TailscaleStatus> = {}): TailscaleStatus {
  return {
    state: "not-served",
    message:
      "Set up Tailscale Serve for Pult in Settings → Tailscale, or run pult tailscale setup",
    adminUrl: null,
    cliPath: "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
    canConnect: false,
    managed: false,
    version: "1.104.7",
    tailnet: "tail1234.ts.net",
    dnsName: "mini.tail1234.ts.net",
    target: "http://127.0.0.1:38986",
    serve: null,
    https: null,
    funnel: {
      state: "off",
      url: null,
      port: null,
      message: null,
      checkedAt: null,
    },
    checkedAt: 1_700_000_000_000,
    ...overrides,
  };
}

const served = (owner: "pult" | "adopted") =>
  status({
    state: "served",
    message: null,
    serve: {
      port: 443,
      url: "https://mini.tail1234.ts.net",
      owner,
      funnel: false,
    },
    https: { result: "ok", error: null, checkedAt: 1_700_000_000_000 },
  });

describe("tailscale settings section", () => {
  it("показывает QR на экране телефона после проверки частного адреса", async () => {
    let current = status();
    const slot = renderSlot(
      app.settingsSections.find(
        (section) => section.experimental_page === "mobile",
      )!,
      {},
      { openUrl: () => true, rpc: { status: () => current } },
    );
    await slot.findByText("Not set up");
    expect(slot.queryByRole("img", { name: /QR code/ })).toBeNull();
    current = served("adopted");
    fireEvent.click(slot.getByRole("button", { name: "Check again" }));
    expect(await slot.findByRole("img", { name: /QR code/ })).toBeTruthy();
    expect(
      slot.getByRole("link", { name: current.serve!.url }).getAttribute("href"),
    ).toBe(current.serve!.url);
    current = { ...current, serve: { ...current.serve!, funnel: true } };
    fireEvent.click(slot.getByRole("button", { name: "Check again" }));
    await slot.findByText(/Public on the internet/);
    expect(slot.queryByRole("link", { name: current.serve!.url })).toBeNull();
    expect(slot.queryByRole("img", { name: /QR code/ })).toBeNull();
  });

  it("запускает подключение и показывает ссылку для входа без ручных команд", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        openUrl: () => true,
        rpc: {
          status: () => status({ state: "not-running", canConnect: true }),
          connect: () =>
            status({
              state: "logged-out",
              managed: true,
              canConnect: true,
              adminUrl: "https://login.tailscale.com/a/example",
            }),
        },
      },
    );
    fireEvent.click(await slot.findByRole("button", { name: "Connect" }));
    const link = await slot.findByRole("link", { name: "Sign in" });
    expect(link.getAttribute("href")).toBe(
      "https://login.tailscale.com/a/example",
    );
    expect(slot.rpcCalls.map((call) => call.method)).toContain("connect");
    expect(slot.getByText(/reconnects by itself after Pult restarts/u)).toBeTruthy();
  });

  it("включает публичный доступ и подключает телефон по одноразовому QR-коду", async () => {
    const funnelOn: TailscaleStatus = {
      ...served("pult"),
      funnel: {
        state: "on",
        url: "https://mini.tail1234.ts.net",
        port: 443,
        message: null,
        checkedAt: 1_700_000_000_000,
      },
    };
    let current: TailscaleStatus = served("pult");
    let codes = 0;
    const slot = renderSlot(
      app.settingsSections.find(
        (section) => section.experimental_page === "mobile",
      )!,
      {},
      {
        openUrl: () => true,
        rpc: {
          status: () => current,
          qr: () => {
            codes += 1;
            return {
              url: `https://mini.tail1234.ts.net/remote-auth/sign-in#link=${codes}`,
              svg: "<svg xmlns='http://www.w3.org/2000/svg'/>",
              kind: "public",
              linkId: `link-${codes}`,
              expiresAt: 1_700_000_120_000,
            };
          },
          qrState: (input: unknown) =>
            JSON.stringify(input).includes("link-1")
              ? { status: "expired", deviceLabel: null }
              : { status: "used", deviceLabel: "iPhone (Safari)" },
          funnelOn: () => {
            current = funnelOn;
            return funnelOn;
          },
        },
      },
    );
    await slot.findByText(/Public access \(Funnel\) · Off/u);
    fireEvent.click(slot.getByRole("button", { name: "Turn on" }));
    await slot.findByText(/Public, sign-in required/u);
    expect(slot.rpcCalls.map((call) => call.method)).toContain("funnelOn");
    expect(slot.queryByRole("img", { name: /QR code/u })).toBeNull();
    expect(slot.rpcCalls.map((call) => call.method)).not.toContain("qr");
    fireEvent.click(slot.getByRole("button", { name: "Connect phone" }));
    expect(await slot.findByRole("img", { name: /signs in/u })).toBeTruthy();
    expect(
      await slot.findByText(/iPhone \(Safari\)/u, {}, { timeout: 8_000 }),
    ).toBeTruthy();
    expect(codes).toBe(2);
    expect(slot.queryByRole("img", { name: /signs in/u })).toBeNull();
    expect(slot.getByRole("button", { name: "Turn off" })).toBeTruthy();
  });

  it("показывает ошибку создания кода по-русски и даёт повторить", async () => {
    const slot = renderSlot(
      app.settingsSections.find(
        (section) => section.experimental_page === "mobile",
      )!,
      {},
      {
        openUrl: () => true,
        uiPreferences: { "appearance.language": "ru" },
        rpc: {
          status: () => ({
            ...served("pult"),
            funnel: {
              state: "on",
              url: "https://mini.tail1234.ts.net",
              port: 443,
              message: null,
              checkedAt: 1_700_000_000_000,
            },
          }),
          qr: () => {
            throw new Error("Turn on remote access first");
          },
        },
      },
    );
    fireEvent.click(
      await slot.findByRole("button", { name: "Подключить телефон" }),
    );
    expect((await slot.findByRole("alert")).textContent).toContain(
      "Не удалось создать код",
    );
    expect(slot.getByRole("button", { name: "Повторить" })).toBeTruthy();
  });

  it("не даёт включить Funnel, пока Tailscale не готов", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        openUrl: () => true,
        rpc: {
          status: () => status({ state: "logged-out" }),
        },
      },
    );
    const button = await slot.findByRole("button", { name: "Turn on" });
    expect(button.hasAttribute("disabled")).toBe(true);
  });

  it("блокирует повторное подключение до завершения запроса", async () => {
    let finish: (value: TailscaleStatus) => void = () => undefined;
    const result = new Promise<TailscaleStatus>((resolve) => {
      finish = resolve;
    });
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        openUrl: () => true,
        rpc: {
          status: () => status({ state: "not-running", canConnect: true }),
          connect: () => result,
        },
      },
    );
    const button = await slot.findByRole("button", { name: "Connect" });
    fireEvent.click(button);
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    expect(
      slot.rpcCalls.filter((call) => call.method === "connect"),
    ).toHaveLength(1);
    finish(served("pult"));
    await slot.findByText("Reachable on your tailnet");
  });

  it("показывает ошибку запуска и позволяет повторить подключение", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        openUrl: () => true,
        rpc: {
          status: () => status({ state: "not-running", canConnect: true }),
          connect: () => {
            throw new Error("Tailscale service did not become ready");
          },
        },
      },
    );
    fireEvent.click(await slot.findByRole("button", { name: "Connect" }));
    expect((await slot.findByRole("alert")).textContent).toContain(
      "did not become ready",
    );
    expect(
      (await slot.findByRole("button", { name: "Connect" })).hasAttribute(
        "disabled",
      ),
    ).toBe(false);
  });

  it("sets up Serve and then offers to remove pult's own mapping", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        openUrl: () => true,
        rpc: { status: () => status(), setup: () => served("pult") },
      },
    );
    fireEvent.click(await slot.findByRole("button", { name: "Set up" }));
    await slot.findByText("Reachable on your tailnet");
    expect(
      slot.getByRole("link", { name: "https://mini.tail1234.ts.net" }),
    ).toBeTruthy();
    expect(slot.rpcCalls.map((call) => call.method)).toContain("setup");
    expect(slot.getByRole("button", { name: "Remove" })).toBeTruthy();
    expect(slot.queryByRole("button", { name: "Set up" })).toBeNull();
  });

  it("says the address isn't answering instead of reachable when the HTTPS check fails", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        openUrl: () => true,
        rpc: {
          status: () => ({
            ...served("pult"),
            https: {
              result: "no-answer",
              error:
                "https://mini.tail1234.ts.net/health didn't answer: fetch failed",
              checkedAt: 1_700_000_000_000,
            },
          }),
        },
      },
    );
    await slot.findByText("Set up, but not answering yet");
    expect(slot.queryByText("Reachable on your tailnet")).toBeNull();
    expect(slot.getByText(/didn't answer: fetch failed/u)).toBeTruthy();
    expect(slot.getByRole("button", { name: "Remove" })).toBeTruthy();
  });

  it("never offers to remove a mapping made outside Pult", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      { openUrl: () => true, rpc: { status: () => served("adopted") } },
    );
    await slot.findByText(/Set up outside Pult/u);
    expect(slot.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(slot.queryByRole("button", { name: "Set up" })).toBeNull();
  });

  it("links to the tailnet DNS settings when HTTPS certificates are off", async () => {
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        openUrl: () => true,
        rpc: {
          status: () =>
            status({
              state: "needs-https",
              message:
                "Turn on HTTPS certificates in your tailnet's DNS settings",
              adminUrl: "https://login.tailscale.com/admin/dns",
            }),
        },
      },
    );
    await slot.findByText("Turn on HTTPS certificates");
    expect(
      slot
        .getByRole("link", { name: "Open DNS settings" })
        .getAttribute("href"),
    ).toBe("https://login.tailscale.com/admin/dns");
    expect(slot.queryByRole("button", { name: "Set up" })).toBeNull();
  });

  it("re-reads Tailscale when the window regains focus", async () => {
    let current = status({
      state: "needs-magicdns",
      message: "Turn on MagicDNS in your tailnet's DNS settings",
      adminUrl: "https://login.tailscale.com/admin/dns",
    });
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      { openUrl: () => true, rpc: { status: () => current } },
    );
    await slot.findByText("Turn on MagicDNS");
    current = status();
    fireEvent.focus(window);
    await slot.findByText("Not set up");
    expect(slot.getByRole("button", { name: "Set up" })).toBeTruthy();
  });

  it("checks again on request and shows the new state", async () => {
    let current = status({ state: "logged-out", message: "Sign in" });
    const slot = renderSlot(
      app.settingsSections[0]!,
      {},
      { openUrl: () => true, rpc: { status: () => current } },
    );
    await slot.findByText("Sign in to Tailscale");
    current = status();
    fireEvent.click(slot.getByRole("button", { name: "Check again" }));
    await slot.findByText("Not set up");
  });

  it("warns instead of showing reachable when the address is public or reaches another Pult", async () => {
    const funnel = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        openUrl: () => true,
        rpc: {
          status: () => {
            const value = served("adopted");
            return {
              ...value,
              message: "Tailscale Funnel is on for this address",
              serve: value.serve && { ...value.serve, funnel: true },
            };
          },
        },
      },
    );
    await funnel.findByText("Public on the internet (Funnel is on)");
    expect(funnel.queryByText("Reachable on your tailnet")).toBeNull();
    cleanup();

    const other = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        openUrl: () => true,
        rpc: {
          status: () => ({
            ...served("pult"),
            https: {
              result: "other-server",
              error:
                "https://mini.tail1234.ts.net answers, but it is a different Pult server",
              checkedAt: 1_700_000_000_000,
            },
          }),
        },
      },
    );
    await other.findByText("Reaches a different Pult server");
    expect(other.queryByText("Reachable on your tailnet")).toBeNull();
  });
});
