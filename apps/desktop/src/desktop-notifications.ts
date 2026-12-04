import { createHash } from "node:crypto";
import { constants, copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  desktopActionableNotificationSchema,
  desktopNotificationSchema,
  type DesktopActionableNotificationRequest,
  type DesktopNotificationRequest,
  type DesktopNotificationResponse,
} from "@pult/desktop-contract";
import {
  ipcMain,
  Notification,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from "electron";
import {
  PULT_DESKTOP_CLOSE_NOTIFICATION_CHANNEL,
  PULT_DESKTOP_SHOW_ACTIONABLE_NOTIFICATION_CHANNEL,
  PULT_DESKTOP_SHOW_NOTIFICATION_CHANNEL,
} from "./desktop-window-command-ipc.js";

export function registerDesktopNotificationIpc(
  applicationWindows: ReadonlySet<number>,
  sounds: {
    platform: NodeJS.Platform;
    library: string;
    bundled: string;
    warn: (message: string) => void;
  },
): void {
  const active = new WeakMap<WebContents, Map<string, () => void>>();
  const registered = new Map<string, string>();
  function soundName(sound: DesktopNotificationRequest["sound"]) {
    if (sound === "System" || sound === "Silent") return undefined;
    const saved = registered.get(sound);
    if (saved) return saved;
    const base = `Pult-${sound}`;
    const extension = ".wav";
    if (sounds.platform !== "darwin") return base + extension;
    const source = join(sounds.bundled, base + extension);
    try {
      const digest = createHash("sha256")
        .update(readFileSync(source))
        .digest("hex")
        .slice(0, 12);
      const name = `${base}-${digest}`;
      mkdirSync(sounds.library, { recursive: true });
      try {
        copyFileSync(
          source,
          join(sounds.library, name + extension),
          constants.COPYFILE_EXCL,
        );
      } catch (error) {
        if (
          !(
            error instanceof Error &&
            "code" in error &&
            error.code === "EEXIST"
          )
        )
          throw error;
      }
      registered.set(sound, name);
      return name;
    } catch (error) {
      sounds.warn(
        `Could not register notification sound ${sound}: ${String(error)}`,
      );
      return undefined;
    }
  }
  function isApplicationFrame(event: IpcMainEvent | IpcMainInvokeEvent) {
    return (
      applicationWindows.has(event.sender.id) &&
      event.senderFrame === event.sender.mainFrame
    );
  }

  function forSender(sender: WebContents) {
    const existing = active.get(sender);
    if (existing) return existing;
    const entries = new Map<string, () => void>();
    active.set(sender, entries);
    const closeAll = () => {
      for (const close of entries.values()) close();
    };
    sender.once("destroyed", closeAll);
    sender.on("render-process-gone", closeAll);
    sender.on(
      "did-start-navigation",
      (_event, _url, isInPlace, isMainFrame) => {
        if (isMainFrame && !isInPlace) closeAll();
      },
    );
    return entries;
  }

  function show(
    sender: WebContents,
    request: DesktopActionableNotificationRequest,
  ): Promise<DesktopNotificationResponse> {
    const { tag, title, body, sound, actions, reply } = request;
    const entries = forSender(sender);
    entries.get(tag)?.();
    const notification = new Notification({
      title,
      body,
      silent: sound === "Silent",
      sound: soundName(sound),
      actions: actions.map((text) => ({ type: "button", text })),
      ...(reply === null
        ? {}
        : { hasReply: true, replyPlaceholder: reply.placeholder }),
    });
    return new Promise<DesktopNotificationResponse>((resolve) => {
      const finish = (response: DesktopNotificationResponse) => {
        if (entries.get(tag) === close) entries.delete(tag);
        resolve(response);
      };
      const close = () => {
        finish({ kind: "closed" });
        notification.close();
      };
      entries.set(tag, close);
      notification.once("click", () => finish({ kind: "click" }));
      notification.once("action", (details) => {
        const index = details.actionIndex;
        finish(
          Number.isInteger(index) && index >= 0 && index < actions.length
            ? { kind: "action", index }
            : { kind: "click" },
        );
      });
      notification.once("reply", (details) =>
        finish({ kind: "reply", text: details.reply }),
      );
      notification.once("close", () => finish({ kind: "closed" }));
      notification.once("failed", () => finish({ kind: "closed" }));
      notification.show();
    });
  }

  ipcMain.handle(
    PULT_DESKTOP_SHOW_NOTIFICATION_CHANNEL,
    async (event, payload: unknown) => {
      if (!isApplicationFrame(event) || !Notification.isSupported())
        return false;
      const parsed = desktopNotificationSchema.safeParse(payload);
      if (!parsed.success) return false;
      const response = await show(event.sender, {
        ...parsed.data,
        actions: [],
        reply: null,
      });
      return response.kind === "click";
    },
  );
  ipcMain.handle(
    PULT_DESKTOP_SHOW_ACTIONABLE_NOTIFICATION_CHANNEL,
    (event, payload: unknown): Promise<DesktopNotificationResponse> => {
      const closed = Promise.resolve({ kind: "closed" as const });
      if (!isApplicationFrame(event) || !Notification.isSupported())
        return closed;
      const parsed = desktopActionableNotificationSchema.safeParse(payload);
      if (!parsed.success) return closed;
      return show(event.sender, parsed.data);
    },
  );
  ipcMain.on(PULT_DESKTOP_CLOSE_NOTIFICATION_CHANNEL, (event, tag: unknown) => {
    if (isApplicationFrame(event) && typeof tag === "string")
      active.get(event.sender)?.get(tag)?.();
  });
}
