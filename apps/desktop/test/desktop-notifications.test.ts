import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerDesktopNotificationIpc } from "../src/desktop-notifications.js";
import {
  PULT_DESKTOP_SHOW_ACTIONABLE_NOTIFICATION_CHANNEL,
  PULT_DESKTOP_SHOW_NOTIFICATION_CHANNEL,
} from "../src/desktop-window-command-ipc.js";

const mock = vi.hoisted(() => {
  type Handler = (event: unknown, payload: unknown) => Promise<unknown>;
  const handlers = new Map<string, Handler>();
  const created: {
    options: Record<string, unknown>;
    emitter: import("node:events").EventEmitter;
    close: ReturnType<typeof vi.fn>;
  }[] = [];
  return { handlers, created };
});

vi.mock("electron", async () => {
  const { EventEmitter: Emitter } = await import("node:events");
  class FakeNotification extends Emitter {
    static isSupported() {
      return true;
    }
    close = vi.fn();
    constructor(options: Record<string, unknown>) {
      super();
      mock.created.push({ options, emitter: this, close: this.close });
    }
    show() {}
  }
  return {
    Notification: FakeNotification,
    ipcMain: {
      handle: (channel: string, handler: never) =>
        mock.handlers.set(channel, handler),
      on: () => undefined,
    },
  };
});

function sender() {
  const contents = new EventEmitter() as EventEmitter & {
    id: number;
    mainFrame: object;
  };
  contents.id = 7;
  contents.mainFrame = {};
  return contents;
}

const base = { tag: "pult-thread", title: "Fix tests", body: "Run it?", sound: "Silent" };

function invoke(channel: string, payload: unknown) {
  const handler = mock.handlers.get(channel);
  if (handler === undefined) throw new Error(`missing ${channel}`);
  const contents = sender();
  return handler(
    { sender: contents, senderFrame: contents.mainFrame },
    payload,
  );
}

beforeEach(() => {
  mock.handlers.clear();
  mock.created.length = 0;
  registerDesktopNotificationIpc(new Set([7]), {
    platform: "linux",
    library: "/nowhere",
    bundled: "/nowhere",
    warn: () => undefined,
  });
});

describe("уведомления рабочего стола с действиями", () => {
  it("передаёт кнопки и поле ответа и возвращает выбранную кнопку", async () => {
    const response = invoke(PULT_DESKTOP_SHOW_ACTIONABLE_NOTIFICATION_CHANNEL, {
      ...base,
      actions: ["Allow once", "Deny"],
      reply: { placeholder: "Reply" },
    });
    const shown = mock.created[0];
    expect(shown?.options).toMatchObject({
      actions: [
        { type: "button", text: "Allow once" },
        { type: "button", text: "Deny" },
      ],
      hasReply: true,
      replyPlaceholder: "Reply",
    });
    shown?.emitter.emit("action", { actionIndex: 1 });
    await expect(response).resolves.toEqual({ kind: "action", index: 1 });
  });

  it("возвращает текст ответа", async () => {
    const response = invoke(PULT_DESKTOP_SHOW_ACTIONABLE_NOTIFICATION_CHANNEL, {
      ...base,
      actions: [],
      reply: { placeholder: "Reply" },
    });
    mock.created[0]?.emitter.emit("reply", { reply: "Use the staging copy" });
    await expect(response).resolves.toEqual({
      kind: "reply",
      text: "Use the staging copy",
    });
  });

  it("считает неизвестный номер кнопки обычным кликом", async () => {
    const response = invoke(PULT_DESKTOP_SHOW_ACTIONABLE_NOTIFICATION_CHANNEL, {
      ...base,
      actions: ["Approve"],
      reply: null,
    });
    expect(mock.created[0]?.options).not.toHaveProperty("hasReply");
    mock.created[0]?.emitter.emit("action", { actionIndex: 5 });
    await expect(response).resolves.toEqual({ kind: "click" });
  });

  it("отклоняет лишние кнопки без показа уведомления", async () => {
    await expect(
      invoke(PULT_DESKTOP_SHOW_ACTIONABLE_NOTIFICATION_CHANNEL, {
        ...base,
        actions: ["1", "2", "3", "4", "5"],
        reply: null,
      }),
    ).resolves.toEqual({ kind: "closed" });
    expect(mock.created).toHaveLength(0);
  });

  it("сохраняет булев ответ старого канала", async () => {
    const response = invoke(PULT_DESKTOP_SHOW_NOTIFICATION_CHANNEL, base);
    expect(mock.created[0]?.options).toMatchObject({ actions: [] });
    mock.created[0]?.emitter.emit("click");
    await expect(response).resolves.toBe(true);
    const closed = invoke(PULT_DESKTOP_SHOW_NOTIFICATION_CHANNEL, {
      ...base,
      tag: "other",
    });
    mock.created[1]?.emitter.emit("close");
    await expect(closed).resolves.toBe(false);
  });
});
