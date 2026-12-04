import { createHash } from "node:crypto";
import { constants, copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  desktopNotificationSchema,
  type DesktopNotificationRequest,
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

  ipcMain.handle(
    PULT_DESKTOP_SHOW_NOTIFICATION_CHANNEL,
    (event, payload: unknown) => {
      if (!isApplicationFrame(event) || !Notification.isSupported())
        return false;
      const parsed = desktopNotificationSchema.safeParse(payload);
      if (!parsed.success) return false;
      const { tag, title, body, sound } = parsed.data;
      const entries = forSender(event.sender);
      entries.get(tag)?.();
      const notification = new Notification({
        title,
        body,
        silent: sound === "Silent",
        sound: soundName(sound),
      });
      return new Promise<boolean>((resolve) => {
        const finish = (clicked: boolean) => {
          if (entries.get(tag) === close) entries.delete(tag);
          resolve(clicked);
        };
        const close = () => {
          finish(false);
          notification.close();
        };
        entries.set(tag, close);
        notification.once("click", () => finish(true));
        notification.once("close", () => finish(false));
        notification.once("failed", () => finish(false));
        notification.show();
      });
    },
  );
  ipcMain.on(PULT_DESKTOP_CLOSE_NOTIFICATION_CHANNEL, (event, tag: unknown) => {
    if (isApplicationFrame(event) && typeof tag === "string")
      active.get(event.sender)?.get(tag)?.();
  });
}
