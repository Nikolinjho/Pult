import {
  listStoredItemLifecycleRowsByItems,
  type DbQueryConnection,
} from "@pult/db";
import {
  isApprovalPendingInteraction,
  type ApprovalPendingInteraction,
  type PendingInteraction,
  type ThreadEventFileChange,
} from "@pult/domain";
import { parseStoredEvent } from "../threads/thread-data.js";

export function listRequestedFileChanges(
  db: DbQueryConnection,
  interaction: ApprovalPendingInteraction,
): ThreadEventFileChange[] {
  const { subject } = interaction.payload;
  if (subject.kind !== "file_change") {
    return [];
  }
  const rows = listStoredItemLifecycleRowsByItems(db, {
    items: [
      {
        itemId: subject.itemId,
        scopeKind: "turn",
        turnId: interaction.turnId,
      },
    ],
    maxInlineOutputChars: null,
    threadId: interaction.threadId,
  });
  for (const row of rows.reverse()) {
    const event = parseStoredEvent(row);
    if (
      (event.type === "item/started" || event.type === "item/completed") &&
      event.item.type === "fileChange" &&
      event.item.changes.length > 0
    ) {
      return event.item.changes;
    }
  }
  return [];
}

export function withRequestedFileChanges(
  db: DbQueryConnection,
  interaction: PendingInteraction,
): PendingInteraction {
  if (!isApprovalPendingInteraction(interaction)) {
    return interaction;
  }
  const fileChanges = listRequestedFileChanges(db, interaction);
  return fileChanges.length === 0
    ? interaction
    : { ...interaction, fileChanges };
}
