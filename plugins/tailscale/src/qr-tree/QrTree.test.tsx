// @vitest-environment jsdom
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import type { QrTree, QrTreeOptions } from "./renderer.js";

const scene = {
  setMatrix: vi.fn<QrTree["setMatrix"]>(),
  setSeason: vi.fn<QrTree["setSeason"]>(),
  setFlat: vi.fn<QrTree["setFlat"]>(),
  setStill: vi.fn<QrTree["setStill"]>(),
  turn: vi.fn<QrTree["turn"]>(),
  destroy: vi.fn<QrTree["destroy"]>(),
} satisfies QrTree;
const createQrTree = vi.fn(
  (_canvas: HTMLCanvasElement, _options: QrTreeOptions): QrTree | null => scene,
);
vi.mock("./renderer.js", () => ({ createQrTree }));

const app = await loadPluginApp(() => import("../../app"));

const served = {
  state: "served",
  message: null,
  adminUrl: null,
  cliPath: "/usr/local/bin/tailscale",
  canConnect: false,
  managed: false,
  version: "1.104.7",
  tailnet: "tail1234.ts.net",
  dnsName: "mini.tail1234.ts.net",
  target: "http://127.0.0.1:38986",
  serve: {
    port: 443,
    url: "https://mini.tail1234.ts.net",
    owner: "pult",
    funnel: false,
  },
  https: { result: "ok", error: null, checkedAt: 1_700_000_000_000 },
  funnel: {
    state: "off",
    url: null,
    port: null,
    message: null,
    checkedAt: null,
  },
  checkedAt: 1_700_000_000_000,
};

function openPhoneScreen(language: "en" | "ru" = "en") {
  const section = app.settingsSections.find(
    (entry) => entry.experimental_page === "mobile",
  );
  if (!section) throw new Error("The phone screen is not registered");
  return renderSlot(
    section,
    {},
    {
      openUrl: () => true,
      uiPreferences: { "appearance.language": language },
      rpc: { status: () => served },
    },
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2030, 6, 10) });
  localStorage.clear();
  HTMLElement.prototype.setPointerCapture = () => undefined;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  createQrTree.mockImplementation(() => scene);
  Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
});

describe("дерево на экране телефона", () => {
  it("сначала показывает дерево, а код открывает и прячет по нажатию", async () => {
    const slot = openPhoneScreen();
    fireEvent.click(
      await slot.findByRole("button", { name: "Show the QR code" }),
    );
    expect(scene.setFlat).toHaveBeenLastCalledWith(true);
    fireEvent.click(slot.getByRole("button", { name: /Show the tree/u }));
    expect(scene.setFlat).toHaveBeenLastCalledWith(false);
  });

  it("поворачивает дерево перетаскиванием и не открывает код", async () => {
    const slot = openPhoneScreen();
    const stage = await slot.findByRole("button", { name: "Show the QR code" });
    fireEvent.pointerDown(stage, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(stage, { clientX: 140, pointerId: 1 });
    fireEvent.pointerUp(stage, { clientX: 140, pointerId: 1 });
    fireEvent.click(stage, { detail: 1 });
    expect(scene.turn).toHaveBeenCalled();
    expect(slot.getByRole("button", { name: "Show the QR code" })).toBe(stage);
    fireEvent.click(stage, { detail: 0 });
    expect(slot.getByRole("button", { name: /Show the tree/u })).toBe(stage);
  });

  it("берёт сезон по дате и запоминает выбранный вручную", async () => {
    const first = openPhoneScreen("ru");
    await first.findByRole("radio", { name: "Лето", checked: true });
    expect(createQrTree.mock.calls[0]?.[1].season).toBe("summer");
    fireEvent.click(first.getByRole("radio", { name: "Зима" }));
    expect(scene.setSeason).toHaveBeenLastCalledWith("winter");
    cleanup();

    const second = openPhoneScreen("ru");
    await second.findByRole("radio", { name: "Зима", checked: true });
    fireEvent.click(second.getByRole("radio", { name: "Лето" }));
    cleanup();

    vi.setSystemTime(new Date(2030, 9, 10));
    const third = openPhoneScreen("ru");
    await third.findByRole("radio", { name: "Осень", checked: true });
  });

  it("возвращает обычный QR-код, когда видеокарта сбросила сцену", async () => {
    const slot = openPhoneScreen();
    await slot.findByRole("button", { name: "Show the QR code" });
    expect(slot.queryByRole("img", { name: /QR code/u })).toBeNull();
    createQrTree.mock.calls[0]?.[1].onUnavailable();
    expect(await slot.findByRole("img", { name: /QR code/u })).toBeTruthy();
    expect(slot.queryByRole("button", { name: "Show the QR code" })).toBeNull();
  });
});
