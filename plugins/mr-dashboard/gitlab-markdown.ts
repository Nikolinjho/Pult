import { replaceEmojiShortcodes } from "./gitlab-emoji.js";

export interface GitlabProjectLinks {
  hostWebUrl: string;
  projectWebUrl: string;
}

export interface GitlabUpload {
  secret: string;
  filename: string;
}

export type GitlabUploadUrl = (upload: GitlabUpload) => string;

export const UPLOAD_SECRET_PATTERN = /^[0-9a-f]{10,64}$/;
export const UPLOAD_FILENAME_MAX_CHARS = 255;

export function projectLinksFromMergeRequestUrl(
  webUrl: string,
  projectPath: string,
): GitlabProjectLinks | null {
  const marker = "/-/merge_requests/";
  const index = webUrl.indexOf(marker);
  if (index < 0) return null;
  const projectWebUrl = webUrl.slice(0, index);
  const suffix = `/${projectPath}`;
  if (!projectWebUrl.toLowerCase().endsWith(suffix.toLowerCase())) return null;
  return {
    projectWebUrl,
    hostWebUrl: projectWebUrl.slice(0, -suffix.length),
  };
}

export function isUploadFilename(filename: string): boolean {
  return (
    filename.length > 0 &&
    filename.length <= UPLOAD_FILENAME_MAX_CHARS &&
    !/[/\\\0]/.test(filename) &&
    filename !== "." &&
    filename !== ".."
  );
}

const UPLOAD_PATH =
  /^(?:\/-\/project\/\d+)?\/uploads\/([0-9a-f]{10,64})\/([^/?#]+)$/;

export function parseUploadPath(path: string): GitlabUpload | null {
  const match = UPLOAD_PATH.exec(path);
  if (match === null) return null;
  let filename: string;
  try {
    filename = decodeURIComponent(match[2]!);
  } catch {
    return null;
  }
  if (!isUploadFilename(filename)) return null;
  return { secret: match[1]!, filename };
}

type UrlKind = "link" | "image";

function resolveUrl(
  raw: string,
  kind: UrlKind,
  links: GitlabProjectLinks | null,
  uploadUrl: GitlabUploadUrl | null,
): string {
  const value = raw.trim();
  if (links === null || value === "" || value.startsWith("#")) return raw;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//")) return raw;
  const upload = parseUploadPath(value);
  if (upload !== null) {
    if (kind === "image" && uploadUrl !== null) return uploadUrl(upload);
    return value.startsWith("/-/")
      ? `${links.hostWebUrl}${value}`
      : `${links.projectWebUrl}${value}`;
  }
  if (value.startsWith("/")) return `${links.hostWebUrl}${value}`;
  const relative = value.replace(/^\.\//, "");
  return `${links.projectWebUrl}/-/${kind === "image" ? "raw" : "blob"}/HEAD/${relative}`;
}

function markdownDestination(url: string): string {
  return url
    .replaceAll("(", "%28")
    .replaceAll(")", "%29")
    .replaceAll(" ", "%20");
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

type InlineToken =
  | { kind: "text"; value: string }
  | { kind: "code"; value: string }
  | { kind: "comment"; value: string }
  | {
      kind: "tag";
      value: string;
      name: string;
      closing: boolean;
    }
  | {
      kind: "link";
      value: string;
      image: boolean;
      text: string;
      destination: string;
      title: string;
    }
  | { kind: "url"; value: string };

const INLINE =
  /(?<code>(`+)(?!`)[\s\S]*?[^`]\2(?!`)|(`+)(?!`)\3(?!`))|(?<comment><!--[\s\S]*?-->)|(?<tag><(?<closing>\/)?(?<name>[A-Za-z][A-Za-z0-9-]*)(?:\s[^<>]*)?\/?>)|(?<link>(?<image>!)?\[(?<text>(?:[^[\]\n]|\[[^[\]\n]*\])*)\]\(\s*(?<destination><[^<>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?<title>\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?\s*\))|(?<url>https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]])/g;

function tokenizeInline(source: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let position = 0;
  INLINE.lastIndex = 0;
  for (
    let match = INLINE.exec(source);
    match !== null;
    match = INLINE.exec(source)
  ) {
    if (match.index > position)
      tokens.push({ kind: "text", value: source.slice(position, match.index) });
    const groups = match.groups!;
    const value = match[0];
    if (groups.code !== undefined) tokens.push({ kind: "code", value });
    else if (groups.comment !== undefined)
      tokens.push({ kind: "comment", value });
    else if (groups.tag !== undefined)
      tokens.push({
        kind: "tag",
        value,
        name: groups.name!.toLowerCase(),
        closing: groups.closing !== undefined,
      });
    else if (groups.link !== undefined) {
      const destination = groups.destination!;
      tokens.push({
        kind: "link",
        value,
        image: groups.image !== undefined,
        text: groups.text!,
        destination:
          destination.startsWith("<") && destination.endsWith(">")
            ? destination.slice(1, -1)
            : destination,
        title: groups.title ?? "",
      });
    } else tokens.push({ kind: "url", value });
    position = match.index + value.length;
  }
  if (position < source.length)
    tokens.push({ kind: "text", value: source.slice(position) });
  return tokens;
}

type BlockSegment =
  | { kind: "text"; value: string }
  | {
      kind: "fence";
      prefix: string;
      fence: string;
      info: string;
      lines: string[];
      closed: boolean;
    };

const FENCE_OPEN = /^((?:[ \t]*>)*[ \t]*)(`{3,}|~{3,})([^`\n]*)$/;

function splitFences(source: string): BlockSegment[] {
  const lines = source.split("\n");
  const segments: BlockSegment[] = [];
  let text: string[] = [];
  const flush = () => {
    if (text.length > 0)
      segments.push({ kind: "text", value: text.join("\n") });
    text = [];
  };
  for (let index = 0; index < lines.length; index += 1) {
    const open = FENCE_OPEN.exec(lines[index]!);
    if (open === null) {
      text.push(lines[index]!);
      continue;
    }
    flush();
    const prefix = open[1]!;
    const fence = open[2]!;
    const close = new RegExp(
      `^(?:[ \\t]*>)*[ \\t]*${fence[0] === "`" ? "`" : "~"}{${fence.length},}[ \\t]*$`,
    );
    const body: string[] = [];
    let closed = false;
    for (index += 1; index < lines.length; index += 1) {
      if (close.test(lines[index]!)) {
        closed = true;
        break;
      }
      body.push(lines[index]!);
    }
    segments.push({
      kind: "fence",
      prefix,
      fence,
      info: open[3]!.trim(),
      lines: body,
      closed,
    });
  }
  flush();
  return segments;
}

function fenceSource(
  segment: Extract<BlockSegment, { kind: "fence" }>,
): string {
  const head = `${segment.prefix}${segment.fence}${segment.info}`;
  const tail = segment.closed ? [`${segment.prefix}${segment.fence}`] : [];
  return [head, ...segment.lines, ...tail].join("\n");
}

function joinSegments(parts: string[]): string {
  return parts.join("\n");
}

function isSuggestion(info: string): boolean {
  return /^suggestion(?::-?\d+\+?\d*)?$/.test(info.split(/\s+/)[0] ?? "");
}

function stripQuotePrefix(line: string, prefix: string): string {
  return line.startsWith(prefix) ? line.slice(prefix.length) : line.trimStart();
}

function renderSuggestion(
  segment: Extract<BlockSegment, { kind: "fence" }>,
): string {
  const quote = segment.prefix.replace(/[ \t]+$/, "");
  const lead = quote.length > 0 ? `${quote} ` : segment.prefix;
  const lines = segment.lines.map((line) =>
    stripQuotePrefix(line, segment.prefix),
  );
  if (lines.every((line) => line.trim() === ""))
    return `${lead}**Suggested change:** remove the line`;
  return [
    `${lead}**Suggested change**`,
    quote,
    `${lead}\`\`\`diff`,
    ...lines.map((line) => `${lead}+${line}`),
    `${lead}\`\`\``,
  ].join("\n");
}

const REFERENCE =
  /(?<![\w/@.&#!-])(?:@(?<user>[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_])?)|(?<project>[A-Za-z0-9_][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.-]*)+)?(?<sigil>[!#])(?<number>\d{1,9})(?![\w])|(?<sha>[0-9a-f]{7,40})(?![\w]))/g;

const NON_USER_MENTIONS = new Set(["all", "here"]);

function linkReferences(text: string, links: GitlabProjectLinks): string {
  return text.replace(REFERENCE, (match, ...args) => {
    const groups = args.at(-1) as Record<string, string | undefined>;
    let href: string | null = null;
    if (groups.user !== undefined) {
      if (NON_USER_MENTIONS.has(groups.user.toLowerCase())) return match;
      href = `${links.hostWebUrl}/${groups.user}`;
    } else if (groups.sigil !== undefined) {
      const base =
        groups.project === undefined
          ? links.projectWebUrl
          : `${links.hostWebUrl}/${groups.project}`;
      href = `${base}/-/${groups.sigil === "!" ? "merge_requests" : "issues"}/${groups.number!}`;
    } else if (groups.sha !== undefined) {
      if (!/[a-f]/.test(groups.sha) || !/\d/.test(groups.sha)) return match;
      href = `${links.projectWebUrl}/-/commit/${groups.sha}`;
    }
    if (href === null) return match;
    return `<a href="${escapeAttribute(href)}">${match}</a>`;
  });
}

const URL_ATTRIBUTE =
  /(\s(?:src|href|poster)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

function rewriteTag(
  token: Extract<InlineToken, { kind: "tag" }>,
  links: GitlabProjectLinks | null,
  uploadUrl: GitlabUploadUrl | null,
): string {
  if (token.closing || links === null) return token.value;
  const kind: UrlKind = token.name === "a" ? "link" : "image";
  return token.value.replace(
    URL_ATTRIBUTE,
    (_match, lead: string, double?: string, single?: string, bare?: string) => {
      const raw = decodeEntities(double ?? single ?? bare ?? "");
      return `${lead}"${escapeAttribute(resolveUrl(raw, kind, links, uploadUrl))}"`;
    },
  );
}

function rewriteLink(
  token: Extract<InlineToken, { kind: "link" }>,
  links: GitlabProjectLinks | null,
  uploadUrl: GitlabUploadUrl | null,
): string {
  if (links === null) return token.value;
  const resolved = resolveUrl(
    token.destination,
    token.image ? "image" : "link",
    links,
    uploadUrl,
  );
  if (resolved === token.destination) return token.value;
  return `${token.image ? "!" : ""}[${token.text}](${markdownDestination(resolved)}${token.title})`;
}

const RAW_TEXT_TAGS = new Set(["code", "pre", "script", "style", "textarea"]);

export interface PrepareGitlabMarkdownOptions {
  links: GitlabProjectLinks | null;
  uploadUrl: GitlabUploadUrl | null;
}

export function prepareGitlabMarkdown(
  source: string,
  options: PrepareGitlabMarkdownOptions,
): string {
  const { links, uploadUrl } = options;
  return joinSegments(
    splitFences(source.replaceAll("\r\n", "\n")).map((segment) => {
      if (segment.kind === "fence")
        return isSuggestion(segment.info)
          ? renderSuggestion(segment)
          : fenceSource(segment);
      let anchors = 0;
      let rawText = 0;
      return tokenizeInline(segment.value)
        .map((token) => {
          switch (token.kind) {
            case "code":
            case "comment":
            case "url":
              return token.value;
            case "tag":
              if (token.name === "a") anchors += token.closing ? -1 : 1;
              if (RAW_TEXT_TAGS.has(token.name))
                rawText += token.closing ? -1 : 1;
              anchors = Math.max(anchors, 0);
              rawText = Math.max(rawText, 0);
              return rewriteTag(token, links, uploadUrl);
            case "link":
              return rewriteLink(token, links, uploadUrl);
            case "text": {
              if (rawText > 0) return token.value;
              const withEmoji = replaceEmojiShortcodes(token.value);
              return anchors > 0 || links === null
                ? withEmoji
                : linkReferences(withEmoji, links);
            }
          }
        })
        .join("");
    }),
  );
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
  middot: "·",
  bull: "•",
  rarr: "→",
  larr: "←",
  check: "✓",
};

export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi,
    (match, entity: string) => {
      if (entity.startsWith("#")) {
        const code =
          entity[1] === "x" || entity[1] === "X"
            ? Number.parseInt(entity.slice(2), 16)
            : Number.parseInt(entity.slice(1), 10);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff)
          return match;
        return String.fromCodePoint(code);
      }
      return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    },
  );
}

const BLOCK_TAGS = new Set([
  "p",
  "div",
  "tr",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "details",
  "summary",
  "blockquote",
  "pre",
  "ul",
  "ol",
  "dl",
  "dt",
  "dd",
  "section",
]);

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(
    `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
    "i",
  ).exec(tag);
  if (match === null) return null;
  return decodeEntities(match[1] ?? match[2] ?? match[3] ?? "");
}

type FlattenStyle = "text" | "markdown";

const MARKDOWN_INLINE: Readonly<Record<string, string>> = {
  strong: "**",
  b: "**",
  em: "_",
  i: "_",
  code: "`",
  kbd: "`",
  del: "~~",
  s: "~~",
  strike: "~~",
};

const CELL_BREAK = "\u0000";

function flattenFence(
  segment: Extract<BlockSegment, { kind: "fence" }>,
  style: FlattenStyle,
): string {
  if (style === "text" && isSuggestion(segment.info))
    return [
      "Suggested change:",
      ...segment.lines.map((line) => `+${line}`),
    ].join("\n");
  return fenceSource(segment);
}

const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/;

function tidyFlattened(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const cells = line
        .replace(/[ \t]*\u0000[ \t]*$/, "")
        .replaceAll(/[ \t]*\u0000[ \t]*/g, " | ");
      const trimmed = cells.replace(/[ \t]+$/, "");
      return LIST_ITEM.test(trimmed) || trimmed.startsWith(">")
        ? trimmed
        : trimmed.trimStart();
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

function flattenInline(
  source: string,
  links: GitlabProjectLinks | null,
  style: FlattenStyle,
): string {
  const anchors: (string | null)[] = [];
  let skip = 0;
  return tokenizeInline(source)
    .map((token) => {
      switch (token.kind) {
        case "code":
        case "url":
          return skip > 0 ? "" : token.value;
        case "comment":
          return "";
        case "link": {
          if (skip > 0) return "";
          const url = resolveUrl(
            token.destination,
            token.image ? "image" : "link",
            links,
            null,
          );
          const text = replaceEmojiShortcodes(decodeEntities(token.text));
          if (style === "markdown")
            return `${token.image ? "!" : ""}[${text}](${markdownDestination(url)}${token.title})`;
          if (token.image)
            return text.trim().length > 0 ? `[image: ${text}]` : "[image]";
          return text === url || text.trim() === "" ? url : `${text} (${url})`;
        }
        case "tag": {
          const name = token.name;
          if (name === "script" || name === "style") {
            skip += token.closing ? -1 : 1;
            skip = Math.max(skip, 0);
            return "";
          }
          if (skip > 0) return "";
          if (name === "br") return "\n";
          if (name === "hr") return "\n---\n";
          if (name === "img") {
            const alt = attribute(token.value, "alt") ?? "";
            const src = attribute(token.value, "src");
            if (style === "markdown" && src !== null)
              return `![${alt}](${markdownDestination(resolveUrl(src, "image", links, null))})`;
            return alt.trim().length > 0 ? `[image: ${alt}]` : "[image]";
          }
          if (name === "a") {
            if (!token.closing) {
              const href = attribute(token.value, "href");
              anchors.push(
                href === null ? null : resolveUrl(href, "link", links, null),
              );
              return style === "markdown" && href !== null ? "[" : "";
            }
            const href = anchors.pop() ?? null;
            if (href === null) return "";
            return style === "markdown"
              ? `](${markdownDestination(href)})`
              : /^https?:/i.test(href)
                ? ` (${href})`
                : "";
          }
          if (name === "td" || name === "th")
            return token.closing ? CELL_BREAK : "";
          if (name === "li" && !token.closing) return "\n- ";
          if (name === "summary" && style === "markdown")
            return token.closing ? "**\n" : "\n**";
          if (style === "markdown" && Object.hasOwn(MARKDOWN_INLINE, name))
            return MARKDOWN_INLINE[name]!;
          if (BLOCK_TAGS.has(name)) return "\n";
          return "";
        }
        case "text":
          return skip > 0
            ? ""
            : replaceEmojiShortcodes(decodeEntities(token.value));
      }
    })
    .join("");
}

function flattenHtml(
  source: string,
  links: GitlabProjectLinks | null,
  style: FlattenStyle,
): string {
  const parts = splitFences(source.replaceAll("\r\n", "\n")).map((segment) =>
    segment.kind === "fence"
      ? flattenFence(segment, style)
      : tidyFlattened(flattenInline(segment.value, links, style)),
  );
  return joinSegments(parts)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function gitlabMarkdownToText(
  source: string,
  links: GitlabProjectLinks | null,
): string {
  return flattenHtml(source, links, "text");
}

export function gitlabMarkdownForAgents(
  source: string,
  links: GitlabProjectLinks | null,
): string {
  return flattenHtml(source, links, "markdown");
}

export const UPLOAD_PROXY_ROUTE = "/upload";

export interface UploadProxyTarget {
  sourceId: string;
  projectPath: string;
  upload: GitlabUpload;
}

export function buildUploadProxyUrl(
  base: { origin: string; pluginId: string },
  target: UploadProxyTarget,
): string {
  const query = new URLSearchParams({
    source: target.sourceId,
    project: target.projectPath,
    secret: target.upload.secret,
    file: target.upload.filename,
  });
  return `${base.origin}/api/v1/plugins/${encodeURIComponent(base.pluginId)}/http${UPLOAD_PROXY_ROUTE}?${query.toString()}`;
}

export function parseUploadProxyQuery(
  query: URLSearchParams,
): UploadProxyTarget | null {
  const sourceId = query.get("source") ?? "";
  const projectPath = query.get("project") ?? "";
  const secret = query.get("secret") ?? "";
  const filename = query.get("file") ?? "";
  if (
    !/^[A-Za-z0-9_-]{1,64}$/.test(sourceId) ||
    !/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(projectPath) ||
    projectPath.split("/").some((part) => part === "." || part === "..") ||
    !UPLOAD_SECRET_PATTERN.test(secret) ||
    !isUploadFilename(filename)
  )
    return null;
  return { sourceId, projectPath, upload: { secret, filename } };
}
