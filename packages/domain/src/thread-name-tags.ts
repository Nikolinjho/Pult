import type { ThreadEvent } from "./provider-event.js";

const PULT_THREAD_NAME_PREFIX = "[pult] ";
const THREAD_NAME_PREFIXES = [PULT_THREAD_NAME_PREFIX, "[bb] "] as const;

export function toProviderExternalThreadName(title: string): string {
  return `${PULT_THREAD_NAME_PREFIX}${title}`;
}

export function fromProviderExternalThreadName(name: string): string {
  const prefix = THREAD_NAME_PREFIXES.find((candidate) =>
    name.startsWith(candidate),
  );
  return prefix === undefined ? name : name.slice(prefix.length);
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
