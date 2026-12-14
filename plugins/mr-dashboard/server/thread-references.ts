import { normalizeProjectPath } from "./applications.js";

export const ITEM_TEXT_MAX_CHARS = 200_000;
export const THREAD_REFERENCES_MAX = 50;

export type MergeRequestReference =
  | { kind: "project"; sourceId: string | null; projectPath: string; iid: number }
  | { kind: "bare"; iid: number };

export interface ReferenceSource {
  id: string;
  host: string;
}

const URL_PATTERN =
  /https?:\/\/[^\s"'`<>()[\]{}\\]+?\/-\/merge_requests\/(\d+)(?![\d])/gu;
const PROJECT_PATTERN =
  /(?<![\w./:@-])([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)!(\d+)(?![\w])/gu;
const BARE_PATTERN = /(?<![\w/!.:-])!(\d+)(?![\w])/gu;

function positiveIid(raw: string): number | null {
  const iid = Number(raw);
  return Number.isSafeInteger(iid) && iid > 0 ? iid : null;
}

function sourceFor(
  url: URL,
  sources: readonly ReferenceSource[],
): { source: ReferenceSource; path: string } | null {
  for (const source of sources) {
    let host: URL;
    try {
      host = new URL(source.host);
    } catch {
      continue;
    }
    if (host.host.toLowerCase() !== url.host.toLowerCase()) continue;
    const prefix = host.pathname.replace(/^\/+|\/+$/gu, "");
    let path = url.pathname.replace(/^\/+/u, "");
    if (prefix.length > 0) {
      if (!path.startsWith(`${prefix}/`)) continue;
      path = path.slice(prefix.length + 1);
    }
    return { source, path };
  }
  return null;
}

export function referenceId(reference: MergeRequestReference): string {
  return reference.kind === "bare"
    ? `!${reference.iid}`
    : `${reference.sourceId ?? "*"}:${reference.projectPath}!${reference.iid}`;
}

export function parseMergeRequestReferences(
  text: string,
  sources: readonly ReferenceSource[],
): MergeRequestReference[] {
  const found = new Map<string, MergeRequestReference>();
  const add = (reference: MergeRequestReference) => {
    found.set(referenceId(reference), reference);
  };
  const consumed: [number, number][] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    const iid = positiveIid(match[1]!);
    consumed.push([match.index, match.index + match[0].length]);
    if (iid === null) continue;
    let url: URL;
    try {
      url = new URL(match[0]);
    } catch {
      continue;
    }
    const located = sourceFor(url, sources);
    if (located === null) continue;
    const projectPath = normalizeProjectPath(
      located.path.slice(0, located.path.indexOf("/-/merge_requests/")),
    );
    if (projectPath === null) continue;
    add({ kind: "project", sourceId: located.source.id, projectPath, iid });
  }
  const inUrl = (index: number) =>
    consumed.some(([start, end]) => index >= start && index < end);
  for (const match of text.matchAll(PROJECT_PATTERN)) {
    if (inUrl(match.index)) continue;
    const iid = positiveIid(match[2]!);
    const projectPath = normalizeProjectPath(match[1]!);
    if (iid === null || projectPath === null) continue;
    add({ kind: "project", sourceId: null, projectPath, iid });
  }
  for (const match of text.matchAll(BARE_PATTERN)) {
    if (inUrl(match.index)) continue;
    const iid = positiveIid(match[1]!);
    if (iid === null) continue;
    add({ kind: "bare", iid });
  }
  return [...found.values()];
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return "";
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return "";
  }
}

export function completedItemText(item: unknown): string {
  if (typeof item !== "object" || item === null) return "";
  const type: unknown = Reflect.get(item, "type");
  const parts: string[] = [];
  switch (type) {
    case "agentMessage":
      parts.push(textOf(Reflect.get(item, "text")));
      break;
    case "commandExecution":
      parts.push(
        textOf(Reflect.get(item, "command")),
        textOf(Reflect.get(item, "aggregatedOutput")),
      );
      break;
    case "toolCall":
      parts.push(
        textOf(Reflect.get(item, "arguments")),
        textOf(Reflect.get(item, "result")),
      );
      break;
    default:
      return "";
  }
  return parts.join("\n").slice(0, ITEM_TEXT_MAX_CHARS);
}
