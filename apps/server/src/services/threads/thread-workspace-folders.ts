import {
  getEnvironment,
  listCompletedItemEventRows,
  listPublicProjectWorkspacesOnHost,
  listStoredEventRows,
} from "@pult/db";
import {
  areHostPathsEqual,
  getHostPathBasename,
  type ThreadEventItem,
  type ThreadEventItemType,
  type PromptInput,
} from "@pult/domain";
import type { ThreadWorkspaceFolder } from "@pult/server-contract";
import type { AppDeps, WorkSessionDeps } from "../../types.js";
import { requirePublicThread } from "../lib/entity-lookup.js";
import { listProjectWorktrees } from "../projects/project-worktrees.js";
import { threadTargetHostId } from "./dispatch-attempt.js";
import { parseStoredEvent } from "./thread-data.js";

const EVENT_PAGE_SIZE = 100;

const CONTEXT_ITEM_KINDS = [
  "agentMessage",
  "commandExecution",
  "fileChange",
  "fileRead",
  "search",
  "imageView",
  "toolCall",
] as const satisfies readonly ThreadEventItemType[];

const TOOL_PATH_ARGUMENT_KEYS = ["file_path", "path", "cwd", "notebook_path"];

function workspaceAlias(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[ \t_-]+/g, "-");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function folderAliases(folder: ThreadWorkspaceFolder): string[] {
  const basename = getHostPathBasename(folder.path) ?? "";
  return folder.kind === "checkout" ? [folder.name, basename] : [basename];
}

function folderPathPattern(folderPath: string): RegExp {
  return new RegExp(
    `${escapeRegExp(folderPath.replace(/\/+$/, ""))}(?![\\p{L}\\p{N}_.-])`,
    "u",
  );
}

export function matchWorkspaceFolders(
  folders: readonly ThreadWorkspaceFolder[],
  texts: Iterable<string>,
): ThreadWorkspaceFolder[] {
  if (folders.length === 0) return [];
  const byAlias = new Map<string, ThreadWorkspaceFolder>();
  for (const folder of folders) {
    for (const name of folderAliases(folder)) {
      const alias = workspaceAlias(name);
      if (alias && !byAlias.has(alias)) byAlias.set(alias, folder);
    }
  }

  const alternatives = [...byAlias.keys()]
    .sort((left, right) => right.length - left.length)
    .map((alias) => alias.split("-").map(escapeRegExp).join("[ \\t_-]+"));
  const aliasPattern =
    alternatives.length === 0
      ? null
      : new RegExp(
          `(?<![\\p{L}\\p{N}_-])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}_-])`,
          "giu",
        );
  const pathPatterns = folders.map((folder) => ({
    id: folder.id,
    pattern: folderPathPattern(folder.path),
  }));
  const matched = new Set<string>();
  for (const text of texts) {
    if (aliasPattern !== null) {
      for (const [name] of text.matchAll(aliasPattern)) {
        const folder = byAlias.get(workspaceAlias(name));
        if (folder) matched.add(folder.id);
      }
    }
    for (const { id, pattern } of pathPatterns) {
      if (!matched.has(id) && pattern.test(text)) matched.add(id);
    }
  }
  return folders.filter((folder) => matched.has(folder.id));
}

function* listUserMessages(deps: Pick<AppDeps, "db">, threadId: string) {
  let afterSequence: number | undefined;
  while (true) {
    const rows = listStoredEventRows(deps.db, {
      threadId,
      afterSequence,
      types: ["client/turn/requested"],
      limit: EVENT_PAGE_SIZE,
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
    if (rows.length < EVENT_PAGE_SIZE) return;
    afterSequence = rows.at(-1)?.sequence;
  }
}

function toolArgumentPaths(args: Record<string, unknown> | undefined) {
  if (args === undefined) return [];
  return TOOL_PATH_ARGUMENT_KEYS.flatMap((key) => {
    const value = args[key];
    return typeof value === "string" ? [value] : [];
  });
}

export function itemContextTexts(item: ThreadEventItem): string[] {
  switch (item.type) {
    case "agentMessage":
      return [item.text];
    case "commandExecution":
      return [
        item.cwd,
        item.command,
        ...(item.aggregatedOutput ? [item.aggregatedOutput] : []),
      ];
    case "fileChange":
      return item.changes.flatMap((change) =>
        change.movePath === undefined
          ? [change.path]
          : [change.path, change.movePath],
      );
    case "fileRead":
    case "imageView":
      return [item.path];
    case "search":
      return item.path === undefined ? [] : [item.path];
    case "toolCall":
      return [
        ...toolArgumentPaths(item.arguments),
        ...(item.result === undefined
          ? []
          : [JSON.stringify(item.result) ?? ""]),
      ];
    default:
      return [];
  }
}

function* listAgentContextTexts(deps: Pick<AppDeps, "db">, threadId: string) {
  for (const itemKind of CONTEXT_ITEM_KINDS) {
    let afterSequence: number | undefined;
    while (true) {
      const rows = listCompletedItemEventRows(deps.db, {
        threadId,
        itemKind,
        afterSequence,
        limit: EVENT_PAGE_SIZE,
      });
      for (const row of rows) {
        const event = parseStoredEvent(row);
        if (event.type === "item/completed") {
          yield* itemContextTexts(event.item);
        }
      }
      if (rows.length < EVENT_PAGE_SIZE) break;
      afterSequence = rows.at(-1)?.sequence;
    }
  }
}

function* listThreadContextTexts(deps: Pick<AppDeps, "db">, threadId: string) {
  yield* listUserMessages(deps, threadId);
  yield* listAgentContextTexts(deps, threadId);
}

async function listWorkspaceFolderCandidates(
  deps: WorkSessionDeps,
  hostId: string,
): Promise<ThreadWorkspaceFolder[]> {
  const checkouts = listPublicProjectWorkspacesOnHost(deps.db, hostId);
  const worktreesByCheckout = await Promise.all(
    checkouts.map((checkout) =>
      listProjectWorktrees(deps, { hostId, sourcePath: checkout.path }),
    ),
  );
  return checkouts.flatMap((checkout, index) => [
    {
      ...checkout,
      id: checkout.path,
      kind: "checkout" as const,
      branchName: null,
    },
    ...(worktreesByCheckout[index] ?? []).map((worktree) => ({
      id: worktree.path,
      kind: "worktree" as const,
      projectId: checkout.projectId,
      name: checkout.name,
      path: worktree.path,
      hostId,
      branchName: worktree.branchName,
    })),
  ]);
}

export async function listThreadWorkspaceFolders(
  deps: WorkSessionDeps,
  threadId: string,
  input: readonly PromptInput[] = [],
): Promise<ThreadWorkspaceFolder[]> {
  const thread = requirePublicThread(deps.db, threadId);
  const hostId = threadTargetHostId(deps, thread);
  if (hostId === null) return [];

  const workspacePath = thread.environmentId
    ? getEnvironment(deps.db, thread.environmentId)?.path
    : null;
  const folders = (await listWorkspaceFolderCandidates(deps, hostId)).filter(
    (folder) =>
      !workspacePath || !areHostPathsEqual(workspacePath, folder.path),
  );
  if (folders.length === 0) return [];

  return matchWorkspaceFolders(folders, [
    ...listThreadContextTexts(deps, threadId),
    ...input.flatMap((part) => (part.type === "text" ? [part.text] : [])),
  ]);
}
