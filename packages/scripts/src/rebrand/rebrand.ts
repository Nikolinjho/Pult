import { execFile } from "node:child_process";
import { lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { findAliasCollapses } from "./alias-collapse.js";
import exceptionsJson from "./exceptions.json" with { type: "json" };
import {
  computeRegions,
  fileSyntax,
  isJsxFile,
  regionAt,
  type RegionMap,
} from "./regions.js";
import {
  classifyIdentifierToken,
  classifyStandaloneToken,
  isIdentifierNeighborhood,
  LITERAL_RENAMES,
  PACKAGE_SCOPE_PATTERN,
  PACKAGE_SCOPE_REPLACEMENT,
  renameSpelling,
  type RegionKind,
  type TokenCasing,
  type TokenSpelling,
} from "./rename-map.js";

const execFileAsync = promisify(execFile);

export type PathMode = "skip" | "package-names-only" | "keep-path";

export interface Leftover {
  readonly file: string;
  readonly line: number;
  readonly token: string;
  readonly reason: string;
}

export interface ApplyRebrandResult {
  readonly renamedPaths: number;
  readonly editedFiles: number;
  readonly casingReview: readonly Leftover[];
}

interface CompiledGlob {
  readonly source: string;
  readonly matchers: readonly RegExp[];
}

interface PathException {
  readonly glob: CompiledGlob;
  readonly mode: PathMode;
  readonly category: string;
  readonly reason: string;
}

interface TokenException {
  readonly pattern: RegExp;
  readonly files: CompiledGlob | null;
  readonly reason: string;
}

export interface RebrandRules {
  readonly pathExceptions: readonly PathException[];
  readonly tokenExceptions: readonly TokenException[];
  readonly protectedWords: ReadonlySet<string>;
}

export interface TokenChange {
  readonly line: number;
  readonly token: string;
  readonly spelling: TokenSpelling;
  readonly replacement: string;
  readonly casing: TokenCasing;
  readonly context: string;
  readonly renamedContext: string;
}

export interface RebrandTextResult {
  readonly text: string;
  readonly changes: readonly TokenChange[];
}

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
  readonly token: TokenChangeDraft | null;
}

interface TokenChangeDraft {
  readonly spelling: TokenSpelling;
  readonly casing: TokenCasing;
}

interface ExceptionsFile {
  readonly paths: ReadonlyArray<{
    glob: string;
    mode: PathMode;
    category: string;
    reason: string;
  }>;
  readonly tokens: ReadonlyArray<{
    pattern: string;
    flags?: string;
    files?: string;
    reason: string;
  }>;
  readonly sdkPublicExports: {
    packageJson: string;
    excludeSubpathPrefixes: readonly string[];
    reason: string;
  };
  readonly dbSchema: { files: readonly string[]; reason: string };
}

const PATH_MODES: readonly PathMode[] = [
  "skip",
  "package-names-only",
  "keep-path",
];

function isPathMode(value: string): value is PathMode {
  return PATH_MODES.some((mode) => mode === value);
}

const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "icns",
  "bmp",
  "tiff",
  "avif",
  "mp4",
  "mov",
  "webm",
  "mp3",
  "wav",
  "ogg",
  "tgz",
  "gz",
  "zip",
  "tar",
  "pdf",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "sqlite",
  "db",
  "wasm",
  "node",
  "car",
]);

const TOKEN_PROBE = /bb/giu;
const HUMP = /[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+/gu;
const HEX_RUN = /^[0-9a-fA-F]+$/u;
const OPAQUE_SPAN_CHAR = /[A-Za-z0-9+/=_-]/u;
const WORD_CHAR = /[A-Za-z0-9_$]/u;
const ALNUM = /[A-Za-z0-9]/u;
const CONTEXT_CHAR = /[A-Za-z0-9_$@./:-]/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, where: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`exceptions.json: ${where} must be a non-empty string`);
  }
  return value;
}

function parseExceptionsFile(value: unknown): ExceptionsFile {
  if (!isRecord(value)) {
    throw new Error("exceptions.json: top level must be an object");
  }
  const { paths, tokens, sdkPublicExports, dbSchema } = value;
  if (!Array.isArray(paths) || !Array.isArray(tokens)) {
    throw new Error("exceptions.json: paths and tokens must be arrays");
  }
  if (!isRecord(sdkPublicExports) || !isRecord(dbSchema)) {
    throw new Error(
      "exceptions.json: sdkPublicExports and dbSchema are required",
    );
  }
  const parsedPaths = paths.map((entry: unknown, index) => {
    if (!isRecord(entry)) {
      throw new Error(`exceptions.json: paths[${index}] must be an object`);
    }
    const mode = requireString(entry.mode, `paths[${index}].mode`);
    if (!isPathMode(mode)) {
      throw new Error(
        `exceptions.json: paths[${index}].mode is unknown: ${mode}`,
      );
    }
    return {
      glob: requireString(entry.glob, `paths[${index}].glob`),
      mode,
      category: requireString(entry.category, `paths[${index}].category`),
      reason: requireString(entry.reason, `paths[${index}].reason`),
    };
  });
  const parsedTokens = tokens.map((entry: unknown, index) => {
    if (!isRecord(entry)) {
      throw new Error(`exceptions.json: tokens[${index}] must be an object`);
    }
    return {
      pattern: requireString(entry.pattern, `tokens[${index}].pattern`),
      ...(entry.flags === undefined
        ? {}
        : { flags: requireString(entry.flags, `tokens[${index}].flags`) }),
      ...(entry.files === undefined
        ? {}
        : { files: requireString(entry.files, `tokens[${index}].files`) }),
      reason: requireString(entry.reason, `tokens[${index}].reason`),
    };
  });
  const prefixes = sdkPublicExports.excludeSubpathPrefixes;
  const schemaFiles = dbSchema.files;
  if (!Array.isArray(prefixes) || !Array.isArray(schemaFiles)) {
    throw new Error(
      "exceptions.json: excludeSubpathPrefixes and dbSchema.files must be arrays",
    );
  }
  return {
    paths: parsedPaths,
    tokens: parsedTokens,
    sdkPublicExports: {
      packageJson: requireString(
        sdkPublicExports.packageJson,
        "sdkPublicExports.packageJson",
      ),
      excludeSubpathPrefixes: prefixes.map((prefix: unknown, index) =>
        requireString(
          prefix,
          `sdkPublicExports.excludeSubpathPrefixes[${index}]`,
        ),
      ),
      reason: requireString(sdkPublicExports.reason, "sdkPublicExports.reason"),
    },
    dbSchema: {
      files: schemaFiles.map((file: unknown, index) =>
        requireString(file, `dbSchema.files[${index}]`),
      ),
      reason: requireString(dbSchema.reason, "dbSchema.reason"),
    },
  };
}

function escapeRegex(text: string): string {
  return text.replace(/[.+^${}()|[\]\\]/gu, "\\$&");
}

function expandBraces(glob: string): string[] {
  const match = /\{([^{}]*)\}/u.exec(glob);
  if (match === null) {
    return [glob];
  }
  const head = glob.slice(0, match.index);
  const tail = glob.slice(match.index + match[0].length);
  return (match[1] ?? "")
    .split(",")
    .flatMap((option) => expandBraces(`${head}${option}${tail}`));
}

function globToRegExp(glob: string): RegExp {
  let source = "";
  let index = 0;
  while (index < glob.length) {
    if (glob.startsWith("**/", index)) {
      source += "(?:.*/)?";
      index += 3;
    } else if (glob.startsWith("/**", index) && index + 3 === glob.length) {
      source += "(?:/.*)?";
      index += 3;
    } else if (glob.startsWith("**", index)) {
      source += ".*";
      index += 2;
    } else if (glob[index] === "*") {
      source += "[^/]*";
      index += 1;
    } else if (glob[index] === "?") {
      source += "[^/]";
      index += 1;
    } else {
      source += escapeRegex(glob[index] ?? "");
      index += 1;
    }
  }
  return new RegExp(`^${source}$`, "u");
}

function compileGlob(glob: string): CompiledGlob {
  const forms = new Set([glob, renamePathString(glob)]);
  return {
    source: glob,
    matchers: [...forms].flatMap(expandBraces).map(globToRegExp),
  };
}

function globMatches(glob: CompiledGlob, path: string): boolean {
  return glob.matchers.some((matcher) => matcher.test(path));
}

function containsToken(word: string): boolean {
  for (const match of word.matchAll(/[A-Za-z0-9]+/gu)) {
    for (const hump of match[0].matchAll(HUMP)) {
      if (hump[0] === "bb" || hump[0] === "Bb" || hump[0] === "BB") {
        return true;
      }
    }
  }
  return false;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/^\s*\/\/.*$/gmu, "");
}

async function readTextIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function resolveRelativeModule(fromFile: string, specifier: string): string[] {
  const base = join(dirname(fromFile), specifier);
  const stem = base.replace(/\.(?:js|mjs|cjs|ts|tsx)$/u, "");
  return [
    `${stem}.ts`,
    `${stem}.tsx`,
    `${stem}.mts`,
    join(stem, "index.ts"),
    base,
  ];
}

async function collectExportNames(
  file: string,
  names: Set<string>,
  visited: Set<string>,
): Promise<void> {
  if (visited.has(file)) {
    return;
  }
  visited.add(file);
  const raw = await readTextIfExists(file);
  if (raw === null) {
    return;
  }
  const source = stripComments(raw);
  const declaration =
    /\bexport\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|const|let|var|class|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/gu;
  for (const match of source.matchAll(declaration)) {
    names.add(match[1] ?? "");
  }
  for (const match of source.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/gu)) {
    for (const part of (match[1] ?? "").split(",")) {
      const words = part
        .trim()
        .replace(/^type\s+/u, "")
        .split(/\s+as\s+/u);
      const exported = (words[1] ?? words[0] ?? "").trim();
      if (exported.length > 0) {
        names.add(exported);
      }
    }
  }
  for (const match of source.matchAll(
    /\bexport\s+\*\s+as\s+([A-Za-z_$][\w$]*)/gu,
  )) {
    names.add(match[1] ?? "");
  }
  for (const match of source.matchAll(
    /\bexport\s+(?:type\s+)?\*\s+from\s+["'](\.[^"']+)["']/gu,
  )) {
    for (const candidate of resolveRelativeModule(file, match[1] ?? "")) {
      if ((await readTextIfExists(candidate)) !== null) {
        await collectExportNames(candidate, names, visited);
        break;
      }
    }
  }
}

async function readSdkPublicExportNames(
  root: string,
  config: ExceptionsFile["sdkPublicExports"],
): Promise<Set<string>> {
  const packageJsonPath = join(root, config.packageJson);
  const raw = await readTextIfExists(packageJsonPath);
  const names = new Set<string>();
  if (raw === null) {
    return names;
  }
  const manifest: unknown = JSON.parse(raw);
  if (!isRecord(manifest) || !isRecord(manifest.exports)) {
    return names;
  }
  const visited = new Set<string>();
  for (const [subpath, target] of Object.entries(manifest.exports)) {
    if (
      config.excludeSubpathPrefixes.some((prefix) => subpath.startsWith(prefix))
    ) {
      continue;
    }
    if (!isRecord(target) || typeof target.source !== "string") {
      continue;
    }
    await collectExportNames(
      join(dirname(packageJsonPath), target.source),
      names,
      visited,
    );
  }
  return new Set([...names].filter(containsToken));
}

async function readDbSchemaIdentifiers(
  root: string,
  files: readonly string[],
): Promise<Set<string>> {
  const names = new Set<string>();
  const builder =
    /\b(?:sqliteTable|sqliteView|text|integer|real|blob|numeric|index|uniqueIndex|primaryKey|foreignKey|unique|check)\(\s*["'`]([^"'`]+)["'`]/gu;
  for (const file of files) {
    const source = await readTextIfExists(join(root, file));
    if (source === null) {
      continue;
    }
    for (const match of source.matchAll(builder)) {
      const name = match[1] ?? "";
      if (containsToken(name)) {
        names.add(name);
      }
    }
  }
  return names;
}

const exceptionsFile = parseExceptionsFile(exceptionsJson);

export async function loadRebrandRules(root: string): Promise<RebrandRules> {
  const [sdkNames, schemaNames] = await Promise.all([
    readSdkPublicExportNames(root, exceptionsFile.sdkPublicExports),
    readDbSchemaIdentifiers(root, exceptionsFile.dbSchema.files),
  ]);
  return {
    pathExceptions: exceptionsFile.paths.map((entry) => ({
      glob: compileGlob(entry.glob),
      mode: entry.mode,
      category: entry.category,
      reason: entry.reason,
    })),
    tokenExceptions: exceptionsFile.tokens.map((entry) => ({
      pattern: new RegExp(entry.pattern, `gu${entry.flags ?? ""}`),
      files: entry.files === undefined ? null : compileGlob(entry.files),
      reason: entry.reason,
    })),
    protectedWords: new Set([...sdkNames, ...schemaNames]),
  };
}

function isOpaqueRun(text: string, start: number, end: number): boolean {
  const run = text.slice(start, end);
  if (run.length > 2 && HEX_RUN.test(run) && /[0-9]/u.test(run)) {
    return true;
  }
  let spanStart = start;
  let spanEnd = end;
  while (spanStart > 0 && OPAQUE_SPAN_CHAR.test(text[spanStart - 1] ?? "")) {
    spanStart -= 1;
  }
  while (spanEnd < text.length && OPAQUE_SPAN_CHAR.test(text[spanEnd] ?? "")) {
    spanEnd += 1;
  }
  const span = text.slice(spanStart, spanEnd);
  if (
    span.length < 32 ||
    !/[0-9]/u.test(span) ||
    !/[A-Z]/u.test(span) ||
    !/[a-z]/u.test(span)
  ) {
    return false;
  }
  const humps = span.match(HUMP)?.length ?? 0;
  return span.length / Math.max(humps, 1) < 3;
}

function expandRun(
  text: string,
  index: number,
  pattern: RegExp,
): [number, number] {
  let start = index;
  let end = index;
  while (start > 0 && pattern.test(text[start - 1] ?? "")) {
    start -= 1;
  }
  while (end < text.length && pattern.test(text[end] ?? "")) {
    end += 1;
  }
  return [start, end];
}

function overlaps(
  ranges: ReadonlyArray<readonly [number, number]>,
  start: number,
  end: number,
): boolean {
  return ranges.some(
    ([rangeStart, rangeEnd]) => start < rangeEnd && end > rangeStart,
  );
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (
    let index = text.indexOf("\n");
    index !== -1;
    index = text.indexOf("\n", index + 1)
  ) {
    starts.push(index + 1);
  }
  return starts;
}

function lineOf(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((starts[middle] ?? 0) <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low + 1;
}

function contextAround(
  text: string,
  start: number,
  end: number,
): [number, number] {
  let [contextStart, contextEnd] = expandRun(text, start, CONTEXT_CHAR);
  contextEnd = Math.max(contextEnd, end);
  while (contextEnd > end && /[.:/-]/u.test(text[contextEnd - 1] ?? "")) {
    contextEnd -= 1;
  }
  while (
    contextStart < start &&
    /[.:]/u.test(text[contextStart] ?? "") &&
    !/[A-Za-z]/u.test(text[contextStart + 1] ?? "")
  ) {
    contextStart += 1;
  }
  return [contextStart, contextEnd];
}

interface RewriteOptions {
  readonly file: string;
  readonly rules: RebrandRules;
  readonly mode: "full" | "package-names-only";
  readonly forcedRegion: RegionKind | null;
}

function collectProtectedRanges(
  text: string,
  options: RewriteOptions,
): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const exception of options.rules.tokenExceptions) {
    if (
      exception.files !== null &&
      !globMatches(exception.files, options.file)
    ) {
      continue;
    }
    for (const match of text.matchAll(exception.pattern)) {
      ranges.push([match.index, match.index + match[0].length]);
    }
  }
  if (options.rules.protectedWords.size > 0) {
    for (const match of text.matchAll(TOKEN_PROBE)) {
      const [start, end] = expandRun(text, match.index, WORD_CHAR);
      if (options.rules.protectedWords.has(text.slice(start, end))) {
        ranges.push([start, end]);
      }
    }
  }
  return ranges;
}

function collectEdits(text: string, options: RewriteOptions): Edit[] {
  const protectedRanges = collectProtectedRanges(text, options);
  const edits: Edit[] = [];
  const taken: Array<[number, number]> = [...protectedRanges];
  const literalPatterns = [
    ...LITERAL_RENAMES,
    ...(options.mode === "package-names-only"
      ? [
          {
            pattern: PACKAGE_SCOPE_PATTERN,
            replace: () => PACKAGE_SCOPE_REPLACEMENT,
          },
        ]
      : []),
  ];
  for (const literal of literalPatterns) {
    for (const match of text.matchAll(literal.pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (overlaps(taken, start, end)) {
        continue;
      }
      edits.push({
        start,
        end,
        replacement: literal.replace(
          match[0],
          ...match.slice(1).map((group) => group ?? ""),
        ),
        token: null,
      });
      taken.push([start, end]);
    }
  }
  if (options.mode === "package-names-only") {
    return edits;
  }
  let regions: RegionMap | null = null;
  const regionFor = (offset: number): RegionKind => {
    if (options.forcedRegion !== null) {
      return options.forcedRegion;
    }
    regions ??= computeRegions(options.file, text);
    return regionAt(regions, offset, text);
  };
  const jsx = isJsxFile(options.file);
  let lastRunEnd = -1;
  for (const probe of text.matchAll(TOKEN_PROBE)) {
    if (probe.index < lastRunEnd) {
      continue;
    }
    const [runStart, runEnd] = expandRun(text, probe.index, ALNUM);
    lastRunEnd = runEnd;
    if (
      overlaps(taken, runStart, runEnd) ||
      isOpaqueRun(text, runStart, runEnd)
    ) {
      continue;
    }
    const run = text.slice(runStart, runEnd);
    for (const hump of run.matchAll(HUMP)) {
      const spelling = hump[0];
      if (spelling !== "bb" && spelling !== "Bb" && spelling !== "BB") {
        continue;
      }
      const start = runStart + hump.index;
      const end = start + spelling.length;
      const region = regionFor(start);
      const input = { text, start, end, spelling, region, jsx } as const;
      const standalone =
        spelling.length === run.length &&
        !isIdentifierNeighborhood(text, start, end);
      const casing = standalone
        ? classifyStandaloneToken(input)
        : classifyIdentifierToken(input);
      edits.push({
        start,
        end,
        replacement: renameSpelling(spelling, casing),
        token: { spelling, casing },
      });
    }
  }
  return edits.sort((left, right) => left.start - right.start);
}

function applyEdits(text: string, edits: readonly Edit[]): string {
  let output = "";
  let cursor = 0;
  for (const edit of edits) {
    output += text.slice(cursor, edit.start) + edit.replacement;
    cursor = edit.end;
  }
  return output + text.slice(cursor);
}

interface DetailedRewrite {
  readonly result: RebrandTextResult;
  readonly edits: readonly Edit[];
}

function rewrite(text: string, options: RewriteOptions): RebrandTextResult {
  return rewriteDetailed(text, options).result;
}

function rewriteDetailed(
  text: string,
  options: RewriteOptions,
): DetailedRewrite {
  if (!/bb/iu.test(text)) {
    return { result: { text, changes: [] }, edits: [] };
  }
  const edits = collectEdits(text, options);
  if (edits.length === 0) {
    return { result: { text, changes: [] }, edits };
  }
  const starts = lineStarts(text);
  const changes = edits.map((edit): TokenChange => {
    const [contextStart, contextEnd] = contextAround(
      text,
      edit.start,
      edit.end,
    );
    const context = text.slice(contextStart, contextEnd);
    const renamedContext = applyEdits(
      context,
      edits
        .filter(
          (other) => other.start >= contextStart && other.end <= contextEnd,
        )
        .map((other) => ({
          ...other,
          start: other.start - contextStart,
          end: other.end - contextStart,
        })),
    );
    return {
      line: lineOf(starts, edit.start),
      token: text.slice(edit.start, edit.end),
      spelling: edit.token?.spelling ?? "bb",
      replacement: edit.replacement,
      casing: edit.token?.casing ?? "code",
      context,
      renamedContext,
    };
  });
  return { result: { text: applyEdits(text, edits), changes }, edits };
}

function rewriteRange(
  text: string,
  edits: readonly Edit[],
  start: number,
  end: number,
): string {
  return applyEdits(
    text.slice(start, end),
    edits
      .filter((edit) => edit.start >= start && edit.end <= end)
      .map((edit) => ({
        ...edit,
        start: edit.start - start,
        end: edit.end - start,
      })),
  );
}

export function rebrandText(
  text: string,
  options: {
    file: string;
    rules: RebrandRules;
    mode?: "full" | "package-names-only";
  },
): RebrandTextResult {
  return rewrite(text, {
    file: options.file,
    rules: options.rules,
    mode: options.mode ?? "full",
    forcedRegion: null,
  });
}

const PATH_RULES: RebrandRules = {
  pathExceptions: [],
  tokenExceptions: exceptionsFile.tokens
    .filter((entry) => entry.files === undefined)
    .map((entry) => ({
      pattern: new RegExp(entry.pattern, `gu${entry.flags ?? ""}`),
      files: null,
      reason: entry.reason,
    })),
  protectedWords: new Set(),
};

function renamePathString(
  path: string,
  rules: RebrandRules = PATH_RULES,
): string {
  return rewrite(path, {
    file: path,
    rules,
    mode: "full",
    forcedRegion: "code",
  }).text;
}

function pathModeFor(rules: RebrandRules, path: string): PathMode | null {
  let strongest: PathMode | null = null;
  for (const exception of rules.pathExceptions) {
    if (!globMatches(exception.glob, path)) {
      continue;
    }
    if (exception.mode === "skip") {
      return "skip";
    }
    if (exception.mode === "package-names-only" || strongest === null) {
      strongest = exception.mode;
    }
  }
  return strongest;
}

async function listFiles(root: string): Promise<string[]> {
  const { stdout } = await execFileAsync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: root, maxBuffer: 256 * 1024 * 1024 },
  );
  const files = new Set(stdout.split("\0").filter((file) => file.length > 0));
  const existing: string[] = [];
  for (const file of [...files].sort()) {
    try {
      const stats = await lstat(join(root, file));
      if (stats.isFile() || stats.isSymbolicLink()) {
        existing.push(file);
      }
    } catch (error) {
      if (!isRecord(error) || error.code !== "ENOENT") {
        throw error;
      }
    }
  }
  return existing;
}

interface PathRename {
  readonly from: string;
  readonly to: string;
  readonly depth: number;
}

interface PathPlan {
  readonly renames: readonly PathRename[];
  readonly finalPathOf: (path: string) => string;
  readonly problems: readonly string[];
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function planPathRenames(
  root: string,
  files: readonly string[],
  rules: RebrandRules,
): Promise<PathPlan> {
  const entries = new Set<string>();
  for (const file of files) {
    const segments = file.split("/");
    for (let depth = 1; depth <= segments.length; depth += 1) {
      entries.add(segments.slice(0, depth).join("/"));
    }
  }
  const newBaseOf = new Map<string, string>();
  for (const entry of entries) {
    if (pathModeFor(rules, entry) !== null) {
      continue;
    }
    const base = entry.slice(entry.lastIndexOf("/") + 1);
    const renamed = renamePathString(base);
    if (renamed !== base) {
      newBaseOf.set(entry, renamed);
    }
  }
  const finalPathOf = (path: string): string => {
    const segments = path.split("/");
    return segments
      .map(
        (segment, index) =>
          newBaseOf.get(segments.slice(0, index + 1).join("/")) ?? segment,
      )
      .join("/");
  };
  const renames: PathRename[] = [...newBaseOf.entries()].map(([from, base]) => {
    const parent = from.includes("/")
      ? from.slice(0, from.lastIndexOf("/"))
      : "";
    return {
      from,
      to: parent === "" ? base : `${parent}/${base}`,
      depth: from.split("/").length,
    };
  });
  renames.sort(
    (left, right) =>
      right.depth - left.depth || left.from.localeCompare(right.from),
  );
  const problems: string[] = [];
  for (const entry of renames) {
    if (entry.to.toLowerCase() === entry.from.toLowerCase()) {
      continue;
    }
    if (await pathExists(join(root, entry.to))) {
      problems.push(`${entry.from} -> ${entry.to}: target already exists`);
    }
  }
  const owners = new Map<string, string>();
  for (const file of files) {
    const target = finalPathOf(file).toLowerCase();
    const owner = owners.get(target);
    if (owner !== undefined && owner !== file) {
      problems.push(
        `${file} and ${owner} -> ${finalPathOf(file)}: paths collide after rename (case-insensitive)`,
      );
    } else {
      owners.set(target, file);
    }
  }
  return { renames, finalPathOf, problems };
}

async function performRename(root: string, entry: PathRename): Promise<void> {
  const from = join(root, entry.from);
  const to = join(root, entry.to);
  if (entry.from.toLowerCase() === entry.to.toLowerCase()) {
    const temporary = `${to}.rebrand-case-${process.pid}`;
    await rename(from, temporary);
    await rename(temporary, to);
    return;
  }
  await mkdir(dirname(to), { recursive: true });
  await rename(from, to);
}

function isBinaryPath(file: string): boolean {
  const name = file.slice(file.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot !== -1 && BINARY_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

async function readEditableText(path: string): Promise<string | null> {
  const stats = await lstat(path);
  if (!stats.isFile()) {
    return null;
  }
  const buffer = await readFile(path);
  if (buffer.subarray(0, 8000).includes(0)) {
    return null;
  }
  const text = buffer.toString("utf8");
  return Buffer.from(text, "utf8").equals(buffer) ? text : null;
}

interface FilePass {
  readonly original: string;
  readonly final: string;
  readonly text: string;
  readonly edits: readonly Edit[];
  readonly result: RebrandTextResult;
}

async function rewriteFiles(
  root: string,
  files: readonly string[],
  rules: RebrandRules,
  locate: (file: string) => string,
): Promise<FilePass[]> {
  const passes: FilePass[] = [];
  for (const file of files) {
    const mode = pathModeFor(rules, file);
    if (mode === "skip" || isBinaryPath(file)) {
      continue;
    }
    const final = locate(file);
    const text = await readEditableText(join(root, final));
    if (text === null) {
      continue;
    }
    const { result, edits } = rewriteDetailed(text, {
      file,
      rules,
      mode: mode === "package-names-only" ? "package-names-only" : "full",
      forcedRegion: null,
    });
    if (result.changes.length > 0) {
      passes.push({ original: file, final, text, edits, result });
    }
  }
  return passes;
}

function aliasCollapseLeftovers(pass: FilePass): Leftover[] {
  if (fileSyntax(pass.original) !== "script") {
    return [];
  }
  const starts = lineStarts(pass.text);
  return findAliasCollapses(
    pass.text,
    pass.edits.map((edit) => [edit.start, edit.end] as const),
    (start, end) => rewriteRange(pass.text, pass.edits, start, end),
  ).map((collapse) => {
    const line = lineOf(starts, collapse.offset);
    return {
      file: pass.original,
      line,
      token: (pass.text.split("\n")[line - 1] ?? "").trim().slice(0, 120),
      reason: `alias-collapse: ${collapse.first} and ${collapse.second} both become ${collapse.renamed}`,
    };
  });
}

function casingLeftover(file: string, change: TokenChange): Leftover {
  return {
    file,
    line: change.line,
    token: change.context,
    reason: `casing: cannot tell prose from code, written as "${change.renamedContext}"; review by hand`,
  };
}

export async function applyRebrand(
  root: string,
  options: { dryRun: boolean },
): Promise<ApplyRebrandResult> {
  const rules = await loadRebrandRules(root);
  const files = await listFiles(root);
  const plan = await planPathRenames(root, files, rules);
  if (plan.problems.length > 0) {
    throw new Error(
      `rebrand refused: path rename conflicts\n${plan.problems.join("\n")}`,
    );
  }
  if (!options.dryRun) {
    for (const entry of plan.renames) {
      await performRename(root, entry);
    }
  }
  const passes = await rewriteFiles(root, files, rules, (file) =>
    options.dryRun ? file : plan.finalPathOf(file),
  );
  if (!options.dryRun) {
    for (const pass of passes) {
      await writeFile(join(root, pass.final), pass.result.text);
    }
  }
  return {
    renamedPaths: plan.renames.length,
    editedFiles: passes.length,
    casingReview: passes.flatMap((pass) =>
      pass.result.changes
        .filter((change) => change.casing === "ambiguous")
        .map((change) =>
          casingLeftover(plan.finalPathOf(pass.original), change),
        ),
    ),
  };
}

export async function reportLeftovers(root: string): Promise<Leftover[]> {
  const rules = await loadRebrandRules(root);
  const files = await listFiles(root);
  const plan = await planPathRenames(root, files, rules);
  const leftovers: Leftover[] = plan.problems.map((problem) => ({
    file: problem.slice(0, problem.indexOf(" ")),
    line: 0,
    token: problem.slice(0, problem.indexOf(" ")),
    reason: `path conflict: ${problem}`,
  }));
  for (const entry of [...plan.renames].sort((left, right) =>
    left.from.localeCompare(right.from),
  )) {
    leftovers.push({
      file: entry.from,
      line: 0,
      token: entry.from,
      reason: `path: rename to ${entry.to}`,
    });
  }
  const passes = await rewriteFiles(root, files, rules, (file) => file);
  for (const pass of passes) {
    leftovers.push(...aliasCollapseLeftovers(pass));
  }
  for (const pass of passes) {
    for (const change of pass.result.changes) {
      leftovers.push(
        change.casing === "ambiguous"
          ? casingLeftover(pass.original, change)
          : {
              file: pass.original,
              line: change.line,
              token: change.context,
              reason: `token: rename to ${change.renamedContext}`,
            },
      );
    }
  }
  return leftovers;
}
