import { z } from "zod";
import { MR_DASHBOARD_PLUGIN_ID } from "../read-contract.js";
import { normalizeProjectPath } from "./applications.js";
import { mergeRequestKey, parseMergeRequestKey } from "./model.js";

export const THREAD_REFERENCES_MAX = 50;

export interface ReferenceSource {
  id: string;
  host: string;
}

const selectedReferencesSchema = z.object({
  initiator: z.literal("user"),
  input: z.array(
    z.object({
      type: z.string(),
      text: z.string().optional(),
      visibility: z.string().optional(),
      mentions: z.array(z.object({ resource: z.unknown() })).optional(),
    }),
  ),
});
const mergeRequestMentionSchema = z.object({
  kind: z.literal("plugin"),
  pluginId: z.literal(MR_DASHBOARD_PLUGIN_ID),
  itemId: z.string(),
});
const createdMergeRequestSchema = z.object({
  item: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("commandExecution"),
      status: z.literal("completed"),
      exitCode: z.literal(0),
      command: z.string(),
      aggregatedOutput: z.string(),
    }),
    z.object({
      type: z.literal("toolCall"),
      status: z.literal("completed"),
      tool: z.literal("create_merge_request"),
      result: z.object({ web_url: z.string() }),
    }),
  ]),
});

const CREATE_COMMAND = /^\s*(?:[^\s]+\/)?glab\s+mr\s+create(?:\s|$)/u;
const MERGE_REQUEST_PATH = /^(.*?)\/-\/merge_requests\/(\d+)\/?$/u;
const MERGE_REQUEST_LINK =
  /https?:\/\/[^\s"'`<>()[\]{}\\,;|]+?\/-\/merge_requests\/\d+(?![\w-])/gu;

function mergeRequestKeyFromUrl(
  value: string,
  sources: readonly ReferenceSource[],
) {
  let link: URL;
  try {
    link = new URL(value);
  } catch {
    return null;
  }
  for (const source of sources) {
    const host = new URL(source.host);
    if (link.origin !== host.origin) continue;
    const prefix = host.pathname.replace(/\/$/u, "");
    if (!link.pathname.startsWith(`${prefix}/`)) continue;
    const match = MERGE_REQUEST_PATH.exec(
      link.pathname.slice(prefix.length + 1),
    );
    if (match === null) continue;
    const projectPath = normalizeProjectPath(match[1]!);
    const iid = Number(match[2]);
    if (projectPath !== null && Number.isSafeInteger(iid) && iid > 0) {
      return mergeRequestKey(source.id, projectPath, iid);
    }
  }
  return null;
}

export function threadMergeRequestKeys(
  eventType: string,
  data: unknown,
  sources: readonly ReferenceSource[],
): string[] {
  if (eventType === "client/turn/requested") {
    const selected = selectedReferencesSchema.safeParse(data);
    if (!selected.success) return [];
    const keys = selected.data.input.flatMap((part) => {
      if (part.type !== "text" || part.visibility === "agent-only") return [];
      const mentioned = (part.mentions ?? []).flatMap(({ resource }) => {
        const mention = mergeRequestMentionSchema.safeParse(resource);
        return mention.success &&
          parseMergeRequestKey(mention.data.itemId) !== null
          ? [mention.data.itemId]
          : [];
      });
      const linked = (part.text?.match(MERGE_REQUEST_LINK) ?? []).flatMap(
        (link) => mergeRequestKeyFromUrl(link, sources) ?? [],
      );
      return [...mentioned, ...linked];
    });
    return [...new Set(keys)];
  }
  if (eventType !== "item/completed") return [];
  const created = createdMergeRequestSchema.safeParse(data);
  if (!created.success) return [];
  const { item } = created.data;
  if (item.type === "toolCall") {
    const key = mergeRequestKeyFromUrl(item.result.web_url, sources);
    return key === null ? [] : [key];
  }
  if (!CREATE_COMMAND.test(item.command) || /[;&|<>`$\n]/u.test(item.command))
    return [];
  return item.aggregatedOutput
    .slice(-64_000)
    .split(/\r?\n/u)
    .flatMap((line) => {
      const key = mergeRequestKeyFromUrl(line.trim(), sources);
      return key === null ? [] : [key];
    });
}
