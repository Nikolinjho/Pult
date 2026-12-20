import type { ThreadQueuedMessage } from "@pult/domain";
import { MAX_SCHEDULE_AHEAD_MS } from "@pult/shared-ui/lib/schedule-time";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const SEND_TIME_STEP = 5 * MINUTE;

function linked(left: ThreadQueuedMessage, right: ThreadQueuedMessage) {
  return (
    left.groupWithNext &&
    left.threadId === right.threadId &&
    left.senderThreadId === right.senderThreadId &&
    left.model === right.model &&
    left.reasoningLevel === right.reasoningLevel &&
    left.permissionMode === right.permissionMode &&
    left.serviceTier === right.serviceTier
  );
}

export function queuedMessageGroup(
  queue: readonly ThreadQueuedMessage[],
  messageId: string,
) {
  const index = queue.findIndex((message) => message.id === messageId);
  if (index < 0) return [];
  let first = index;
  let last = index;
  while (first > 0 && linked(queue[first - 1], queue[first])) first--;
  while (last + 1 < queue.length && linked(queue[last], queue[last + 1]))
    last++;
  return queue.slice(first, last + 1);
}

export function groupSchedule(
  group: readonly ThreadQueuedMessage[],
  messageId: string,
  at: number,
  anchor: number,
  now: number,
) {
  let earliest = anchor;
  let latest = anchor;
  let togetherAt = at;
  const rows = group.map((message) => {
    const selected = message.id === messageId;
    if (!selected && message.sendAt !== null) {
      earliest = Math.min(earliest, message.sendAt);
      latest = Math.max(latest, message.sendAt);
      togetherAt = Math.max(togetherAt, message.sendAt);
    }
    return { message, selected, time: selected ? at : message.sendAt };
  });
  const hour = new Date(earliest - HOUR / 2);
  hour.setMinutes(0, 0, 0);
  const start = Math.min(hour.getTime(), at);
  const hours = Math.max(2, Math.ceil((latest + HOUR / 2 - start) / HOUR));
  const end = Math.max(start + hours * HOUR, at);
  const min = Math.max(start, (Math.floor(now / MINUTE) + 1) * MINUTE);
  const max = Math.min(
    end,
    Math.floor((now + MAX_SCHEDULE_AHEAD_MS) / MINUTE) * MINUTE,
  );
  return { rows, togetherAt, start, end, min, max };
}

export type GroupSchedule = ReturnType<typeof groupSchedule>;
