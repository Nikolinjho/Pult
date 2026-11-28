import {
  getEnvironment,
  listPublicProjectWorkspacesOnHost,
  listStoredEventRows,
} from "@pult/db";
import { areHostPathsEqual, getHostPathBasename } from "@pult/domain";
import type { ThreadWorkspaceFolder } from "@pult/server-contract";
import type { AppDeps } from "../../types.js";
import { requirePublicThread } from "../lib/entity-lookup.js";
import { threadTargetHostId } from "./dispatch-attempt.js";
import { parseStoredEvent } from "./thread-data.js";

function workspaceAlias(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[ \t_-]+/g, "-");
}

export function matchWorkspaceFolders(
  folders: readonly ThreadWorkspaceFolder[],
  messages: Iterable<string>,
): ThreadWorkspaceFolder[] {
  const byAlias = new Map<string, ThreadWorkspaceFolder>();
  for (const folder of folders) {
    for (const name of [folder.name, getHostPathBasename(folder.path) ?? ""]) {
      const alias = workspaceAlias(name);
      if (alias && !byAlias.has(alias)) byAlias.set(alias, folder);
    }
  }
  if (byAlias.size === 0) return [];

  const alternatives = [...byAlias.keys()]
    .sort((left, right) => right.length - left.length)
    .map((alias) =>
      alias
        .split("-")
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("[ \\t_-]+"),
    );
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_-])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}_-])`,
    "giu",
  );
  const matched = new Map<string, ThreadWorkspaceFolder>();
  for (const message of messages) {
    for (const [name] of message.matchAll(pattern)) {
      const folder = byAlias.get(workspaceAlias(name));
      if (folder) matched.set(folder.projectId, folder);
    }
  }
  return [...matched.values()];
}

function* listUserMessages(deps: Pick<AppDeps, "db">, threadId: string) {
  let afterSequence: number | undefined;
  const pageSize = 100;
  while (true) {
    const rows = listStoredEventRows(deps.db, {
      threadId,
      afterSequence,
      types: ["client/turn/requested"],
      limit: pageSize,
    });
    for (const row of rows) {
      const event = parseStoredEvent(row);
      if (
        event.type !== "client/turn/requested" ||
        event.initiator !== "user"
      ) {
        continue;
      }
      yield event.input
        .flatMap((part) =>
          part.type === "text" && part.visibility !== "agent-only"
            ? [part.text]
            : [],
        )
        .join(" ");
    }
    if (rows.length < pageSize) return;
    afterSequence = rows.at(-1)?.sequence;
  }
}

export function listThreadWorkspaceFolders(
  deps: Pick<AppDeps, "db">,
  threadId: string,
): ThreadWorkspaceFolder[] {
  const thread = requirePublicThread(deps.db, threadId);
  const hostId = threadTargetHostId(deps, thread);
  if (hostId === null) return [];

  const workspacePath = thread.environmentId
    ? getEnvironment(deps.db, thread.environmentId)?.path
    : null;
  const folders = listPublicProjectWorkspacesOnHost(deps.db, hostId).filter(
    (folder) =>
      !workspacePath || !areHostPathsEqual(workspacePath, folder.path),
  );

  return matchWorkspaceFolders(folders, listUserMessages(deps, threadId));
}
