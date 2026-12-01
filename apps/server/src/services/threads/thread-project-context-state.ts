import type { PromptInput } from "@pult/domain";

interface ProjectContextDelivery {
  delivered: Set<string>;
  pending: Map<string, readonly string[]>;
}

const deliveriesByDatabase = new WeakMap<
  object,
  Map<string, ProjectContextDelivery>
>();

function deliveryState(db: object, threadId: string): ProjectContextDelivery {
  let threads = deliveriesByDatabase.get(db);
  if (threads === undefined) {
    threads = new Map();
    deliveriesByDatabase.set(db, threads);
  }
  let delivery = threads.get(threadId);
  if (delivery === undefined) {
    delivery = { delivered: new Set(), pending: new Map() };
    threads.set(threadId, delivery);
  }
  return delivery;
}

export function canIncludeProjectContext(
  input: readonly PromptInput[],
): boolean {
  return !input.some(
    (part) =>
      part.type === "text" &&
      (part.mentions.some(
        (mention) =>
          mention.resource.kind === "command" &&
          mention.resource.trigger === "/",
      ) ||
        /^\/goal(?:\s|$)/u.test(part.text.trim())),
  );
}

export function beginThreadProjectContextDelivery(
  db: object,
  threadId: string,
  executionId: string,
  folders: readonly string[],
): void {
  deliveryState(db, threadId).pending.set(executionId, folders);
}

export function finishThreadProjectContextDelivery(
  db: object,
  threadId: string,
  executionId: string,
  success: boolean,
): void {
  const delivery = deliveryState(db, threadId);
  const folders = delivery.pending.get(executionId);
  delivery.pending.delete(executionId);
  if (success && folders !== undefined) {
    for (const folder of folders) delivery.delivered.add(folder);
  }
}

export function deliveredThreadProjectFolders(
  db: object,
  threadId: string,
): ReadonlySet<string> {
  return deliveryState(db, threadId).delivered;
}

export function knownThreadProjectFolders(
  db: object,
  threadId: string,
): ReadonlySet<string> {
  const delivery = deliveryState(db, threadId);
  return new Set([
    ...delivery.delivered,
    ...[...delivery.pending.values()].flat(),
  ]);
}
