import { messageMarkerPattern } from "@pult/config/legacy-names";
import type { TimelineUserConversationRow } from "@pult/server-contract";

const MUTED_PREFIX_PATTERN = messageMarkerPattern("");

export function computeMutedPrefixLength(
  initiator: TimelineUserConversationRow["initiator"],
  text: string,
): number {
  if (initiator === "user") return 0;
  if (!MUTED_PREFIX_PATTERN.test(text)) return 0;
  const closeIdx = text.indexOf("]");
  if (closeIdx === -1) return 0;
  let endIdx = closeIdx + 1;
  while (endIdx < text.length && /\s/.test(text.charAt(endIdx))) {
    endIdx += 1;
  }
  return endIdx;
}
