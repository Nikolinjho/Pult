import { canCompactBeforeSend } from "@pult/client-core";
import {
  isStandaloneBuiltinCompactCommand,
  type ThreadRuntimeDisplayStatus,
} from "@pult/domain";
import type { TimelineRow } from "@pult/server-contract";

export type ThreadCompactionActivity = "running" | "failed" | null;

export function readThreadCompactionActivity(
  rows: readonly TimelineRow[],
  displayStatus: ThreadRuntimeDisplayStatus,
): ThreadCompactionActivity {
  const settled = canCompactBeforeSend(displayStatus);
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (
      row.kind === "system" &&
      row.systemKind === "operation" &&
      row.operationKind === "compaction"
    ) {
      if (settled) return row.status === "error" ? "failed" : null;
      return row.status === "pending" ? "running" : null;
    }
    if (row.kind === "conversation" && row.role === "user") {
      if (
        !isStandaloneBuiltinCompactCommand([
          { type: "text", text: row.text, mentions: row.mentions },
        ])
      )
        return null;
      if (settled) return displayStatus === "error" ? "failed" : null;
      return "running";
    }
  }
  return null;
}
