import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  runGit,
  type RunGitOptions,
} from "pult-environment-provider-host/workspace-git";
import { withCheckoutMutationLock } from "./checkout-mutation-lock.js";

const TURN_FILES_REF_ROOT = "refs/pult/turn-files";
const MAX_UNTRACKED_FILE_BYTES = 10 * 1024 * 1024;
const BINARY_PROBE_BYTES = 8_000;
const GIT_OUTPUT_LIMIT_BYTES = 256 * 1024 * 1024;
const CARRIAGE_RETURN = 13;
const MODE_ABSENT = "000000";
const MODE_EXECUTABLE = "100755";
const MODE_GITLINK = "160000";
const MODE_SYMLINK = "120000";
const CONVERSION_ATTRIBUTES = [
  "filter",
  "text",
  "eol",
  "ident",
  "working-tree-encoding",
];
const SNAPSHOT_IDENTITY = {
  GIT_AUTHOR_NAME: "Pult",
  GIT_AUTHOR_EMAIL: "pult@localhost",
  GIT_COMMITTER_NAME: "Pult",
  GIT_COMMITTER_EMAIL: "pult@localhost",
};

export type TurnFilesSkipReason =
  "contested" | "conversion" | "blocked" | "too_large";

export interface TurnFilesStep {
  before: string;
  after: string;
}

export interface TurnFilesSkippedPath {
  path: string;
  reason: TurnFilesSkipReason;
}

export interface RestoreTurnFilesResult {
  restored: string[];
  skipped: TurnFilesSkippedPath[];
  before: string | null;
  after: string | null;
}

export class TurnFilesError extends Error {
  constructor(
    readonly code: "not_git_repository" | "snapshot_unavailable",
    message: string,
  ) {
    super(message);
    this.name = "TurnFilesError";
  }
}

interface LargeFile {
  path: string;
  size: number;
  mtimeMs: number;
}

interface SnapshotNotes {
  converted: string[];
  tooLarge: LargeFile[];
}

interface TreeEntry {
  mode: string;
  sha: string;
}

interface EntryChange {
  from: TreeEntry;
  to: TreeEntry;
}

interface ConversionRules {
  autocrlf: string;
  coreEol: string;
  attributes: Map<string, Map<string, string>>;
}

interface PlannedChange extends EntryChange {
  path: string;
}

const INDEX_SIZE_PATTERN =
  /([^\0]*)\0 {2}ctime: .*\n {2}mtime: .*\n {2}dev: .*\n {2}uid: .*\n {2}size: (\d+)\tflags: .*\n/gu;
const ABSENT: TreeEntry = { mode: MODE_ABSENT, sha: "" };

function sameEntry(left: TreeEntry, right: TreeEntry): boolean {
  return (
    left.mode === right.mode &&
    (left.mode === MODE_ABSENT || left.sha === right.sha)
  );
}

function splitNul(output: string): string[] {
  return output.split("\0").filter((value) => value.length > 0);
}

function isMissingPathError(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}

async function lstatOrNull(target: string) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if (isMissingPathError(error)) return null;
    throw error;
  }
}

async function git(args: string[], options: RunGitOptions): Promise<string> {
  const result = await runGit(args, {
    maxBufferBytes: GIT_OUTPUT_LIMIT_BYTES,
    ...options,
  });
  return result.stdout;
}

async function readBlob(
  cwd: string,
  sha: string,
  signal?: AbortSignal,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  await runGit(["cat-file", "blob", sha], {
    cwd,
    signal,
    onStdout(chunk) {
      chunks.push(chunk);
      return false;
    },
  });
  return Buffer.concat(chunks);
}

async function isInsideWorkTree(cwd: string): Promise<boolean> {
  const result = await runGit(["rev-parse", "--is-inside-work-tree"], {
    cwd,
    allowFailure: true,
  });
  return result.exitCode === 0 && result.stdout.trim() === "true";
}

async function readConversionRules(
  cwd: string,
  paths: readonly string[],
  signal?: AbortSignal,
): Promise<ConversionRules> {
  const readConfig = async (key: string) =>
    (
      await runGit(["config", "--get", key], {
        cwd,
        signal,
        allowFailure: true,
      })
    ).stdout
      .trim()
      .toLowerCase();
  const attributes = new Map<string, Map<string, string>>();
  const [autocrlf, coreEol, output] = await Promise.all([
    readConfig("core.autocrlf"),
    readConfig("core.eol"),
    paths.length === 0
      ? ""
      : git(["check-attr", "-z", "--stdin", ...CONVERSION_ATTRIBUTES], {
          cwd,
          signal,
          input: `${paths.join("\0")}\0`,
        }),
  ]);
  const fields = output.split("\0");
  for (let index = 0; index + 2 < fields.length; index += 3) {
    const [filePath = "", name = "", value = ""] = fields.slice(
      index,
      index + 3,
    );
    const known = attributes.get(filePath) ?? new Map<string, string>();
    known.set(name, value);
    attributes.set(filePath, known);
  }
  return { autocrlf, coreEol, attributes };
}

function isAttributeSet(value: string | undefined): value is string {
  return value !== undefined && value !== "unspecified" && value !== "unset";
}

function gitConvertsBytes(
  rules: ConversionRules,
  filePath: string,
  contents: readonly Buffer[],
): boolean {
  const attributes = rules.attributes.get(filePath);
  if (
    isAttributeSet(attributes?.get("filter")) ||
    isAttributeSet(attributes?.get("ident")) ||
    isAttributeSet(attributes?.get("working-tree-encoding"))
  ) {
    return true;
  }
  const text = attributes?.get("text");
  const eol = attributes?.get("eol");
  if (text === "unset") return false;
  const configured =
    rules.autocrlf === "true" ||
    rules.autocrlf === "yes" ||
    rules.autocrlf === "on" ||
    rules.autocrlf === "1" ||
    rules.autocrlf === "input";
  if (!isAttributeSet(text) && !isAttributeSet(eol) && !configured) {
    return false;
  }
  const alwaysText = text === "set" || (isAttributeSet(eol) && text !== "auto");
  const textContents = alwaysText
    ? contents
    : contents.filter(
        (content) => !content.subarray(0, BINARY_PROBE_BYTES).includes(0),
      );
  if (textContents.length === 0) return false;
  const writesCrlf = isAttributeSet(eol)
    ? eol === "crlf"
    : (configured && rules.autocrlf !== "input") || rules.coreEol === "crlf";
  return (
    writesCrlf ||
    textContents.some((content) => content.includes(CARRIAGE_RETURN))
  );
}

async function readWorkingBytes(target: string): Promise<Buffer | null> {
  const stats = await lstatOrNull(target);
  return stats?.isFile() ? await fs.readFile(target) : null;
}

async function listResizedPaths(args: {
  cwd: string;
  env: NodeJS.ProcessEnv;
  tree: string;
  signal?: AbortSignal;
}): Promise<string[]> {
  const { cwd, env, signal } = args;
  const [indexOutput, treeOutput] = await Promise.all([
    git(["ls-files", "--debug", "-z", "--", "."], { cwd, env, signal }),
    git(["ls-tree", "-r", "-l", "-z", args.tree], { cwd, signal }),
  ]);
  const blobSizes = new Map<string, number>();
  for (const entry of splitNul(treeOutput)) {
    const separator = entry.indexOf("\t");
    blobSizes.set(
      entry.slice(separator + 1),
      Number(entry.slice(0, separator).split(/\s+/u)[3]),
    );
  }
  const resized: string[] = [];
  for (const [, filePath = "", size = ""] of indexOutput.matchAll(
    INDEX_SIZE_PATTERN,
  )) {
    const blobSize = blobSizes.get(filePath);
    if (
      Number(size) > 0 &&
      blobSize !== undefined &&
      Number.isFinite(blobSize) &&
      blobSize !== Number(size)
    ) {
      resized.push(filePath);
    }
  }
  return resized;
}

async function listConvertedPaths(args: {
  cwd: string;
  dirty: readonly string[];
  resized: readonly string[];
  signal?: AbortSignal;
}): Promise<string[]> {
  const { cwd, signal } = args;
  const dirty = new Set(args.dirty);
  const paths = [...new Set([...dirty, ...args.resized])];
  if (paths.length === 0) return [];
  const rules = await readConversionRules(cwd, paths, signal);
  const converted: string[] = [];
  for (const filePath of paths) {
    if (!gitConvertsBytes(rules, filePath, [Buffer.from("\r")])) continue;
    if (
      !dirty.has(filePath) &&
      gitConvertsBytes(rules, filePath, [Buffer.from("\n")])
    ) {
      continue;
    }
    const content = await readWorkingBytes(path.join(cwd, filePath));
    if (content !== null && gitConvertsBytes(rules, filePath, [content])) {
      converted.push(filePath);
    }
  }
  return converted;
}

async function withSnapshotIndex<T>(
  cwd: string,
  signal: AbortSignal | undefined,
  work: (env: NodeJS.ProcessEnv) => Promise<T>,
): Promise<T> {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "pult-turn-files-"),
  );
  try {
    const indexPath = path.join(directory, "index");
    const realIndex = (
      await git(["rev-parse", "--git-path", "index"], { cwd, signal })
    ).replace(/\n$/u, "");
    try {
      const source = path.resolve(cwd, realIndex);
      const stats = await fs.stat(source);
      await fs.copyFile(source, indexPath);
      await fs.utimes(indexPath, stats.atime, stats.mtime);
    } catch (error) {
      if (!isMissingPathError(error)) throw error;
    }
    return await work({
      ...SNAPSHOT_IDENTITY,
      GIT_INDEX_FILE: indexPath,
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "core.splitIndex",
      GIT_CONFIG_VALUE_0: "false",
    });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

async function captureSnapshot(args: {
  cwd: string;
  ref: string | null;
  signal?: AbortSignal;
}): Promise<string> {
  const { cwd, signal } = args;
  return withSnapshotIndex(cwd, signal, async (env) => {
    const [changedOutput, untrackedOutput] = await Promise.all([
      git(
        [
          "diff-files",
          "-z",
          "--name-only",
          "--relative",
          "--ignore-submodules=all",
          "--",
          ".",
        ],
        { cwd, env, signal },
      ),
      git(["ls-files", "-z", "--others", "--exclude-standard", "--", "."], {
        cwd,
        env,
        signal,
      }),
    ]);
    const tooLarge: LargeFile[] = [];
    const untracked: string[] = [];
    for (const filePath of splitNul(untrackedOutput)) {
      if (filePath.endsWith("/")) continue;
      const stats = await lstatOrNull(path.join(cwd, filePath));
      if (stats === null) continue;
      if (stats.isFile() && stats.size > MAX_UNTRACKED_FILE_BYTES) {
        tooLarge.push({
          path: filePath,
          size: stats.size,
          mtimeMs: stats.mtimeMs,
        });
        continue;
      }
      untracked.push(filePath);
    }
    const dirty = [...new Set([...splitNul(changedOutput), ...untracked])];
    const gone: string[] = [];
    const present: string[] = [];
    for (const filePath of dirty) {
      const exists =
        (await hasRealParents(cwd, filePath)) &&
        (await lstatOrNull(path.join(cwd, filePath))) !== null;
      (exists ? present : gone).push(filePath);
    }
    for (const [flags, paths] of [
      [["--force-remove"], gone],
      [["--add", "--remove", "--replace"], present],
    ] as const) {
      if (paths.length === 0) continue;
      await git(["update-index", ...flags, "-z", "--stdin"], {
        cwd,
        env,
        signal,
        input: `${paths.join("\0")}\0`,
      });
    }
    const tree = (await git(["write-tree"], { cwd, env, signal })).trim();
    const notes: SnapshotNotes = {
      converted: await listConvertedPaths({
        cwd,
        dirty,
        resized: await listResizedPaths({ cwd, env, tree, signal }),
        signal,
      }),
      tooLarge,
    };
    const commit = (
      await git(["commit-tree", "--no-gpg-sign", tree, "-F", "-"], {
        cwd,
        env,
        signal,
        input: `${JSON.stringify(notes)}\n`,
      })
    ).trim();
    if (args.ref !== null) {
      await git(["update-ref", args.ref, commit], { cwd, signal });
    }
    return commit;
  });
}

function parseNotes(value: string): SnapshotNotes {
  const parsed: unknown = JSON.parse(value);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("converted" in parsed) ||
    !Array.isArray(parsed.converted) ||
    !("tooLarge" in parsed) ||
    !Array.isArray(parsed.tooLarge)
  ) {
    throw new Error("Invalid turn files snapshot");
  }
  return {
    converted: parsed.converted.filter((item) => typeof item === "string"),
    tooLarge: parsed.tooLarge.flatMap((item: unknown) =>
      typeof item === "object" &&
      item !== null &&
      "path" in item &&
      typeof item.path === "string" &&
      "size" in item &&
      typeof item.size === "number" &&
      "mtimeMs" in item &&
      typeof item.mtimeMs === "number"
        ? [{ path: item.path, size: item.size, mtimeMs: item.mtimeMs }]
        : [],
    ),
  };
}

async function readNotes(
  cwd: string,
  commit: string,
  signal?: AbortSignal,
): Promise<SnapshotNotes> {
  const raw = await git(["cat-file", "commit", commit], { cwd, signal });
  return parseNotes(raw.slice(raw.indexOf("\n\n") + 2));
}

function listChangedLargeFiles(
  before: SnapshotNotes,
  after: SnapshotNotes,
): string[] {
  const describe = (file: LargeFile) =>
    JSON.stringify([file.path, file.size, file.mtimeMs]);
  const known = new Set(before.tooLarge.map(describe));
  const remaining = new Set(after.tooLarge.map(describe));
  return [
    ...new Set([
      ...after.tooLarge
        .filter((file) => !known.has(describe(file)))
        .map((file) => file.path),
      ...before.tooLarge
        .filter((file) => !remaining.has(describe(file)))
        .map((file) => file.path),
    ]),
  ];
}

async function diffSnapshots(
  cwd: string,
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<Map<string, EntryChange>> {
  const changes = new Map<string, EntryChange>();
  if (from === to) return changes;
  const fields = splitNul(
    await git(
      [
        "diff-tree",
        "-r",
        "-z",
        "--raw",
        "--no-abbrev",
        "--no-renames",
        "--no-commit-id",
        "--relative",
        from,
        to,
      ],
      { cwd, signal },
    ),
  );
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const [fromMode = "", toMode = "", fromSha = "", toSha = ""] =
      fields[index]!.slice(1).split(" ");
    if (fromMode === MODE_GITLINK || toMode === MODE_GITLINK) continue;
    changes.set(fields[index + 1]!, {
      from:
        fromMode === MODE_ABSENT ? ABSENT : { mode: fromMode, sha: fromSha },
      to: toMode === MODE_ABSENT ? ABSENT : { mode: toMode, sha: toSha },
    });
  }
  return changes;
}

async function requireSnapshots(
  cwd: string,
  steps: readonly TurnFilesStep[],
): Promise<void> {
  for (const commit of new Set(
    steps.flatMap((step) => [step.before, step.after]),
  )) {
    const result = await runGit(["cat-file", "-e", `${commit}^{commit}`], {
      cwd,
      allowFailure: true,
    });
    if (result.exitCode !== 0) {
      throw new TurnFilesError(
        "snapshot_unavailable",
        "A file snapshot of this turn is no longer in the repository",
      );
    }
  }
}

function hashBlob(content: Buffer, objectFormat: string): string {
  return createHash(objectFormat)
    .update(`blob ${content.length}\0`)
    .update(content)
    .digest("hex");
}

async function readWorkingEntry(
  target: string,
  objectFormat: string,
): Promise<TreeEntry | null> {
  const stats = await lstatOrNull(target);
  if (stats === null) return ABSENT;
  if (stats.isSymbolicLink()) {
    return {
      mode: MODE_SYMLINK,
      sha: hashBlob(
        await fs.readlink(target, { encoding: "buffer" }),
        objectFormat,
      ),
    };
  }
  if (!stats.isFile()) return null;
  return {
    mode: (stats.mode & 0o100) === 0 ? "100644" : MODE_EXECUTABLE,
    sha: hashBlob(await fs.readFile(target), objectFormat),
  };
}

function isContainedPath(filePath: string): boolean {
  return (
    !path.isAbsolute(filePath) &&
    !filePath.includes("\uFFFD") &&
    filePath
      .split("/")
      .every(
        (part) =>
          part !== "" &&
          part !== "." &&
          part !== ".." &&
          part.toLowerCase() !== ".git",
      )
  );
}

async function hasRealParents(cwd: string, filePath: string): Promise<boolean> {
  let current = cwd;
  for (const part of filePath.split("/").slice(0, -1)) {
    current = path.join(current, part);
    const stats = await lstatOrNull(current);
    if (stats === null) return true;
    if (!stats.isDirectory()) return false;
  }
  return true;
}

async function isBlocked(
  cwd: string,
  change: PlannedChange,
  removals: ReadonlySet<string>,
): Promise<boolean> {
  if (!isContainedPath(change.path)) return true;
  if (process.platform === "win32" && change.to.mode === MODE_SYMLINK) {
    return true;
  }
  const parts = change.path.split("/");
  for (let depth = 1; depth < parts.length; depth += 1) {
    const parent = parts.slice(0, depth).join("/");
    const stats = await lstatOrNull(path.join(cwd, parent));
    if (stats === null) break;
    if (!stats.isDirectory()) return !removals.has(parent);
  }
  const target = path.join(cwd, change.path);
  if (!(await lstatOrNull(target))?.isDirectory()) return false;
  if (change.to.mode === MODE_ABSENT) return true;
  const contents = await fs.readdir(target, {
    recursive: true,
    withFileTypes: true,
  });
  return contents.some((item) => {
    if (item.isDirectory()) return false;
    const relative = path
      .relative(cwd, path.join(item.parentPath, item.name))
      .split(path.sep)
      .join("/");
    return !removals.has(relative);
  });
}

async function removeEmptyDirectories(
  cwd: string,
  directory: string,
): Promise<void> {
  let current = directory;
  while (current !== cwd && current.startsWith(`${cwd}${path.sep}`)) {
    try {
      await fs.rmdir(current);
    } catch {
      return;
    }
    current = path.dirname(current);
  }
}

async function clearEmptyDirectory(target: string): Promise<boolean> {
  const stats = await lstatOrNull(target);
  if (!stats?.isDirectory()) return true;
  for (const item of await fs.readdir(target, { withFileTypes: true })) {
    if (
      !item.isDirectory() ||
      !(await clearEmptyDirectory(path.join(target, item.name)))
    ) {
      return false;
    }
  }
  try {
    await fs.rmdir(target);
    return true;
  } catch {
    return false;
  }
}

async function writeEntry(args: {
  cwd: string;
  change: PlannedChange;
  content: Buffer | null;
  objectFormat: string;
}): Promise<"written" | "contested" | "blocked"> {
  const { change, content, cwd } = args;
  const target = path.join(cwd, change.path);
  if (!(await hasRealParents(cwd, change.path))) return "blocked";
  if (
    change.from.mode === MODE_ABSENT &&
    !(await clearEmptyDirectory(target))
  ) {
    return "blocked";
  }
  const current = await readWorkingEntry(target, args.objectFormat);
  if (current === null || !sameEntry(current, change.from)) return "contested";
  if (content === null) {
    await fs.rm(target);
    await removeEmptyDirectories(cwd, path.dirname(target));
    return "written";
  }
  const parent = path.dirname(target);
  await fs.mkdir(parent, { recursive: true });
  const temporary = path.join(parent, `.pult-restore-${randomUUID()}`);
  try {
    if (change.to.mode === MODE_SYMLINK) {
      await fs.symlink(content, temporary);
    } else {
      await fs.writeFile(temporary, content, { flag: "wx" });
      const previous = await lstatOrNull(target);
      const base =
        previous?.isFile() === true
          ? previous.mode
          : (await fs.lstat(temporary)).mode;
      const readable = base & 0o666;
      await fs.chmod(
        temporary,
        change.to.mode === MODE_EXECUTABLE
          ? readable | ((readable & 0o444) >> 2)
          : readable,
      );
    }
    if (
      !(await hasRealParents(cwd, change.path)) ||
      (await fs.realpath(parent)) !== parent
    ) {
      return "blocked";
    }
    const latest = await readWorkingEntry(target, args.objectFormat);
    if (latest === null || !sameEntry(latest, change.from)) return "contested";
    await fs.rename(temporary, target);
    return "written";
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function planRestore(args: {
  cwd: string;
  steps: readonly TurnFilesStep[];
  overlapping: readonly TurnFilesStep[];
  current: string;
  signal?: AbortSignal;
}): Promise<{ changes: PlannedChange[]; skipped: TurnFilesSkippedPath[] }> {
  const { current, cwd, signal, steps } = args;
  const first = steps[0]!;
  const candidates = new Set<string>();
  const contested = new Set<string>();
  const largeFiles = new Set<string>();
  const converted = new Set<string>();
  const notes = new Map<string, Promise<SnapshotNotes>>();
  const notesOf = (commit: string) => {
    const known = notes.get(commit) ?? readNotes(cwd, commit, signal);
    notes.set(commit, known);
    return known;
  };
  for (const [index, step] of steps.entries()) {
    for (const filePath of (
      await diffSnapshots(cwd, step.before, step.after, signal)
    ).keys()) {
      candidates.add(filePath);
    }
    const next = steps[index + 1]?.before ?? current;
    for (const filePath of (
      await diffSnapshots(cwd, step.after, next, signal)
    ).keys()) {
      contested.add(filePath);
    }
    const [before, after] = await Promise.all([
      notesOf(step.before),
      notesOf(step.after),
    ]);
    for (const filePath of listChangedLargeFiles(before, after)) {
      largeFiles.add(filePath);
    }
    for (const filePath of [...before.converted, ...after.converted]) {
      converted.add(filePath);
    }
  }
  for (const step of args.overlapping) {
    for (const filePath of (
      await diffSnapshots(cwd, step.before, step.after, signal)
    ).keys()) {
      contested.add(filePath);
    }
  }
  const toTarget = await diffSnapshots(cwd, current, first.before, signal);
  const skipped: TurnFilesSkippedPath[] = [];
  const changes: PlannedChange[] = [];
  const rules = await readConversionRules(cwd, [...candidates], signal);
  for (const filePath of [...candidates].sort()) {
    if (largeFiles.has(filePath)) continue;
    const change = toTarget.get(filePath);
    if (change === undefined) continue;
    if (contested.has(filePath)) {
      skipped.push({ path: filePath, reason: "contested" });
      continue;
    }
    if (!isContainedPath(filePath)) {
      skipped.push({ path: filePath, reason: "blocked" });
      continue;
    }
    if (
      converted.has(filePath) ||
      (gitConvertsBytes(rules, filePath, [Buffer.from("\r")]) &&
        gitConvertsBytes(rules, filePath, [
          ...(await Promise.all(
            [change.from, change.to]
              .filter(
                (entry) =>
                  entry.mode !== MODE_ABSENT && entry.mode !== MODE_SYMLINK,
              )
              .map((entry) => readBlob(cwd, entry.sha, signal)),
          )),
          ...[await readWorkingBytes(path.join(cwd, filePath))].filter(
            (content) => content !== null,
          ),
        ]))
    ) {
      skipped.push({ path: filePath, reason: "conversion" });
      continue;
    }
    changes.push({ path: filePath, ...change });
  }
  for (const filePath of largeFiles) {
    skipped.push({ path: filePath, reason: "too_large" });
  }
  let allowed = changes;
  for (;;) {
    const removals = new Set(
      allowed
        .filter((change) => change.to.mode === MODE_ABSENT)
        .map((change) => change.path),
    );
    const kept: PlannedChange[] = [];
    for (const change of allowed) {
      if (await isBlocked(cwd, change, removals)) {
        skipped.push({ path: change.path, reason: "blocked" });
      } else {
        kept.push(change);
      }
    }
    if (kept.length === allowed.length) break;
    allowed = kept;
  }
  return {
    changes: allowed.sort(
      (left, right) =>
        Number(left.to.mode !== MODE_ABSENT) -
          Number(right.to.mode !== MODE_ABSENT) ||
        (left.path < right.path ? -1 : 1),
    ),
    skipped,
  };
}

async function applyChanges(args: {
  cwd: string;
  changes: readonly PlannedChange[];
  captureResult: () => Promise<string>;
  onWritten?: (filePath: string) => void | Promise<void>;
  signal?: AbortSignal;
}): Promise<{
  after: string;
  restored: string[];
  skipped: TurnFilesSkippedPath[];
}> {
  const { cwd, signal } = args;
  const formatResult = await runGit(["rev-parse", "--show-object-format"], {
    cwd,
    allowFailure: true,
  });
  const objectFormat =
    formatResult.stdout.trim() === "sha256" ? "sha256" : "sha1";
  const contentOf = (entry: TreeEntry) =>
    entry.mode === MODE_ABSENT ? null : readBlob(cwd, entry.sha);
  const written: PlannedChange[] = [];
  const skipped: TurnFilesSkippedPath[] = [];
  try {
    for (const change of args.changes) {
      signal?.throwIfAborted();
      const outcome = await writeEntry({
        cwd,
        change,
        content: await contentOf(change.to),
        objectFormat,
      });
      if (outcome === "written") {
        written.push(change);
        await args.onWritten?.(change.path);
      } else {
        skipped.push({ path: change.path, reason: outcome });
      }
    }
    signal?.throwIfAborted();
    return {
      after: await args.captureResult(),
      restored: written.map((change) => change.path).sort(),
      skipped,
    };
  } catch (error) {
    for (const change of written.reverse()) {
      await writeEntry({
        cwd,
        change: { path: change.path, from: change.to, to: change.from },
        content: await contentOf(change.from),
        objectFormat,
      }).catch(() => undefined);
    }
    throw error;
  }
}

export async function captureTurnFiles(args: {
  cwd: string;
  refName: string;
  signal?: AbortSignal;
}): Promise<{ commit: string } | null> {
  if (!(await isInsideWorkTree(args.cwd))) return null;
  return withCheckoutMutationLock(
    args.cwd,
    async () => ({
      commit: await captureSnapshot({
        cwd: args.cwd,
        ref: `${TURN_FILES_REF_ROOT}/${args.refName}`,
        signal: args.signal,
      }),
    }),
    args.signal,
  );
}

export async function listChangedTurnFiles(args: {
  cwd: string;
  before: string;
  after: string;
}): Promise<string[]> {
  const [changes, before, after] = await Promise.all([
    diffSnapshots(args.cwd, args.before, args.after),
    readNotes(args.cwd, args.before),
    readNotes(args.cwd, args.after),
  ]);
  return [
    ...new Set([...changes.keys(), ...listChangedLargeFiles(before, after)]),
  ].sort();
}

export async function restoreTurnFiles(args: {
  cwd: string;
  refPrefix: string;
  steps: readonly TurnFilesStep[];
  overlapping: readonly TurnFilesStep[];
  apply: boolean;
  assertIdle?: () => void | Promise<void>;
  onWritten?: (filePath: string) => void | Promise<void>;
  signal?: AbortSignal;
}): Promise<RestoreTurnFilesResult> {
  if (!(await isInsideWorkTree(args.cwd))) {
    throw new TurnFilesError(
      "not_git_repository",
      "The folder of this thread is not in a Git repository",
    );
  }
  if (args.steps.length === 0) {
    throw new TurnFilesError(
      "snapshot_unavailable",
      "This turn has no file snapshot",
    );
  }
  const cwd = await fs.realpath(args.cwd);
  const refRoot = `${TURN_FILES_REF_ROOT}/${args.refPrefix}`;
  return withCheckoutMutationLock(
    cwd,
    async () => {
      await args.assertIdle?.();
      await requireSnapshots(cwd, [...args.steps, ...args.overlapping]);
      const before = await captureSnapshot({
        cwd,
        ref: args.apply ? `${refRoot}-before` : null,
        signal: args.signal,
      });
      const plan = await planRestore({
        cwd,
        steps: args.steps,
        overlapping: args.overlapping,
        current: before,
        signal: args.signal,
      });
      if (!args.apply) {
        return {
          restored: plan.changes.map((change) => change.path).sort(),
          skipped: plan.skipped,
          before: null,
          after: null,
        };
      }
      await args.assertIdle?.();
      const applied = await applyChanges({
        cwd,
        changes: plan.changes,
        captureResult: () => captureSnapshot({ cwd, ref: `${refRoot}-after` }),
        onWritten: args.onWritten,
        signal: args.signal,
      });
      return {
        restored: applied.restored,
        skipped: [...plan.skipped, ...applied.skipped],
        before,
        after: applied.after,
      };
    },
    args.signal,
  );
}

export async function pruneTurnFiles(args: {
  cwd: string;
  olderThanMs: number;
  now: number;
}): Promise<number> {
  if (!(await isInsideWorkTree(args.cwd))) return 0;
  const cutoffSeconds = Math.floor((args.now - args.olderThanMs) / 1000);
  const expired = (
    await git(
      [
        "for-each-ref",
        "--format=%(creatordate:unix) %(refname)",
        `${TURN_FILES_REF_ROOT}/`,
      ],
      { cwd: args.cwd },
    )
  )
    .split("\n")
    .flatMap((line) => {
      const separator = line.indexOf(" ");
      return separator > 0 && Number(line.slice(0, separator)) < cutoffSeconds
        ? [line.slice(separator + 1)]
        : [];
    });
  if (expired.length > 0) {
    await git(["update-ref", "--stdin"], {
      cwd: args.cwd,
      input: expired.map((ref) => `delete ${ref}\n`).join(""),
    });
  }
  return expired.length;
}
