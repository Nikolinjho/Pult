import type { RegionKind } from "./rename-map.js";

export type FileSyntax = "script" | "shell" | "markdown" | "text";

export interface Region {
  readonly start: number;
  readonly end: number;
  readonly kind: RegionKind;
}

export interface RegionMap {
  readonly syntax: FileSyntax;
  readonly fallback: RegionKind;
  readonly regions: readonly Region[];
}

const SCRIPT_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "mts",
  "cts",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "json",
  "jsonc",
  "json5",
  "webmanifest",
  "ndjson",
]);

const SHELL_EXTENSIONS = new Set(["sh", "bash", "zsh", "ps1", "py", "rb"]);

const MARKDOWN_EXTENSIONS = new Set(["md", "mdx", "markdown"]);

const REGEX_PRECEDING_CHARS = new Set([
  "",
  "(",
  ",",
  "=",
  ":",
  "[",
  "!",
  "&",
  "|",
  "?",
  "{",
  "}",
  ";",
  "+",
  "-",
  "*",
  "%",
  "<",
  ">",
  "~",
  "^",
]);

const REGEX_PRECEDING_WORDS =
  /(?:^|[^\w$])(?:return|typeof|case|in|of|void|throw|yield|await|delete)$/u;

export function fileSyntax(file: string): FileSyntax {
  const name = file.slice(file.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const extension = dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
  if (SCRIPT_EXTENSIONS.has(extension)) {
    return "script";
  }
  if (MARKDOWN_EXTENSIONS.has(extension)) {
    return "markdown";
  }
  if (
    SHELL_EXTENSIONS.has(extension) ||
    name === "Dockerfile" ||
    name.endsWith(".Dockerfile")
  ) {
    return "shell";
  }
  return "text";
}

export function isJsxFile(file: string): boolean {
  return /\.(?:tsx|jsx)$/u.test(file);
}

function previousSignificant(text: string, index: number): string {
  let cursor = index - 1;
  while (cursor >= 0 && /\s/u.test(text[cursor] ?? "")) {
    cursor -= 1;
  }
  return cursor < 0 ? "" : (text[cursor] ?? "");
}

function skipQuoted(text: string, start: number, quote: string): number {
  let cursor = start + 1;
  while (cursor < text.length) {
    const char = text[cursor];
    if (char === "\\") {
      cursor += 2;
      continue;
    }
    if (char === quote || char === "\n") {
      return cursor + 1;
    }
    cursor += 1;
  }
  return text.length;
}

function skipRegex(text: string, start: number): number {
  let cursor = start + 1;
  let inClass = false;
  while (cursor < text.length) {
    const char = text[cursor];
    if (char === "\n") {
      return cursor;
    }
    if (char === "\\") {
      cursor += 2;
      continue;
    }
    if (char === "[") {
      inClass = true;
    } else if (char === "]") {
      inClass = false;
    } else if (char === "/" && !inClass) {
      cursor += 1;
      while (/[a-z]/u.test(text[cursor] ?? "")) {
        cursor += 1;
      }
      return cursor;
    }
    cursor += 1;
  }
  return text.length;
}

function looksLikeRegexStart(text: string, index: number): boolean {
  const previous = previousSignificant(text, index);
  if (REGEX_PRECEDING_CHARS.has(previous)) {
    return true;
  }
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  return REGEX_PRECEDING_WORDS.test(text.slice(lineStart, index).trimEnd());
}

function scanScript(text: string): Region[] {
  const regions: Region[] = [];
  const templateDepths: number[] = [];
  let braceDepth = 0;
  let cursor = 0;
  const scanTemplate = (start: number): number => {
    let position = start + 1;
    while (position < text.length) {
      const char = text[position];
      if (char === "\\") {
        position += 2;
        continue;
      }
      if (char === "`") {
        regions.push({ start, end: position + 1, kind: "string" });
        return position + 1;
      }
      if (char === "$" && text[position + 1] === "{") {
        regions.push({ start, end: position, kind: "string" });
        templateDepths.push(braceDepth);
        braceDepth += 1;
        return position + 2;
      }
      position += 1;
    }
    regions.push({ start, end: text.length, kind: "string" });
    return text.length;
  };
  while (cursor < text.length) {
    const char = text[cursor] ?? "";
    const next = text[cursor + 1] ?? "";
    if (char === "/" && next === "/") {
      const end = text.indexOf("\n", cursor);
      const stop = end === -1 ? text.length : end;
      regions.push({ start: cursor, end: stop, kind: "string" });
      cursor = stop;
    } else if (char === "/" && next === "*") {
      const end = text.indexOf("*/", cursor + 2);
      const stop = end === -1 ? text.length : end + 2;
      regions.push({ start: cursor, end: stop, kind: "string" });
      cursor = stop;
    } else if (char === "'" || char === '"') {
      const stop = skipQuoted(text, cursor, char);
      regions.push({ start: cursor, end: stop, kind: "string" });
      cursor = stop;
    } else if (char === "`") {
      cursor = scanTemplate(cursor);
    } else if (char === "/" && looksLikeRegexStart(text, cursor)) {
      cursor = skipRegex(text, cursor);
    } else if (char === "{") {
      braceDepth += 1;
      cursor += 1;
    } else if (char === "}") {
      braceDepth -= 1;
      if (templateDepths.at(-1) === braceDepth) {
        templateDepths.pop();
        cursor = scanTemplate(cursor);
      } else {
        cursor += 1;
      }
    } else {
      cursor += 1;
    }
  }
  return regions;
}

function scanShell(text: string): Region[] {
  const regions: Region[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const char = text[cursor] ?? "";
    const previous = text[cursor - 1] ?? "\n";
    if (char === "#" && /\s/u.test(previous)) {
      const end = text.indexOf("\n", cursor);
      const stop = end === -1 ? text.length : end;
      regions.push({ start: cursor, end: stop, kind: "string" });
      cursor = stop;
    } else if (char === "'" || char === '"') {
      const stop = skipQuoted(text, cursor, char);
      regions.push({ start: cursor, end: stop, kind: "string" });
      cursor = stop;
    } else {
      cursor += 1;
    }
  }
  return regions;
}

function scanMarkdown(text: string): Region[] {
  const regions: Region[] = [];
  const fence = /^[ \t]*(`{3,}|~{3,})/u;
  let offset = 0;
  let fenceMarker: string | null = null;
  let fenceStart = 0;
  for (const line of text.split("\n")) {
    const lineEnd = offset + line.length;
    const marker = fence.exec(line)?.[1];
    if (fenceMarker !== null) {
      if (marker !== undefined && marker.startsWith(fenceMarker)) {
        regions.push({
          start: fenceStart,
          end: lineEnd,
          kind: "markdown-code",
        });
        fenceMarker = null;
      }
    } else if (marker !== undefined) {
      fenceMarker = marker.slice(0, 3);
      fenceStart = offset;
    } else {
      for (const match of line.matchAll(/(`+)(?:(?!\1).)+?\1/gu)) {
        regions.push({
          start: offset + match.index,
          end: offset + match.index + match[0].length,
          kind: "markdown-code",
        });
      }
    }
    offset = lineEnd + 1;
  }
  if (fenceMarker !== null) {
    regions.push({
      start: fenceStart,
      end: text.length,
      kind: "markdown-code",
    });
  }
  return regions;
}

export function computeRegions(file: string, text: string): RegionMap {
  const syntax = fileSyntax(file);
  if (syntax === "script") {
    return { syntax, fallback: "code", regions: scanScript(text) };
  }
  if (syntax === "shell") {
    return { syntax, fallback: "code", regions: scanShell(text) };
  }
  if (syntax === "markdown") {
    return { syntax, fallback: "text", regions: scanMarkdown(text) };
  }
  return { syntax, fallback: "text", regions: [] };
}

function regionSpanAt(map: RegionMap, offset: number): Region | null {
  const { regions } = map;
  let low = 0;
  let high = regions.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const region = regions[middle];
    if (region === undefined) {
      break;
    }
    if (offset < region.start) {
      high = middle - 1;
    } else if (offset >= region.end) {
      low = middle + 1;
    } else {
      return region;
    }
  }
  return null;
}

function insideInlineCode(
  text: string,
  from: number,
  to: number,
  offset: number,
): boolean {
  const lineStart = Math.max(from, text.lastIndexOf("\n", offset - 1) + 1);
  const lineEndIndex = text.indexOf("\n", offset);
  const lineEnd = Math.max(
    to,
    lineEndIndex === -1 ? text.length : lineEndIndex,
  );
  const before = text.slice(lineStart, offset).split("`").length - 1;
  const after = text.slice(offset, lineEnd).split("`").length - 1;
  return before % 2 === 1 && after > 0;
}

export function regionAt(
  map: RegionMap,
  offset: number,
  text: string,
): RegionKind {
  const span = regionSpanAt(map, offset);
  const kind = span?.kind ?? map.fallback;
  if (kind !== "string" && kind !== "text") {
    return kind;
  }
  const from = span === null ? 0 : span.start + 1;
  const to = span === null ? text.length : span.end - 1;
  return insideInlineCode(text, from, to, offset) ? "markdown-code" : kind;
}
