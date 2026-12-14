import { listCompletedItemEventRows } from "@pult/db";
import {
  getHostPathComparisonKey,
  getHostPathDirname,
  isAbsoluteHostPath,
  normalizeHostPath,
  resolveHostPath,
  type ThreadEventItem,
  type ThreadEventItemType,
} from "@pult/domain";
import type { ThreadTouchedPath } from "@pult/server-contract";
import type { AppDeps } from "../../types.js";
import { requirePublicThread } from "../lib/entity-lookup.js";
import { parseStoredEvent } from "./thread-data.js";

const EVENT_PAGE_SIZE = 100;
const MAX_TOUCHED_PATHS = 200;
const MAX_SHELL_NESTING = 3;

const TOUCHING_ITEM_KINDS = [
  "commandExecution",
  "fileChange",
  "fileRead",
  "search",
  "imageView",
  "toolCall",
] as const satisfies readonly ThreadEventItemType[];

const TOOL_FILE_ARGUMENT_KEYS = ["file_path", "notebook_path"];
const TOOL_DIRECTORY_ARGUMENT_KEYS = ["cwd", "path"];

const SHELL_OPERATORS = new Set(["&&", "||", ";", "|", "&", "(", ")", "\n"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish"]);
const GIT_OPTIONS_WITH_VALUE = new Set([
  "-c",
  "--namespace",
  "--super-prefix",
  "--config-env",
  "--exec-path",
  "--attr-source",
]);

type ShellToken = { kind: "word"; value: string } | { kind: "operator" };

export function tokenizeShell(command: string): ShellToken[] {
  const tokens: ShellToken[] = [];
  let word: string | null = null;
  let index = 0;
  const push = () => {
    if (word !== null) tokens.push({ kind: "word", value: word });
    word = null;
  };
  while (index < command.length) {
    const char = command[index]!;
    const pair = command.slice(index, index + 2);
    if (char === "'") {
      const end = command.indexOf("'", index + 1);
      const stop = end === -1 ? command.length : end;
      word = (word ?? "") + command.slice(index + 1, stop);
      index = stop + 1;
      continue;
    }
    if (char === '"') {
      let value = "";
      index += 1;
      while (index < command.length && command[index] !== '"') {
        if (command[index] === "\\" && index + 1 < command.length) {
          value += command[index + 1];
          index += 2;
          continue;
        }
        value += command[index];
        index += 1;
      }
      word = (word ?? "") + value;
      index += 1;
      continue;
    }
    if (char === "\\" && index + 1 < command.length) {
      if (command[index + 1] !== "\n") {
        word = (word ?? "") + command[index + 1];
      }
      index += 2;
      continue;
    }
    if (pair === "&&" || pair === "||") {
      push();
      tokens.push({ kind: "operator" });
      index += 2;
      continue;
    }
    if (SHELL_OPERATORS.has(char)) {
      push();
      tokens.push({ kind: "operator" });
      index += 1;
      continue;
    }
    if (char === " " || char === "\t" || char === "\r") {
      push();
      index += 1;
      continue;
    }
    word = (word ?? "") + char;
    index += 1;
  }
  push();
  return tokens;
}

function splitSegments(tokens: readonly ShellToken[]): string[][] {
  const segments: string[][] = [[]];
  for (const token of tokens) {
    if (token.kind === "operator") segments.push([]);
    else segments.at(-1)!.push(token.value);
  }
  return segments.filter((segment) => segment.length > 0);
}

function commandName(word: string): string {
  return word.slice(word.lastIndexOf("/") + 1);
}

function resolveDirectory(base: string | null, value: string): string | null {
  if (value.length === 0 || value.startsWith("~") || value.includes("$")) {
    return null;
  }
  if (isAbsoluteHostPath(value)) return normalizeHostPath(value);
  if (base === null) return null;
  return resolveHostPath({ rootPath: base, path: value });
}

function gitDirectories(args: readonly string[], cwd: string | null): string[] {
  const directories: string[] = [];
  let base = cwd;
  let index = 0;
  while (index < args.length) {
    const arg = args[index]!;
    if (!arg.startsWith("-")) break;
    if (arg === "-C") {
      const value = args[index + 1];
      if (value === undefined) break;
      const resolved = resolveDirectory(base, value);
      if (resolved !== null) {
        directories.push(resolved);
        base = resolved;
      }
      index += 2;
      continue;
    }
    if (arg.startsWith("--work-tree=") || arg.startsWith("--git-dir=")) {
      const resolved = resolveDirectory(base, arg.slice(arg.indexOf("=") + 1));
      if (resolved !== null) directories.push(resolved);
      index += 1;
      continue;
    }
    if (arg === "--work-tree" || arg === "--git-dir") {
      const value = args[index + 1];
      const resolved = value === undefined ? null : resolveDirectory(base, value);
      if (resolved !== null) directories.push(resolved);
      index += 2;
      continue;
    }
    index += GIT_OPTIONS_WITH_VALUE.has(arg) ? 2 : 1;
  }
  return directories;
}

function shellScript(args: readonly string[]): string | null {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (!arg.startsWith("-")) return null;
    if (arg.slice(1).includes("c")) return args[index + 1] ?? null;
  }
  return null;
}

export function commandDirectories(
  command: string,
  cwd: string | null,
  depth = 0,
): string[] {
  const directories: string[] = [];
  let current = cwd;
  for (const segment of splitSegments(tokenizeShell(command))) {
    let start = 0;
    while (start < segment.length && /^[A-Za-z_][A-Za-z0-9_]*=/u.test(segment[start]!)) {
      start += 1;
    }
    const words = segment.slice(start);
    const name = words[0] === undefined ? null : commandName(words[0]);
    const args = words.slice(1);
    if (name === "cd" || name === "pushd") {
      const target = args.find((arg) => !arg.startsWith("-"));
      const resolved =
        target === undefined ? null : resolveDirectory(current, target);
      if (resolved !== null) {
        directories.push(resolved);
        current = resolved;
      }
      continue;
    }
    if (name === "git") {
      directories.push(...gitDirectories(args, current));
      continue;
    }
    if (name !== null && SHELLS.has(name) && depth < MAX_SHELL_NESTING) {
      const script = shellScript(args);
      if (script !== null) {
        directories.push(...commandDirectories(script, current, depth + 1));
      }
    }
  }
  return directories;
}

function fileDirectory(path: string): string | null {
  if (!isAbsoluteHostPath(path)) return null;
  const normalized = normalizeHostPath(path);
  return normalized === null ? null : getHostPathDirname(normalized);
}

export function changedDirectories(item: ThreadEventItem): string[] {
  if (item.type !== "fileChange" || item.status !== "completed") return [];
  return fileChangeDirectories(item);
}

function fileChangeDirectories(
  item: Extract<ThreadEventItem, { type: "fileChange" }>,
): string[] {
  return item.changes
    .flatMap(({ path, movePath }) => [
      fileDirectory(path),
      movePath === undefined ? null : fileDirectory(movePath),
    ])
    .filter((directory): directory is string => directory !== null);
}

function absoluteDirectory(path: string): string | null {
  return isAbsoluteHostPath(path) ? normalizeHostPath(path) : null;
}

function toolArgumentDirectories(
  args: Record<string, unknown> | undefined,
): string[] {
  if (args === undefined) return [];
  const directories: (string | null)[] = [];
  for (const key of TOOL_FILE_ARGUMENT_KEYS) {
    const value = args[key];
    if (typeof value === "string") directories.push(fileDirectory(value));
  }
  for (const key of TOOL_DIRECTORY_ARGUMENT_KEYS) {
    const value = args[key];
    if (typeof value === "string") directories.push(absoluteDirectory(value));
  }
  const command = args.command;
  if (typeof command === "string") {
    const cwd = typeof args.cwd === "string" ? absoluteDirectory(args.cwd) : null;
    directories.push(...commandDirectories(command, cwd));
  }
  return directories.filter((path): path is string => path !== null);
}

export function itemTouchedDirectories(item: ThreadEventItem): string[] {
  const directories: (string | null)[] = [];
  switch (item.type) {
    case "commandExecution": {
      const cwd = absoluteDirectory(item.cwd);
      directories.push(cwd, ...commandDirectories(item.command, cwd));
      break;
    }
    case "fileChange":
      return fileChangeDirectories(item);
    case "fileRead":
    case "imageView":
      directories.push(fileDirectory(item.path));
      break;
    case "search":
      if (item.path !== undefined) directories.push(absoluteDirectory(item.path));
      break;
    case "toolCall":
      directories.push(...toolArgumentDirectories(item.arguments));
      break;
    default:
      break;
  }
  return directories.filter((path): path is string => path !== null);
}

export function listThreadTouchedPaths(
  deps: Pick<AppDeps, "db">,
  threadId: string,
  activity: "all" | "changed",
): ThreadTouchedPath[] {
  requirePublicThread(deps.db, threadId);
  const touched = new Map<string, ThreadTouchedPath>();
  const kinds =
    activity === "changed" ? (["fileChange"] as const) : TOUCHING_ITEM_KINDS;
  for (const itemKind of kinds) {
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
        if (event.type !== "item/completed") continue;
        const directories =
          activity === "changed"
            ? changedDirectories(event.item)
            : itemTouchedDirectories(event.item);
        for (const path of directories) {
          const key = getHostPathComparisonKey(path) ?? path;
          const known = touched.get(key);
          if (known === undefined || known.lastTouchedAt < row.createdAt) {
            touched.set(key, { path, lastTouchedAt: row.createdAt });
          }
        }
      }
      if (rows.length < EVENT_PAGE_SIZE) break;
      afterSequence = rows.at(-1)?.sequence;
    }
  }
  return [...touched.values()]
    .sort(
      (left, right) =>
        right.lastTouchedAt - left.lastTouchedAt ||
        left.path.localeCompare(right.path),
    )
    .slice(0, MAX_TOUCHED_PATHS);
}
