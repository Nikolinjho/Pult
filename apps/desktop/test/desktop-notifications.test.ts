import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { macNotificationSoundSchema } from "@pult/desktop-contract";
import config from "../electron-builder.config.json";
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerDesktopNotificationIpc } from "../src/desktop-notifications.js";

const mock = vi.hoisted(() => ({
  handle: vi.fn(),
  on: vi.fn(),
  show: vi.fn(),
  close: vi.fn(),
}));
vi.mock("electron", () => ({
  ipcMain: { handle: mock.handle, on: mock.on },
  Notification: class extends EventEmitter {
    static isSupported() {
      return true;
    }
    constructor(readonly options: object) {
      super();
    }
    show() {
      mock.show(this);
    }
    close() {
      mock.close(this);
    }
  },
}));

let library: string;
function register(platform: NodeJS.Platform = "darwin") {
  registerDesktopNotificationIpc(new Set([1]), {
    platform,
    library,
    bundled: resolve("assets", "notification-sounds"),
    warn: vi.fn(),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  library = mkdtempSync(resolve(tmpdir(), "notification-sounds-"));
  register();
});
afterEach(() => rmSync(library, { recursive: true, force: true }));

it("показывает один баннер на тред, передаёт звук и возвращает клик в исходное окно", async () => {
  const sender = Object.assign(new EventEmitter(), { id: 1, mainFrame: {} });
  const event = { sender, senderFrame: sender.mainFrame };
  const display = mock.handle.mock.calls[0]![1];
  const request = {
    tag: "draft",
    title: "Finished",
    body: "",
    sound: "Ripple",
  };
  const first = display(event, request);
  const second = display(event, { ...request, sound: "Silent" });
  expect(mock.show.mock.calls[0]![0].options).toMatchObject({
    sound: expect.stringMatching(/^Pult-Ripple-[a-f0-9]{12}$/),
    silent: false,
  });
  expect(mock.show.mock.calls[1]![0].options).toEqual({
    title: "Finished",
    body: "",
    silent: true,
  });
  await expect(first).resolves.toBe(false);
  mock.show.mock.calls[1]![0].emit("click");
  await expect(second).resolves.toBe(true);
  const third = display(event, { ...request, sound: "System" });
  expect(mock.show.mock.calls[2]![0].options).toEqual({
    title: "Finished",
    body: "",
    silent: false,
  });
  sender.emit("did-start-navigation", {}, "", false, true);
  await expect(third).resolves.toBe(false);
  expect(mock.close).toHaveBeenCalledTimes(2);
});

it("копирует звук в библиотеку macOS под именем с хешем содержимого", async () => {
  const sender = Object.assign(new EventEmitter(), { id: 1, mainFrame: {} });
  const result = mock.handle.mock.calls[0]![1](
    { sender, senderFrame: sender.mainFrame },
    {
      tag: "message",
      title: "Ready",
      body: "",
      sound: "Tick",
    },
  );
  const notification = mock.show.mock.calls[0]![0];
  expect(notification.options).toMatchObject({
    sound: expect.stringMatching(/^Pult-Tick-[a-f0-9]{12}$/),
    silent: false,
  });
  expect(
    readFileSync(resolve(library, notification.options.sound + ".wav")),
  ).toEqual(
    readFileSync(resolve("assets", "notification-sounds", "Pult-Tick.wav")),
  );
  notification.emit("close");
  await expect(result).resolves.toBe(false);
});

it("повторно использует сигнал после перезапуска и сохраняет личные звуки", () => {
  const personal = resolve(library, "Pult-Tick.wav");
  writeFileSync(personal, "personal");
  const sender = Object.assign(new EventEmitter(), { id: 1, mainFrame: {} });
  const event = { sender, senderFrame: sender.mainFrame };
  const request = {
    tag: "message",
    title: "Ready",
    body: "",
    sound: "Tick",
  };
  mock.handle.mock.calls[0]![1](event, request);
  const first = mock.show.mock.calls[0]![0];
  first.emit("close");
  register();
  mock.handle.mock.calls[1]![1](event, request);
  const second = mock.show.mock.calls[1]![0];
  expect(first.options.sound).toMatch(/^Pult-Tick-/);
  expect(second.options.sound).toBe(first.options.sound);
  expect(readFileSync(personal, "utf8")).toBe("personal");
  second.emit("close");
});

it("сохраняет прежнюю доставку вне macOS без регистрации локальных звуков", () => {
  register("win32");
  const sender = Object.assign(new EventEmitter(), { id: 1, mainFrame: {} });
  mock.handle.mock.calls[1]![1](
    { sender, senderFrame: sender.mainFrame },
    {
      tag: "message",
      title: "Ready",
      body: "",
      sound: "Tick",
    },
  );
  const notification = mock.show.mock.calls[0]![0];
  expect(notification.options.sound).toBe("Pult-Tick.wav");
  expect(readdirSync(library)).toEqual([]);
  notification.emit("close");
});

it("отклоняет чужой фрейм и путь к файлу вместо имени звука", () => {
  const sender = { id: 1, mainFrame: {} };
  const display = mock.handle.mock.calls[0]![1];
  const request = { tag: "draft", title: "Finished", body: "", sound: "Glass" };
  expect(display({ sender, senderFrame: {} }, request)).toBe(false);
  expect(
    display(
      { sender, senderFrame: sender.mainFrame },
      { ...request, sound: "../tone" },
    ),
  ).toBe(false);
  expect(mock.show).not.toHaveBeenCalled();
});

it("поставляет аудиофайл для каждого пользовательского сигнала", () => {
  expect(config.mac.extraResources).toContainEqual({
    from: "assets/notification-sounds",
    to: ".",
    filter: ["*.wav"],
  });
  for (const sound of macNotificationSoundSchema.options) {
    if (sound === "System" || sound === "Silent") continue;
    const asset = resolve("assets", "notification-sounds", `Pult-${sound}.wav`);
    expect(existsSync(asset)).toBe(true);
  }
});
