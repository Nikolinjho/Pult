import { isValidElement, useSyncExternalStore, type ReactNode } from "react";
import type { AppToastTone } from "@/components/ui/app-toast";

export interface AppNotification extends RecordNotificationParams {
  id: string;
  read: boolean;
}

export interface NotificationCenterState {
  open: boolean;
  focusedId: string | null;
  filter: "all" | "unread";
}

export interface RecordNotificationParams {
  toastId: string | number | null;
  tone: AppToastTone;
  title: ReactNode;
  description: ReactNode | null;
  createdAt: number;
}

const MAX_NOTIFICATIONS = 200;
const CLOSED_STATE: NotificationCenterState = {
  open: false,
  focusedId: null,
  filter: "all",
};

let notifications: readonly AppNotification[] = [];
let centerState: NotificationCenterState = CLOSED_STATE;
let nextSequence = 0;

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function contentKeys(props: Record<string, unknown>) {
  return Object.keys(props).filter(
    (key) =>
      key !== "ref" &&
      key !== "style" &&
      key !== "className" &&
      !/^on[A-Z]/.test(key),
  );
}

function sameContent(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      left.every((item, index) => sameContent(item, right[index]))
    );
  }
  if (
    !isValidElement<Record<string, unknown>>(left) ||
    !isValidElement<Record<string, unknown>>(right) ||
    left.type !== right.type
  ) {
    return false;
  }
  const keys = contentKeys(left.props);
  return (
    keys.length === contentKeys(right.props).length &&
    keys.every(
      (key) =>
        Object.hasOwn(right.props, key) &&
        sameContent(left.props[key], right.props[key]),
    )
  );
}

function updateNotifications(next: readonly AppNotification[]): void {
  notifications = next;
  const { focusedId, filter } = centerState;
  if (
    focusedId !== null &&
    !next.some(
      (item) => item.id === focusedId && (filter === "all" || !item.read),
    )
  ) {
    centerState = { ...centerState, focusedId: null };
  }
  emit();
}

export function recordNotification(params: RecordNotificationParams): string {
  const existingIndex =
    params.toastId === null
      ? -1
      : notifications.findIndex(
          (notification) => notification.toastId === params.toastId,
        );

  const existing = notifications[existingIndex];
  if (existing) {
    const next = notifications.slice();
    next[existingIndex] = {
      ...params,
      id: existing.id,
      read:
        existing.read &&
        existing.tone === params.tone &&
        sameContent(existing.title, params.title) &&
        sameContent(existing.description, params.description),
    };
    updateNotifications(next);
    return existing.id;
  }

  const id = `notification-${nextSequence}`;
  nextSequence += 1;
  updateNotifications(
    [{ ...params, id, read: false }, ...notifications].slice(
      0,
      MAX_NOTIFICATIONS,
    ),
  );
  return id;
}

export function toggleNotificationRead(id: string): void {
  const index = notifications.findIndex((item) => item.id === id);
  const item = notifications[index];
  if (!item) return;
  const next = notifications.slice();
  next[index] = { ...item, read: !item.read };
  updateNotifications(next);
}

export function setNotificationFilter(
  filter: NotificationCenterState["filter"],
): void {
  if (centerState.filter === filter) return;
  centerState = { ...centerState, filter };
  updateNotifications(notifications);
}

export function dismissNotification(id: string): void {
  const next = notifications.filter((item) => item.id !== id);
  if (next.length !== notifications.length) updateNotifications(next);
}

export function clearReadNotifications(): void {
  const next = notifications.filter((item) => !item.read);
  if (next.length !== notifications.length) updateNotifications(next);
}

export function clearNotifications(): void {
  if (notifications.length > 0) updateNotifications([]);
}

export function openNotificationCenter(focusedId: string | null = null): void {
  centerState = { open: true, focusedId, filter: "all" };
  emit();
}

export function closeNotificationCenter(): void {
  if (!centerState.open && centerState.focusedId === null) {
    return;
  }
  centerState = CLOSED_STATE;
  emit();
}

export function toggleNotificationCenter(): void {
  if (centerState.open) {
    closeNotificationCenter();
    return;
  }
  openNotificationCenter();
}

export function resetNotificationStore(): void {
  notifications = [];
  centerState = CLOSED_STATE;
  nextSequence = 0;
  emit();
}

export function getNotifications(): readonly AppNotification[] {
  return notifications;
}

export function getNotificationCenterState(): NotificationCenterState {
  return centerState;
}

export function useNotifications(): readonly AppNotification[] {
  return useSyncExternalStore(subscribe, getNotifications, getNotifications);
}

export function useNotificationCenterState(): NotificationCenterState {
  return useSyncExternalStore(
    subscribe,
    getNotificationCenterState,
    getNotificationCenterState,
  );
}
