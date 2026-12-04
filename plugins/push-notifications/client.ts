import type {
  DesktopNotificationRequest,
  PultDesktopApi,
  PultDesktopWindowState,
} from "@pult/desktop-contract";
import {
  clientNotificationDismissalSchema,
  clientNotificationSchema,
  DEFAULT_MAC_NOTIFICATION_SOUND,
  type ClientNotification,
} from "./contract.js";

declare global {
  interface Window {
    pultDesktop?: PultDesktopApi;
  }
}

export type ClientChannel = "web" | "desktop";

export function clientChannel(): ClientChannel | null {
  if ("pultDesktop" in window) return "desktop";
  if (
    "pult" in window &&
    typeof window.pult === "object" &&
    window.pult !== null &&
    "native" in window.pult
  )
    return null;
  return "web";
}

export function notificationPermission():
  | NotificationPermission
  | "unsupported" {
  return typeof Notification === "undefined" || !window.isSecureContext
    ? "unsupported"
    : Notification.permission;
}

const SEEN_LOCK_MS = 60_000;

function focusLockName(threadId: string): string {
  return `pult-notifications-focus-${threadId}`;
}

function seenLockName(id: string): string {
  return `pult-notifications-seen-${id}`;
}

export function createClientDelivery(
  navigate: (threadId: string) => void,
  currentThreadId: () => string | null = () => null,
) {
  const active = new Set<Pick<Notification, "tag" | "close">>();
  let disposed = false;
  let desktopWindowFocused: boolean | undefined;
  let focusLock: { threadId: string; release: () => void } | null = null;

  function focusedThreadHere(): string | null {
    const threadId = currentThreadId();
    return threadId !== null &&
      document.visibilityState === "visible" &&
      (desktopWindowFocused ?? document.hasFocus())
      ? threadId
      : null;
  }

  function syncFocus(): void {
    const threadId = disposed ? null : focusedThreadHere();
    if (focusLock?.threadId === threadId) return;
    focusLock?.release();
    focusLock = null;
    if (threadId === null || !navigator.locks) return;
    let release = (): void => undefined;
    const held = new Promise<undefined>((resolve) => {
      release = () => resolve(undefined);
    });
    focusLock = { threadId, release };
    void navigator.locks
      .request(focusLockName(threadId), { mode: "shared" }, () => held)
      .catch(() => undefined);
  }

  async function heldLockNames(): Promise<Set<string | undefined>> {
    if (!navigator.locks) return new Set();
    const { held = [] } = await navigator.locks.query();
    return new Set(held.map((lock) => lock.name));
  }

  window.addEventListener("focus", syncFocus);
  window.addEventListener("blur", syncFocus);
  document.addEventListener("visibilitychange", syncFocus);
  const windowApi = window.pultDesktop;
  function updateWindowFocus(state: PultDesktopWindowState): void {
    desktopWindowFocused = state.isFocused;
    syncFocus();
  }
  const unsubscribeWindowState =
    windowApi?.onWindowStateChange?.(updateWindowFocus);
  const initialWindowState = windowApi?.getWindowState?.()
    .then((state) => {
      if (desktopWindowFocused === undefined) updateWindowFocus(state);
    })
    .catch(() => undefined);
  syncFocus();

  function display(
    message: ClientNotification,
    sound: DesktopNotificationRequest["sound"],
  ): void {
    if (disposed || notificationPermission() !== "granted") return;
    const desktop = window.pultDesktop;
    const tag = `pult-${message.threadId ?? message.id}`;
    function open() {
      if (disposed) return;
      window.focus();
      desktop?.focusWindow?.();
      if (message.threadId !== null) navigate(message.threadId);
    }
    if (desktop?.platform === "macos" && desktop.showNotification) {
      const entry = { tag, close: () => desktop.closeNotification?.(tag) };
      active.add(entry);
      void desktop
        .showNotification({
          tag,
          title: message.title,
          body: message.body,
          sound,
        })
        .then((clicked) => {
          if (clicked && active.has(entry)) open();
        })
        .catch(() => undefined)
        .finally(() => active.delete(entry));
      return;
    }
    const notification = new Notification(message.title, {
      body: message.body,
      ...(desktop?.platform === "macos"
        ? {}
        : { icon: new URL("/icon-192.png", window.location.origin).href }),
      tag,
    });
    active.add(notification);
    notification.onclose = () => active.delete(notification);
    notification.onclick = () => {
      open();
      notification.close();
      active.delete(notification);
    };
  }

  async function deliver(
    payload: unknown,
    enabled: boolean,
    sound: DesktopNotificationRequest["sound"] = DEFAULT_MAC_NOTIFICATION_SOUND,
  ): Promise<void> {
    const parsed = clientNotificationSchema.safeParse(payload);
    const channel = clientChannel();
    if (
      !enabled ||
      disposed ||
      channel === null ||
      !parsed.success ||
      !parsed.data.channels.includes(channel) ||
      notificationPermission() !== "granted"
    )
      return;
    const message = parsed.data;
    if (initialWindowState) await initialWindowState;
    const claim = async () => {
      if (disposed) return;
      const key = `pult.push-notifications.seen.${channel}`;
      let ids: string[] = [];
      try {
        const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
        ids = Array.isArray(stored)
          ? stored.filter((id): id is string => typeof id === "string")
          : [];
        if (ids.includes(message.id)) return;
      } catch {
        ids = [];
      }
      syncFocus();
      const held = await heldLockNames();
      if (disposed || held.has(seenLockName(message.id))) return;
      void navigator.locks
        ?.request(
          seenLockName(message.id),
          () => new Promise((resolve) => setTimeout(resolve, SEEN_LOCK_MS)),
        )
        .catch(() => undefined);
      const focused =
        message.threadId !== null &&
        (message.threadId === focusedThreadHere() ||
          held.has(focusLockName(message.threadId)));
      if (!focused) display(message, sound);
      try {
        localStorage.setItem(
          key,
          JSON.stringify([...ids.slice(-99), message.id]),
        );
      } catch {
        return;
      }
    };
    if (navigator.locks)
      await navigator.locks.request(`pult-notifications-${channel}`, claim);
    else await claim();
  }

  function dismiss(payload: unknown): void {
    const parsed = clientNotificationDismissalSchema.safeParse(payload);
    if (!parsed.success) return;
    const tag = `pult-${parsed.data.threadId}`;
    for (const notification of active) {
      if (notification.tag !== tag) continue;
      notification.close();
      active.delete(notification);
    }
  }

  return {
    deliver,
    dismiss,
    syncFocus,
    dispose() {
      disposed = true;
      unsubscribeWindowState?.();
      window.removeEventListener("focus", syncFocus);
      window.removeEventListener("blur", syncFocus);
      document.removeEventListener("visibilitychange", syncFocus);
      syncFocus();
      for (const notification of active) notification.close();
      active.clear();
    },
  };
}
