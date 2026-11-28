import { isActiveTerminalSessionStatus } from "@pult/domain";
import type { TerminalSession } from "@pult/server-contract";

export function isVisibleTerminalSession(session: TerminalSession): boolean {
  return (
    isActiveTerminalSessionStatus(session.status) ||
    session.status === "disconnected"
  );
}
