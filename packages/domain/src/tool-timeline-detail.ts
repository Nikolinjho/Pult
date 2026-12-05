import { z } from "zod";

export const TOOL_TIMELINE_KINDS = [
  "fileReads",
  "searches",
  "shell",
  "fileEdits",
  "web",
  "tools",
] as const;

export const toolTimelineKindSchema = z.enum(TOOL_TIMELINE_KINDS);
export type ToolTimelineKind = z.infer<typeof toolTimelineKindSchema>;

export const TOOL_TIMELINE_DETAIL_LEVELS = [
  "hidden",
  "title",
  "summary",
  "full",
] as const;

export const toolTimelineDetailLevelSchema = z.enum(
  TOOL_TIMELINE_DETAIL_LEVELS,
);
export type ToolTimelineDetailLevel = z.infer<
  typeof toolTimelineDetailLevelSchema
>;

export const toolTimelineDetailSchema = z
  .object({
    fileReads: toolTimelineDetailLevelSchema,
    searches: toolTimelineDetailLevelSchema,
    shell: toolTimelineDetailLevelSchema,
    fileEdits: toolTimelineDetailLevelSchema,
    web: toolTimelineDetailLevelSchema,
    tools: toolTimelineDetailLevelSchema,
  })
  .strict();
export type ToolTimelineDetail = z.infer<typeof toolTimelineDetailSchema>;

export const defaultToolTimelineDetail: ToolTimelineDetail = {
  fileReads: "full",
  searches: "full",
  shell: "summary",
  fileEdits: "full",
  web: "full",
  tools: "full",
};

export function parseStoredToolTimelineDetail(
  value: unknown,
  fallback: ToolTimelineDetail,
): ToolTimelineDetail {
  if (typeof value !== "object" || value === null) return fallback;
  const detail: ToolTimelineDetail = { ...fallback };
  for (const kind of TOOL_TIMELINE_KINDS) {
    const level = toolTimelineDetailLevelSchema.safeParse(
      Reflect.get(value, kind),
    );
    if (level.success) detail[kind] = level.data;
  }
  return detail;
}

export function summarizesShellCommands(detail: ToolTimelineDetail): boolean {
  return detail.shell !== "full";
}

export function toolTimelineDetailWithShellSummaries(
  detail: ToolTimelineDetail,
  summarize: boolean,
): ToolTimelineDetail {
  if (summarizesShellCommands(detail) === summarize) return detail;
  return { ...detail, shell: summarize ? "summary" : "full" };
}
