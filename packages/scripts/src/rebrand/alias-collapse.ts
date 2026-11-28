export interface AliasCollapse {
  readonly offset: number;
  readonly first: string;
  readonly second: string;
  readonly renamed: string;
}

type GroupKind = "array" | "object" | "regex";

interface Group {
  readonly start: number;
  readonly end: number;
  readonly kind: GroupKind;
}

interface Entry {
  readonly start: number;
  readonly end: number;
}

const QUOTES = new Set(["'", '"', "`"]);
const CLOSERS: Readonly<Record<string, string>> = { "]": "[", "}": "{" };
const REGEX_LITERAL =
  /(?<=^|[=(,:!&|?{};\s])\/((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+)\/[dgimsuyv]*/gu;

function skipQuoted(text: string, start: number): number {
  const quote = text[start];
  let cursor = start + 1;
  while (cursor < text.length) {
    const char = text[cursor];
    if (char === "\\") {
      cursor += 2;
      continue;
    }
    if (char === quote || (quote !== "`" && char === "\n")) {
      return cursor + 1;
    }
    cursor += 1;
  }
  return text.length;
}

function innermostBracketGroups(text: string): Group[] {
  const groups: Group[] = [];
  const stack: Array<{ char: string; start: number; nested: boolean }> = [];
  let cursor = 0;
  while (cursor < text.length) {
    const char = text[cursor] ?? "";
    if (QUOTES.has(char)) {
      cursor = skipQuoted(text, cursor);
      continue;
    }
    if (char === "[" || char === "{") {
      const parent = stack.at(-1);
      if (parent !== undefined) {
        parent.nested = true;
      }
      stack.push({ char, start: cursor + 1, nested: false });
    } else if (CLOSERS[char] !== undefined) {
      const open = stack.at(-1);
      if (open !== undefined && open.char === CLOSERS[char]) {
        stack.pop();
        if (!open.nested) {
          groups.push({
            start: open.start,
            end: cursor,
            kind: open.char === "[" ? "array" : "object",
          });
        }
      }
    }
    cursor += 1;
  }
  return groups;
}

function regexGroups(text: string): Group[] {
  const groups: Group[] = [];
  for (const match of text.matchAll(REGEX_LITERAL)) {
    const body = match[1] ?? "";
    if (body.includes("|")) {
      const start = match.index + 1;
      groups.push({ start, end: start + body.length, kind: "regex" });
    }
  }
  return groups;
}

function splitEntries(text: string, group: Group): Entry[] {
  const separator = group.kind === "regex" ? "|" : ",";
  const entries: Entry[] = [];
  let depth = 0;
  let entryStart = group.start;
  let cursor = group.start;
  while (cursor < group.end) {
    const char = text[cursor] ?? "";
    if (char === "\\" && group.kind === "regex") {
      cursor += 2;
      continue;
    }
    if (QUOTES.has(char) && group.kind !== "regex") {
      cursor = skipQuoted(text, cursor);
      continue;
    }
    if (char === "(" || (char === "[" && group.kind === "regex")) {
      depth += 1;
    } else if (char === ")" || (char === "]" && group.kind === "regex")) {
      depth -= 1;
    } else if (char === separator && depth === 0) {
      entries.push({ start: entryStart, end: cursor });
      entryStart = cursor + 1;
    }
    cursor += 1;
  }
  entries.push({ start: entryStart, end: group.end });
  return entries;
}

function topLevelColon(entry: string): number {
  let depth = 0;
  for (let cursor = 0; cursor < entry.length; cursor += 1) {
    const char = entry[cursor] ?? "";
    if (QUOTES.has(char)) {
      cursor = skipQuoted(entry, cursor) - 1;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    } else if (char === ":" && depth === 0) {
      return cursor;
    }
  }
  return -1;
}

function comparable(kind: GroupKind, entry: string): string | null {
  const trimmed = entry.trim();
  if (trimmed.length === 0 || trimmed.startsWith("...")) {
    return null;
  }
  if (kind !== "object") {
    return trimmed;
  }
  const colon = topLevelColon(trimmed);
  const key = colon === -1 ? trimmed : trimmed.slice(0, colon).trim();
  return key.replace(/^(["'`])(.*)\1$/su, "$2");
}

export function findAliasCollapses(
  text: string,
  changedRanges: ReadonlyArray<readonly [number, number]>,
  rewriteRange: (start: number, end: number) => string,
): AliasCollapse[] {
  const touches = (start: number, end: number): boolean =>
    changedRanges.some(
      ([rangeStart, rangeEnd]) => rangeStart >= start && rangeEnd <= end,
    );
  const collapses: AliasCollapse[] = [];
  const groups = [...innermostBracketGroups(text), ...regexGroups(text)];
  for (const group of groups.sort((left, right) => left.start - right.start)) {
    if (!touches(group.start, group.end)) {
      continue;
    }
    const seen = new Map<string, string>();
    for (const entry of splitEntries(text, group)) {
      const original = comparable(
        group.kind,
        text.slice(entry.start, entry.end),
      );
      if (original === null) {
        continue;
      }
      const renamed = comparable(
        group.kind,
        rewriteRange(entry.start, entry.end),
      );
      if (renamed === null) {
        continue;
      }
      const earlier = seen.get(renamed);
      if (earlier !== undefined && earlier !== original) {
        collapses.push({
          offset: group.start,
          first: earlier,
          second: original,
          renamed,
        });
        break;
      }
      seen.set(renamed, original);
    }
  }
  return collapses;
}
