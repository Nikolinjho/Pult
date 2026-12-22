import type { ThreadEventFileChange } from "@pult/domain";
import type { TimelineFileChange } from "@pult/server-contract";
import { getFileChangeDiffStats } from "@pult/thread-view";

export function toFileChangeWithStats(
  change: ThreadEventFileChange,
): TimelineFileChange {
  return {
    path: change.path,
    kind: change.kind,
    movePath: change.movePath ?? null,
    diff: change.diff ?? null,
    diffStats: getFileChangeDiffStats(change),
  };
}
