import type { ThreadEvent } from "./provider-event.js";

const PULT_THREAD_NAME_PREFIX = "[pult] ";

export function toProviderExternalThreadName(title: string): string {
  return `${PULT_THREAD_NAME_PREFIX}${title}`;
}

export function fromProviderExternalThreadName(name: string): string {
  if (!name.startsWith(PULT_THREAD_NAME_PREFIX)) {
    return name;
  }
  return name.slice(PULT_THREAD_NAME_PREFIX.length);
}

export function normalizeProviderThreadNameEvent(
  event: ThreadEvent,
): ThreadEvent {
  if (event.type !== "thread/name/updated") {
    return event;
  }
  return {
    ...event,
    threadName: fromProviderExternalThreadName(event.threadName),
  };
}
