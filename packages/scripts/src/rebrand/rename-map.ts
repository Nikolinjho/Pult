export type TokenSpelling = "bb" | "Bb" | "BB";

export type RegionKind = "code" | "string" | "markdown-code" | "text";

export type TokenCasing = "code" | "prose" | "ambiguous";

export const CLI_SUBCOMMANDS: ReadonlySet<string> = new Set([
  "status",
  "settings",
  "project",
  "prompt-history",
  "provider",
  "machine",
  "server",
  "updates",
  "terminal",
  "thread",
  "environment",
  "file",
  "theme",
  "plugin",
  "marketplace",
  "skill",
  "guide",
  "diagnostics",
  "voice",
  "browser",
  "workspace",
  "help",
]);

export const CODE_FOLLOWER_WORDS: ReadonlySet<string> = new Set([
  "command",
  "commands",
  "CLI",
  "cli",
  "shim",
  "binary",
]);

const JS_KEYWORDS: ReadonlySet<string> = new Set([
  "as",
  "async",
  "await",
  "case",
  "class",
  "const",
  "default",
  "delete",
  "else",
  "export",
  "extends",
  "from",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "interface",
  "keyof",
  "let",
  "new",
  "of",
  "return",
  "satisfies",
  "throw",
  "type",
  "typeof",
  "var",
  "void",
  "yield",
]);

export interface LiteralRename {
  readonly pattern: RegExp;
  readonly replace: (match: string, ...groups: string[]) => string;
}

export const LITERAL_RENAMES: readonly LiteralRename[] = [
  {
    pattern: /@get-bb(\[?\\*\/\]?|%2[fF])plugin-sdk/gu,
    replace: (_match, separator) => `@pult${separator}plugin-sdk`,
  },
];

export const PACKAGE_SCOPE_PATTERN = /@bb(?=\/(?:[a-z0-9*]|["'`]))/gu;

export const PACKAGE_SCOPE_REPLACEMENT = "@pult";

export function renameSpelling(
  spelling: TokenSpelling,
  casing: TokenCasing,
): string {
  if (casing === "prose" || spelling === "Bb") {
    return "Pult";
  }
  return spelling === "BB" ? "PULT" : "pult";
}

const IDENTIFIER_NEIGHBOR = /[-_$@\\/]/u;
const DOTTED_CONTINUATION = /[A-Za-z0-9_/-]/u;
const PROSE_WORD_BEFORE = /[A-Za-z][A-Za-z'’]*,?[ \t]+$/u;
const PROSE_WORD_AFTER = /^(?:['’]s\b|,?[ \t]+[A-Za-z])/u;
const WORD_AFTER = /^[ \t]+([A-Za-z][\w-]*)/u;
const KEYWORD_BEFORE = /([A-Za-z]+)[ \t]+$/u;
const SHELL_PROMPT_BEFORE = /(?:^|[\s(])\$[ \t]+$/u;
const NPX_BEFORE = /\bnpx(?:[ \t]+-\S*)*[ \t]+$/u;
const PACKAGE_RUNNER_BEFORE =
  /\b(?:pnpm|npm|yarn)(?:[ \t]+(?:run|exec|dlx))?[ \t]+$/u;
const COMMAND_WITH_FLAGS_AFTER =
  /^(?:[ \t]+[\w${}<>.-]+){0,4}?[ \t]+(?:--?[A-Za-z]|\[--?[A-Za-z])/u;
const PARAMETER_SHAPE = /^(?:\(\|[:),]|\[\|\])/u;
const MARKDOWN_HEADING_BEFORE = /^[ \t]*#{1,6}[ \t]+$/u;
const SENTENCE_BREAK_BEFORE = /(?:^|[.!?,;:>])\s*$/u;
const ALL_CAPS_WORD_BEFORE = /\b[A-Z]{4,}[ \t]+$/u;
const ALL_CAPS_WORD_AFTER = /^[ \t]+[A-Z]{4,}\b/u;
const QUOTES = new Set(["'", '"', "`"]);

export function isIdentifierNeighborhood(
  text: string,
  start: number,
  end: number,
): boolean {
  const before = text[start - 1] ?? "";
  const after = text[end] ?? "";
  if (IDENTIFIER_NEIGHBOR.test(before) || before === "." || before === ":") {
    return true;
  }
  if (IDENTIFIER_NEIGHBOR.test(after)) {
    return true;
  }
  return (
    (after === "." || after === ":") &&
    DOTTED_CONTINUATION.test(text[end + 1] ?? "")
  );
}

function lineBefore(text: string, start: number): string {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  return text.slice(lineStart, start);
}

function lineAfter(text: string, end: number): string {
  const lineEnd = text.indexOf("\n", end);
  return text.slice(end, lineEnd === -1 ? text.length : lineEnd);
}

function isCommandInvocation(before: string, after: string): boolean {
  const nextWord = WORD_AFTER.exec(after)?.[1];
  if (
    nextWord !== undefined &&
    (CLI_SUBCOMMANDS.has(nextWord) || CODE_FOLLOWER_WORDS.has(nextWord))
  ) {
    return true;
  }
  return (
    COMMAND_WITH_FLAGS_AFTER.test(after) ||
    SHELL_PROMPT_BEFORE.test(before) ||
    NPX_BEFORE.test(before) ||
    PACKAGE_RUNNER_BEFORE.test(before)
  );
}

function isKeyword(word: string | undefined): boolean {
  return word !== undefined && JS_KEYWORDS.has(word);
}

function isJsxText(before: string, after: string): boolean {
  const previousWord = KEYWORD_BEFORE.exec(before)?.[1];
  const nextWord = WORD_AFTER.exec(after)?.[1];
  const wordBefore = PROSE_WORD_BEFORE.test(before) && !isKeyword(previousWord);
  const wordAfter = /^[ \t]+[A-Za-z]/u.test(after) && !isKeyword(nextWord);
  if (wordAfter && (wordBefore || SENTENCE_BREAK_BEFORE.test(before))) {
    return true;
  }
  return wordBefore && /^(?:\s*<\/|['’]s\b|[.,!?]|\s*$)/u.test(after);
}

function stripEmphasis(before: string, after: string): [string, string] {
  return [before.replace(/\*+$/u, ""), after.replace(/^\*+/u, "")];
}

export interface CasingInput {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly spelling: TokenSpelling;
  readonly region: RegionKind;
  readonly jsx: boolean;
}

export function classifyStandaloneToken(input: CasingInput): TokenCasing {
  const { text, start, end, spelling, region } = input;
  const [before, after] = stripEmphasis(
    lineBefore(text, start),
    lineAfter(text, end),
  );
  if (region === "markdown-code") {
    return "code";
  }
  if (region === "code") {
    return input.jsx && isJsxText(before, after) ? "prose" : "code";
  }
  if (
    spelling === "BB" &&
    (ALL_CAPS_WORD_BEFORE.test(before) || ALL_CAPS_WORD_AFTER.test(after))
  ) {
    return "code";
  }
  if (spelling !== "bb") {
    return "prose";
  }
  if (MARKDOWN_HEADING_BEFORE.test(before)) {
    return "prose";
  }
  const quoteBefore = before.at(-1);
  if (
    quoteBefore !== undefined &&
    QUOTES.has(quoteBefore) &&
    after.startsWith(quoteBefore)
  ) {
    return "code";
  }
  if (
    isCommandInvocation(before, after) ||
    PARAMETER_SHAPE.test(`${before.at(-1) ?? ""}|${after}`)
  ) {
    return "code";
  }
  if (PROSE_WORD_BEFORE.test(before) || PROSE_WORD_AFTER.test(after)) {
    return "prose";
  }
  return "ambiguous";
}

export function classifyIdentifierToken(input: CasingInput): TokenCasing {
  const before = input.text[input.start - 1] ?? "";
  const after = input.text[input.end] ?? "";
  if (
    input.spelling === "BB" &&
    input.region !== "code" &&
    input.region !== "markdown-code" &&
    (before === "-" || after === "-") &&
    before !== "_" &&
    after !== "_"
  ) {
    return "prose";
  }
  return "code";
}
