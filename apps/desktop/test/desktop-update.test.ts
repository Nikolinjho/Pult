import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  PULT_DESKTOP_GET_UPDATE_PROGRESS_CHANNEL,
  PULT_DESKTOP_INSTALL_UPDATE_CHANNEL,
} from "../src/desktop-update-ipc.js";
import { registerDesktopUpdateIpc } from "../src/desktop-update.js";

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
  confirm: vi.fn(),
  spawn: vi.fn(),
  progress: vi.fn(),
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
    mocks.progress,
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

function installer() {
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  mocks.confirm.mockResolvedValueOnce({ response: 0 });
  mocks.spawn.mockReturnValueOnce(child);
  return child;
}
const currentProgress = () =>
  Promise.resolve(
    mocks.handlers.get(PULT_DESKTOP_GET_UPDATE_PROGRESS_CHANNEL)!(event),
  );

it("после подтверждения передаёт установщику только номер релиза и рассылает ход обновления", async () => {
  const child = installer();
  await expect(install(event, "1.1.0", "en")).resolves.toBe("started");
  expect(mocks.confirm.mock.calls[0]?.[1].message).toContain("Update Pult");
  expect(mocks.spawn.mock.calls[0]?.[1]).toEqual([
    "/example/Resources/updater/update-pult.mjs",
    "1.1.0",
  ]);
  const downloading = {
    phase: "downloading",
    version: "1.1.0",
    receivedBytes: 5,
    totalBytes: 10,
  };
  child.emit("message", downloading);
  child.emit("message", { phase: "unknown" });
  await expect(currentProgress()).resolves.toEqual(downloading);
  const waiting = {
    phase: "waiting",
    version: "1.1.0",
    threads: [{ id: "thr_alpha", title: "Alpha" }],
  };
  child.emit("message", waiting);
  expect(mocks.progress.mock.calls.map(([progress]) => progress)).toEqual([
    { phase: "preparing", version: "1.1.0" },
    downloading,
    waiting,
  ]);
  await expect(install()).rejects.toThrow();
  expect(mocks.spawn).toHaveBeenCalledTimes(1);
});

it("сообщает, на каком шаге остановился установщик, и позволяет начать заново", async () => {
  const child = installer();
  await install();
  child.emit("message", { phase: "waiting", version: "1.1.0", threads: [] });
  child.emit("error", new Error("spawn"));
  child.emit("exit", 1);
  const failed = { phase: "failed", version: "1.1.0", step: "waiting" };
  expect(
    mocks.progress.mock.calls.filter(([next]) => next.phase === "failed"),
  ).toEqual([[failed]]);
  await expect(currentProgress()).resolves.toEqual(failed);
  installer();
  await expect(install()).resolves.toBe("started");
  await expect(currentProgress()).resolves.toEqual({
    phase: "preparing",
    version: "1.1.0",
  });
});

it("предупреждает о копии базы перед установкой RC и не принимает другие предварительные версии", async () => {
  const offer = (latestVersion: string) =>
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        currentCommit: null,
        currentVersion: "1.0.0",
        latestVersion,
        updateAvailable: true,
        releaseUrl: null,
        source: "github",
        upgradeCommand: "",
        installKind: "desktop",
        isDevelopment: false,
      }),
    );
  await expect(install(event, "1.1.0-beta.1")).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  installer();
  offer("1.1.0-rc.1");
  await expect(install(event, "1.1.0-rc.1")).resolves.toBe("started");
  expect(mocks.confirm.mock.calls[0]?.[1].detail).toContain("копию базы");
  expect(mocks.spawn.mock.calls[0]?.[1]).toContain("1.1.0-rc.1");
});
