import {
  desktopNotificationResponseSchema,
  type DesktopNotificationRequest,
  type DesktopNotificationResponse,
  type PultDesktopApi,
  type PultDesktopWindowState,
} from "@pult/desktop-contract";
import {
  clientNotificationDismissalSchema,
  clientNotificationSchema,
  DEFAULT_EVENT_SOUNDS,
  DEFAULT_FOREGROUND_MODE,
  DEFAULT_MAC_NOTIFICATION_SOUND,
  PRESENCE_REPORT_INTERVAL_MS,
  type ClientChannel,
  type ClientNotification,
  type ForegroundMode,
  type MacSoundSetting,
  type NotificationAnswer,
} from "./contract.js";

declare global {
  interface Window {
    pultDesktop?: PultDesktopApi;
  }
}

export type { ClientChannel };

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
const FOCUSED_WINDOW_LOCK = "pult-notifications-focused-window";
const ACTIVITY_EVENTS = ["keydown", "pointerdown", "wheel"] as const;

function focusLockName(threadId: string): string {
  return `pult-notifications-focus-${threadId}`;
}

function newClientId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function holdLock(name: string): () => void {
  let release = (): void => undefined;
  const held = new Promise<undefined>((resolve) => {
    release = () => resolve(undefined);
  });
  void navigator.locks
    ?.request(name, { mode: "shared" }, () => held)
    .catch(() => undefined);
  return release;
}

export interface ClientDeliveryHooks {
  answer?(
    threadId: string,
    interactionId: string,
    answer: NotificationAnswer,
  ): Promise<void>;
  reportPresence?(report: {
    clientId: string;
    channel: ClientChannel;
    focused: boolean;
  }): void;
  now?(): number;
}

function seenLockName(id: string): string {
  return `pult-notifications-seen-${id}`;
}

function notificationSound(
  message: ClientNotification,
  preference: MacSoundSetting,
  desktop: PultDesktopApi | undefined,
): DesktopNotificationRequest["sound"] {
  if (preference !== "Auto") return preference;
  if (message.kind === "message") return DEFAULT_MAC_NOTIFICATION_SOUND;
  const sound = message.eventSound ?? DEFAULT_EVENT_SOUNDS[message.kind];
  if (sound === "Silent" || desktop?.notificationEventSounds?.includes(sound)) {
    return sound;
  }
  const legacy = {
    TwoNotes: "Ripple",
    Chime: "Glass",
    Descending: "Tick",
  } as const;
  return legacy[sound];
}

export function createClientDelivery(
  navigate: (threadId: string) => void,
  currentThreadId: () => string | null = () => null,
  hooks: ClientDeliveryHooks = {},
) {
  const active = new Set<Pick<Notification, "tag" | "close">>();
  const now = hooks.now ?? Date.now;
  const clientId = newClientId();
  let disposed = false;
  let desktopWindowFocused: boolean | undefined;
  let focusLock: { threadId: string; release: () => void } | null = null;
  let windowLock: (() => void) | null = null;
  let reported: { focused: boolean; at: number } | null = null;

  function windowFocusedHere(): boolean {
    return (
      document.visibilityState === "visible" &&
      (desktopWindowFocused ?? document.hasFocus())
    );
  }

  function focusedThreadHere(): string | null {
    const threadId = currentThreadId();
    return threadId !== null && windowFocusedHere() ? threadId : null;
  }

  function report(focused: boolean): void {
    const channel = clientChannel();
    if (hooks.reportPresence === undefined || channel === null) return;
    const at = now();
    if (
      reported !== null &&
      reported.focused === focused &&
      (!focused || at - reported.at < PRESENCE_REPORT_INTERVAL_MS)
    ) {
      return;
    }
    if (reported === null && !focused) return;
    reported = { focused, at };
    hooks.reportPresence({ clientId, channel, focused });
  }

  function syncFocus(): void {
    const windowFocused = !disposed && windowFocusedHere();
    if (windowFocused && windowLock === null && navigator.locks) {
      windowLock = holdLock(FOCUSED_WINDOW_LOCK);
    } else if (!windowFocused && windowLock !== null) {
      windowLock();
      windowLock = null;
    }
    report(windowFocused);
    const threadId = disposed ? null : focusedThreadHere();
    if (focusLock?.threadId === threadId) return;
    focusLock?.release();
    focusLock = null;
    if (threadId === null || !navigator.locks) return;
    focusLock = { threadId, release: holdLock(focusLockName(threadId)) };
  }

  function onActivity(): void {
    if (!disposed && windowFocusedHere()) report(true);
  }

  async function heldLockNames(): Promise<Set<string | undefined>> {
    if (!navigator.locks) return new Set();
    const { held = [] } = await navigator.locks.query();
    return new Set(held.map((lock) => lock.name));
  }

  window.addEventListener("focus", syncFocus);
  window.addEventListener("blur", syncFocus);
  document.addEventListener("visibilitychange", syncFocus);
  for (const event of ACTIVITY_EVENTS) {
    window.addEventListener(event, onActivity, { passive: true });
  }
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
    preference: MacSoundSetting,
  ): void {
    if (disposed || notificationPermission() !== "granted") return;
    const desktop = window.pultDesktop;
    const sound = notificationSound(message, preference, desktop);
    const tag = `pult-${message.threadId ?? message.id}`;
    function open() {
      if (disposed) return;
      window.focus();
      desktop?.focusWindow?.();
      if (message.threadId !== null) navigate(message.threadId);
    }
    const actions = message.actions;
    const answer = hooks.answer;
    if (
      desktop?.platform === "macos" &&
      desktop.showActionableNotification &&
      actions !== null &&
      message.threadId !== null &&
      answer !== undefined
    ) {
      const threadId = message.threadId;
      const entry = { tag, close: () => desktop.closeNotification?.(tag) };
      active.add(entry);
      const respond = (response: DesktopNotificationResponse) => {
        if (!active.has(entry) || disposed) return;
        const chosen =
          response.kind === "action"
            ? actions.buttons[response.index]?.answer
            : response.kind === "reply" && response.text.trim().length > 0
              ? { kind: "reply" as const, text: response.text.trim() }
              : undefined;
        if (chosen === undefined) {
          if (response.kind !== "closed") open();
          return;
        }
        void answer(threadId, actions.interactionId, chosen).catch(open);
      };
      void desktop
        .showActionableNotification({
          tag,
          title: message.title,
          body: message.body,
          sound,
          actions: actions.buttons.map((button) => button.label),
          reply: actions.reply,
        })
        .then((response) => {
          const parsed = desktopNotificationResponseSchema.safeParse(response);
          respond(parsed.success ? parsed.data : { kind: "closed" });
        })
        .catch(() => undefined)
        .finally(() => active.delete(entry));
      return;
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
        ? { silent: sound === "Silent" }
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
    sound: MacSoundSetting = "Auto",
    foreground: ForegroundMode = DEFAULT_FOREGROUND_MODE,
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
      const pultFocused =
        windowFocusedHere() || held.has(FOCUSED_WINDOW_LOCK);
      const threadFocused =
        message.threadId !== null &&
        (message.threadId === focusedThreadHere() ||
          held.has(focusLockName(message.threadId)));
      const silenced =
        foreground === "full" ? threadFocused : pultFocused;
      if (!silenced) display(message, sound);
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
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, onActivity);
      }
      syncFocus();
      for (const notification of active) notification.close();
      active.clear();
    },
  };
}
