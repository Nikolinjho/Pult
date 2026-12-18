import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PULT_DESKTOP_INSTALL_UPDATE_CHANNEL } from "../src/desktop-update-ipc.js";
import { registerDesktopUpdateIpc } from "../src/desktop-update.js";

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
  confirm: vi.fn(),
  spawn: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { isPackaged: true },
  BrowserWindow: { fromWebContents: () => ({}) },
  dialog: { showMessageBox: mocks.confirm },
  ipcMain: {
    handle: (
      channel: string,
      handler: (...args: unknown[]) => Promise<unknown>,
    ) => mocks.handlers.set(channel, handler),
  },
}));
vi.mock("@pult/process-utils", () => ({ spawnHostProcess: mocks.spawn }));

const server = "http://127.0.0.1:38986";
const senderFrame = { url: server + "/threads" };
const sender = { id: 1, mainFrame: senderFrame };
const event = { sender, senderFrame };
const install = (input: unknown = event, version = "1.1.0", language = "ru") =>
  mocks.handlers.get(PULT_DESKTOP_INSTALL_UPDATE_CHANNEL)!(
    input,
    version,
    language,
  );

beforeEach(() => {
  vi.stubGlobal("process", {
    ...process,
    platform: "darwin",
    arch: "arm64",
    resourcesPath: "/example/Resources",
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        currentCommit: null,
        currentVersion: "1.0.0",
        latestVersion: "1.1.0",
        updateAvailable: true,
        releaseUrl: null,
        source: "github",
        upgradeCommand: "",
        installKind: "desktop",
        isDevelopment: false,
      }),
    ),
  );
  registerDesktopUpdateIpc(
    new Set([1]),
    () => server,
    () => ({
      lastCheckedAt: null,
      latestVersion: null,
      pendingVersion: null,
      platform: "macos",
      updateAvailable: false,
      updateDownloaded: false,
      version: "1.0.0",
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  mocks.handlers.clear();
  vi.clearAllMocks();
});

it("не позволяет запускать установку из чужого окна или фрейма", async () => {
  for (const remote of [
    { ...event, sender: { ...sender, id: 2 } },
    { ...event, senderFrame: { url: server } },
  ]) {
    await expect(install(remote)).rejects.toThrow();
  }
  expect(fetch).not.toHaveBeenCalled();
  expect(mocks.spawn).not.toHaveBeenCalled();
});

it("проверяет доступную версию заново и учитывает отмену в системном диалоге", async () => {
  await expect(install(event, "1.0.1")).rejects.toThrow();
  expect(mocks.confirm).not.toHaveBeenCalled();
  mocks.confirm.mockResolvedValueOnce({ response: 1 });
  await expect(install()).resolves.toBe("cancelled");
  expect(mocks.confirm.mock.calls[0]?.[1].message).toContain(
    "Обновить Pult до 1.1.0",
  );
  expect(mocks.spawn).not.toHaveBeenCalled();
});

it("после подтверждения передаёт установщику только номер релиза и ждёт активные треды", async () => {
  mocks.confirm.mockResolvedValueOnce({ response: 0 });
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  mocks.spawn.mockReturnValueOnce(child);
  const started = install(event, "1.1.0", "en");
  await vi.waitFor(() => expect(mocks.spawn).toHaveBeenCalledTimes(1));
  expect(mocks.confirm.mock.calls[0]?.[1].message).toContain("Update Pult");
  expect(mocks.spawn.mock.calls[0]?.[1]).toEqual([
    "/example/Resources/updater/update-pult.mjs",
    "1.1.0",
  ]);
  await expect(install()).rejects.toThrow();
  child.emit("message", "waiting");
  await expect(started).resolves.toBe("waiting");
});
