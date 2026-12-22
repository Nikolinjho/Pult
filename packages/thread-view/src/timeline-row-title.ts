import {
  formatToolCallCommand,
  isAbsoluteHostPath,
  isBackgroundAgentTaskType,
  isBackgroundCommandTaskType,
  isSettledWorkflowAgentState,
} from "@pult/domain";
import type {
  TimelineActivityIntent,
  TimelineApprovalStatus,
  TimelineCommandWorkRow,
  TimelineExtensionWorkRow,
  TimelineFileChange,
  TimelineFileChangeWorkRow,
  TimelineFileReadWorkRow,
  TimelineImageGenerationWorkRow,
  TimelineImageViewWorkRow,
  TimelineParentChangeSystemRow,
  TimelinePlanStepsWorkRow,
  TimelineRowPresentation,
  TimelineRowStatus,
  TimelineSearchWorkRow,
  TimelineToolWorkRow,
  TimelineWebFetchWorkRow,
  TimelineWebSearchWorkRow,
} from "@pult/server-contract";
import { assertNever } from "./assert-never.js";
import { OWNERSHIP_CHANGE_VERBS } from "./family-a-verbs.js";
import {
  formatFileChangePath,
  getFileChangeAction,
  type FileChangeAction,
} from "./file-change-summary.js";
import {
  durationToCompactString,
  formatDiffStatsText,
} from "./format-helpers.js";
import {
  activityIntentTemplate,
  getTimelineActivityIntentDetailDedupeKey,
  hasTimelineExplorationIntent,
  timelineActivityIntentPhrase,
  timelineRowActivityIntents,
  type TimelineExplorationWorkRow,
  type TimelineKnownActivityIntent,
} from "./timeline-activity-intents.js";
import {
  ENGLISH_TIMELINE_TITLE_LANGUAGE,
  renderTimelineTitlePhrase,
  type TimelineTitleLink,
  type TimelineTitlePhrase,
  type TimelineTitleSegment,
  type TimelineTitleSegmentAccent,
  type TimelineTitleSegmentSource,
  type TimelineTitleSlots,
  type TimelineTitleTemplate,
} from "./timeline-title-phrases.js";
import type { TimelineTitleLabelOwner } from "./timeline-title-labels.js";
import {
  fileNameFromPath,
  formatTimelinePath,
} from "./timeline-path-display.js";
import {
  buildTimelineWorkSummaryCounts,
  type ThreadTimelineViewRow,
  type TimelineHiddenSummaryRow,
  type TimelineWorkSummaryRow,
  type TimelineViewDelegationWorkRow,
  type TimelineQuestionViewWorkRow,
  type TimelineViewTurnRow,
  type TimelineViewWorkRow,
  type TimelineViewWorkflowWorkRow,
} from "./timeline-view.js";

export type TimelineTitleTone = "default" | "summary";
type TimelineStatusDecorationStatus = "denied" | "error" | "interrupted";

export type TimelineTitleDecoration =
  | {
      kind: "duration";
      startedAt: number;
      completedAt: number | null;
      em: boolean;
    }
  | {
      kind: "status";
      status: TimelineStatusDecorationStatus;
      durationMs: number | null;
      emphasis: boolean;
    }
  | {
      kind: "summary-status";
      errorCount: number;
      interruptedCount: number;
    }
  | { kind: "diff-stats"; added: number; removed: number }
  | {
      kind: "badge";
      glyph: string;
      label: string;
      hint: string;
      tone: "neutral" | "destructive";
    };

export type TimelineTitleAction =
  | {
      kind: "open-file-diff";
      path: string;
    }
  | {
      kind: "open-local-file";
      path: string;
    }
  | {
      kind: "open-plugin-side-chat";
      threadId: string;
    };

export interface TimelineTitle {
  phrase: TimelineTitlePhrase;
  segments: TimelineTitleSegment[];
  decorations: TimelineTitleDecoration[];
  tone: TimelineTitleTone;
  action: TimelineTitleAction | null;
  plain: string;
}

export interface BuildTimelineRowTitleOptions {
  summaryStyle: "bundle" | "background";
  workStyle: "default" | "summary";
  isActiveLatestBundle?: boolean;
}

export interface TimelineActivityIntentTitle {
  id: string;
  intent: TimelineActivityIntent;
  title: TimelineTitle;
  intentType: "read" | "list_files" | "search";
}

interface BuildTimelineActivityIntentTitleArgs {
  intent: TimelineKnownActivityIntent;
  pending: boolean;
  failureStatus?: "error" | "interrupted";
  badges: readonly TimelineTitleDecoration[];
}

interface DisplayStatusArgs {
  approvalStatus: TimelineApprovalStatus;
  status: TimelineRowStatus;
}

type TimelineExecutionWorkRow = TimelineCommandWorkRow | TimelineToolWorkRow;
type TimelineApprovalWorkRow = Extract<
  TimelineViewWorkRow,
  { workKind: "approval" }
>;
type TimelineFormViewWorkRow = Extract<
  TimelineViewWorkRow,
  { workKind: "form" }
>;
type TimelineFileEditApprovalWorkRow = Extract<
  TimelineApprovalWorkRow,
  { approvalKind: "file-edit" }
>;
type TimelinePermissionGrantApprovalWorkRow = Extract<
  TimelineApprovalWorkRow,
  { approvalKind: "permission-grant" }
>;
type TimelineSystemViewRow = Extract<ThreadTimelineViewRow, { kind: "system" }>;
type TimelineConversationViewRow = Extract<
  ThreadTimelineViewRow,
  { kind: "conversation" }
>;

interface SegmentOptions {
  em?: boolean;
  shimmer?: boolean;
  truncate?: boolean;
  plainText?: string;
  link?: TimelineTitleLink;
  accent?: TimelineTitleSegmentAccent;
  source?: TimelineTitleSegmentSource;
}

function collapseTitleNewlines(text: string): string {
  return text.replace(/[\r\n]+/gu, " ");
}

function segment<Text extends string>(
  text: string extends Text ? Text : never,
  opts: SegmentOptions = {},
): TimelineTitleSegment {
  return {
    text: collapseTitleNewlines(text),
    em: opts.em ?? false,
    shimmer: opts.shimmer ?? false,
    truncate: opts.truncate ?? false,
    ...(opts.plainText !== undefined
      ? { plainText: collapseTitleNewlines(opts.plainText) }
      : {}),
    ...(opts.link !== undefined ? { link: opts.link } : {}),
    ...(opts.accent !== undefined ? { accent: opts.accent } : {}),
    ...(opts.source !== undefined ? { source: opts.source } : {}),
  };
}

function filterNull<T>(values: (T | null)[]): T[] {
  return values.filter((v): v is T => v !== null);
}

function visibleDurationMs(durationMs: number | null): number | null {
  return durationMs !== null && durationMs > 1_000 ? durationMs : null;
}

function durationDecoration(
  startedAt: number,
  completedAt: number | null,
  options: { em?: boolean } = {},
): TimelineTitleDecoration | null {
  if (completedAt !== null) {
    const finalMs = completedAt - startedAt;
    if (visibleDurationMs(finalMs) === null) return null;
  }
  return {
    kind: "duration",
    startedAt,
    completedAt,
    em: options.em ?? false,
  };
}

function completedTurnDurationDecoration(
  startedAt: number,
  completedAt: number | null,
): TimelineTitleDecoration | null {
  if (completedAt === null) return null;
  return {
    kind: "duration",
    startedAt,
    completedAt,
    em: false,
  };
}

function badgeDecorations(row: {
  presentation?: TimelineRowPresentation;
}): TimelineTitleDecoration[] {
  const badge = row.presentation?.badge;
  if (badge === undefined) {
    return [];
  }
  return [
    {
      kind: "badge",
      glyph: badge.glyph,
      label: badge.label,
      hint: badge.hint,
      tone: badge.tone,
    },
  ];
}

function statusDecoration(
  status: TimelineStatusDecorationStatus,
  durationMs: number | null,
  options: { emphasis?: boolean } = {},
): TimelineTitleDecoration {
  return {
    kind: "status",
    status,
    durationMs: visibleDurationMs(durationMs),
    emphasis: options.emphasis ?? false,
  };
}

function summaryStatusDecoration(
  row: TimelineWorkSummaryRow | TimelineHiddenSummaryRow,
): TimelineTitleDecoration | null {
  let errorCount = 0;
  let interruptedCount = 0;
  for (const child of row.children) {
    if (child.status === "error") errorCount += 1;
    if (child.status === "interrupted") interruptedCount += 1;
  }
  if (errorCount === 0 && interruptedCount === 0) {
    return null;
  }
  return { kind: "summary-status", errorCount, interruptedCount };
}

function diffStatsDecoration(
  change: TimelineFileChange,
): TimelineTitleDecoration | null {
  const { added, removed } = change.diffStats;
  if (added === 0 && removed === 0) {
    return null;
  }
  return { kind: "diff-stats", added, removed };
}

export function formatTimelineDecorationText(
  d: TimelineTitleDecoration,
): string {
  switch (d.kind) {
    case "duration": {
      if (d.completedAt === null) return "";
      return `(${durationToCompactString(d.completedAt - d.startedAt)})`;
    }
    case "status":
      return d.durationMs !== null
        ? `(${durationToCompactString(d.durationMs)}, ${d.status})`
        : `(${d.status})`;
    case "summary-status": {
      const parts: string[] = [];
      if (d.errorCount > 0) {
        parts.push(`${d.errorCount} error${d.errorCount > 1 ? "s" : ""}`);
      }
      if (d.interruptedCount > 0) {
        parts.push(`${d.interruptedCount} interrupted`);
      }
      return parts.length === 0 ? "" : `(${parts.join(", ")})`;
    }
    case "diff-stats":
      return formatDiffStatsText({
        added: d.added,
        removed: d.removed,
        hideZero: true,
      });
    case "badge":
      return `(${d.label})`;
    default:
      return assertNever(d);
  }
}

function renderTitlePlain(
  segments: readonly TimelineTitleSegment[],
  decorations: readonly TimelineTitleDecoration[],
): string {
  const segmentsText = segments
    .map((s) => s.plainText ?? s.text)
    .filter((t) => t.length > 0)
    .join(" ");
  const decorationsText = decorations
    .map(formatTimelineDecorationText)
    .filter((t) => t.length > 0)
    .join(" ");
  if (decorationsText.length === 0) return segmentsText;
  if (segmentsText.length === 0) return decorationsText;
  return `${segmentsText} ${decorationsText}`;
}

interface TitleOptions {
  decorations?: TimelineTitleDecoration[];
  tone?: TimelineTitleTone;
  action?: TimelineTitleAction | null;
}

function makeTitle({
  phrase,
  decorations = [],
  tone = "default",
  action = null,
}: TitleOptions & { phrase: TimelineTitlePhrase }): TimelineTitle {
  const segments = renderTimelineTitlePhrase(
    phrase,
    ENGLISH_TIMELINE_TITLE_LANGUAGE,
  );
  return {
    phrase,
    segments,
    decorations,
    tone,
    action,
    plain: renderTitlePlain(segments, decorations),
  };
}

function segmentsTitle(
  segments: TimelineTitleSegment[],
  options: TitleOptions = {},
): TimelineTitle {
  return makeTitle({ ...options, phrase: { kind: "segments", segments } });
}

function templateTitle<Template extends TimelineTitleTemplate>(
  template: Template,
  slots: TimelineTitleSlots<Template>,
  {
    shimmer = false,
    accent,
    ...options
  }: TitleOptions & {
    shimmer?: boolean;
    accent?: TimelineTitleSegmentAccent;
  } = {},
): TimelineTitle {
  return makeTitle({
    ...options,
    phrase: {
      kind: "template",
      template,
      slots,
      style: { shimmer, ...(accent === undefined ? {} : { accent }) },
    },
  });
}

function displayStatus({
  approvalStatus,
  status,
}: DisplayStatusArgs): "waiting" | "denied" | TimelineRowStatus {
  if (approvalStatus === "waiting_for_approval") {
    return "waiting";
  }
  if (approvalStatus === "denied") {
    return "denied";
  }
  return status;
}

function presentationLabelSegment(
  presentation: TimelineRowPresentation,
  status: TimelineRowStatus,
  { truncate, owner }: { truncate: boolean; owner?: TimelineTitleLabelOwner },
): TimelineTitleSegment {
  const pending = status === "pending";
  return segment(
    pending ? presentation.label.pending : presentation.label.completed,
    {
      shimmer: pending,
      truncate,
      source: {
        kind: "label",
        scope: "presentation",
        ...(owner === undefined ? {} : { owner }),
      },
    },
  );
}

interface PresentedTitleArgs {
  presentation: TimelineRowPresentation;
  status: TimelineRowStatus;
  startedAt: number;
  completedAt: number | null;
  content?: string | null;
  plainContent?: string;
  em?: boolean;
  owner?: TimelineTitleLabelOwner;
}

function presentedTitle({
  presentation,
  status,
  startedAt,
  completedAt,
  content,
  plainContent,
  em = true,
  owner,
}: PresentedTitleArgs): TimelineTitle {
  const resolvedContent = content === undefined ? presentation.title : content;
  const label = presentationLabelSegment(presentation, status, {
    truncate: !resolvedContent,
    owner,
  });
  return segmentsTitle(
    resolvedContent
      ? [
          label,
          segment(resolvedContent, {
            em,
            truncate: true,
            ...(plainContent === undefined ? {} : { plainText: plainContent }),
          }),
        ]
      : [label],
    {
      decorations: presentedDecorations(
        presentation,
        status,
        startedAt,
        completedAt,
      ),
    },
  );
}

function presentedDecorations(
  presentation: TimelineRowPresentation,
  status: TimelineRowStatus,
  startedAt: number,
  completedAt: number | null,
): TimelineTitleDecoration[] {
  return [
    ...badgeDecorations({ presentation }),
    ...outcomeDecorations(status, startedAt, completedAt),
  ];
}

function outcomeDecorations(
  status: TimelineRowStatus,
  startedAt: number,
  completedAt: number | null,
): TimelineTitleDecoration[] {
  const durationMs = completedAt !== null ? completedAt - startedAt : null;
  if (status === "error" || status === "interrupted") {
    return [statusDecoration(status, durationMs)];
  }
  return filterNull([durationDecoration(startedAt, completedAt)]);
}

function describedCommandTitle(
  row: TimelineCommandWorkRow,
  description: string,
  status: TimelineRowStatus,
): TimelineTitle {
  return segmentsTitle(
    [segment(description, { shimmer: status === "pending", truncate: true })],
    {
      decorations: [
        ...badgeDecorations(row),
        ...outcomeDecorations(status, row.startedAt, row.completedAt),
      ],
    },
  );
}

function mapExecutionTitle(row: TimelineExecutionWorkRow): TimelineTitle {
  const status = displayStatus({
    approvalStatus: row.approvalStatus,
    status: row.status,
  });
  const isCommand = row.workKind === "command";
  const explorationTitle = isCommand
    ? mapSingleExplorationIntentTitle(row)
    : null;
  if (explorationTitle !== null) {
    return explorationTitle;
  }
  if (status !== "waiting" && status !== "denied") {
    if (isCommand && row.description !== null) {
      return describedCommandTitle(row, row.description, status);
    }
    if (!isCommand && row.presentation) {
      return presentedTitle({
        owner: { kind: "tool", name: row.toolName },
        presentation: row.presentation,
        status,
        startedAt: row.startedAt,
        completedAt: row.completedAt,
      });
    }
  }
  const content = isCommand
    ? row.command
    : formatToolCallCommand(row.toolName, row.toolArgs);
  const slots = { content: segment(content, { em: true, truncate: true }) };
  const badges = badgeDecorations(row);
  if (status === "waiting") {
    return templateTitle(
      isCommand
        ? "Waiting for approval to run {content}"
        : "Waiting for approval to use {content}",
      slots,
      { shimmer: true, decorations: badges },
    );
  }
  if (status === "denied") {
    return templateTitle("Permission denied: {content}", slots, {
      decorations: [
        ...badges,
        ...filterNull([durationDecoration(row.startedAt, row.completedAt)]),
      ],
    });
  }
  const decorations = [
    ...badges,
    ...outcomeDecorations(status, row.startedAt, row.completedAt),
  ];
  if (status === "pending") {
    return templateTitle(
      isCommand ? "Running {content}" : "Running tool: {content}",
      slots,
      { shimmer: true, decorations },
    );
  }
  return templateTitle(
    isCommand ? "Ran {content}" : "Ran tool {content}",
    slots,
    { decorations },
  );
}

function mapSingleExplorationIntentTitle(
  row: TimelineExplorationWorkRow,
): TimelineTitle | null {
  if (!hasTimelineExplorationIntent(row)) {
    return null;
  }
  const knownIntents = timelineRowActivityIntents(row).filter(isKnownIntent);
  const [intent] = knownIntents;
  if (intent === undefined || knownIntents.length !== 1) {
    return null;
  }
  const status = displayStatus({
    approvalStatus: row.workKind === "command" ? row.approvalStatus : null,
    status: row.status,
  });
  const badges = badgeDecorations(row);
  if (status === "denied" || status === "waiting") {
    const { template, slots } = activityIntentTitleParts(intent, { em: true });
    return status === "denied"
      ? templateTitle(`Permission denied: ${template}`, slots, {
          decorations: badges,
        })
      : templateTitle(`Waiting for approval to use ${template}`, slots, {
          shimmer: true,
          decorations: badges,
        });
  }
  return mapTimelineActivityIntentTitle({
    intent,
    pending: status === "pending",
    badges,
    ...(status === "error" || status === "interrupted"
      ? { failureStatus: status }
      : {}),
  });
}

function isKnownIntent(
  intent: TimelineActivityIntent,
): intent is TimelineKnownActivityIntent {
  return intent.type !== "unknown";
}

function activityIntentTitleParts(
  intent: TimelineKnownActivityIntent,
  { em }: { em: boolean },
) {
  const { template, values } = timelineActivityIntentPhrase({
    intent,
    pathMode: "compact",
  });
  const full = timelineActivityIntentPhrase({ intent, pathMode: "full" });
  const slot = (name: "path" | "query") => {
    const text = values[name] ?? "";
    return segment(text, {
      em,
      truncate: true,
      plainText: full.values[name] ?? text,
    });
  };
  return { template, slots: { path: slot("path"), query: slot("query") } };
}

const FILE_CHANGE_TEMPLATES = {
  created: {
    pending: "Creating {path}",
    completed: "Created {path}",
    error: "Failed to create {path}",
    interrupted: "Interrupted while creating {path}",
  },
  deleted: {
    pending: "Deleting {path}",
    completed: "Deleted {path}",
    error: "Failed to delete {path}",
    interrupted: "Interrupted while deleting {path}",
  },
  renamed: {
    pending: "Renaming {path}",
    completed: "Renamed {path}",
    error: "Failed to rename {path}",
    interrupted: "Interrupted while renaming {path}",
  },
  edited: {
    pending: "Editing {path}",
    completed: "Edited {path}",
    error: "Failed to edit {path}",
    interrupted: "Interrupted while editing {path}",
  },
} as const satisfies Record<
  FileChangeAction,
  Record<TimelineRowStatus, TimelineTitleTemplate>
>;

function mapFileChangeTitle(row: TimelineFileChangeWorkRow): TimelineTitle {
  const status = displayStatus({
    approvalStatus: row.approvalStatus,
    status: row.status,
  });
  const action = getFileChangeAction(row.change);
  const compactPath = formatFileChangePath({
    change: row.change,
    mode: "compact",
  });
  const fullPath = formatFileChangePath({ change: row.change, mode: "full" });
  const changedPath = row.change.movePath ?? row.change.path;
  const titleAction: TimelineTitleAction = {
    kind: isAbsoluteHostPath(changedPath)
      ? "open-local-file"
      : "open-file-diff",
    path: changedPath,
  };
  const pathSegment = segment(compactPath, {
    em: true,
    truncate: true,
    plainText: fullPath,
    accent: "file",
  });

  const diffStats = filterNull([diffStatsDecoration(row.change)]);
  if (status === "waiting") {
    return templateTitle(
      "Waiting for approval to edit {content}",
      { content: pathSegment },
      { shimmer: true, decorations: diffStats, action: titleAction },
    );
  }
  if (status === "denied") {
    return templateTitle(
      "Permission denied: {content}",
      { content: pathSegment },
      { decorations: diffStats, action: titleAction },
    );
  }
  return templateTitle(
    FILE_CHANGE_TEMPLATES[action][status],
    { path: pathSegment },
    {
      shimmer: status === "pending",
      decorations:
        status === "error"
          ? [statusDecoration("error", null)]
          : status === "interrupted"
            ? []
            : diffStats,
      action: titleAction,
    },
  );
}

function mapWebSearchTitle(row: TimelineWebSearchWorkRow): TimelineTitle {
  if (row.presentation) {
    return presentedTitle({
      presentation: row.presentation,
      status: row.status,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      content: row.queries.join(", "),
      em: false,
    });
  }
  const query = row.queries.join(", ");
  const options = {
    shimmer: row.status === "pending",
    decorations: settledDecorations(row),
  };
  return query.length === 0
    ? templateTitle(WEB_SEARCH_TEMPLATES[row.status].empty, {}, options)
    : templateTitle(
        WEB_SEARCH_TEMPLATES[row.status].query,
        { query: segment(query, { truncate: true }) },
        options,
      );
}

const WEB_SEARCH_TEMPLATES = {
  pending: {
    empty: "Running web search: web search",
    query: "Running web search: {query}",
  },
  completed: {
    empty: "Ran web search: web search",
    query: "Ran web search: {query}",
  },
  error: {
    empty: "Ran web search: web search",
    query: "Ran web search: {query}",
  },
  interrupted: {
    empty: "Interrupted web search: web search",
    query: "Interrupted web search: {query}",
  },
} as const satisfies Record<
  TimelineRowStatus,
  Record<"empty" | "query", TimelineTitleTemplate>
>;

function settledDecorations(row: {
  status: TimelineRowStatus;
  startedAt: number;
  completedAt: number | null;
}): TimelineTitleDecoration[] {
  return row.status === "pending"
    ? []
    : outcomeDecorations(row.status, row.startedAt, row.completedAt);
}

const WEB_FETCH_TEMPLATES = {
  pending: "Fetching: {url}",
  completed: "Fetched: {url}",
  error: "Fetched: {url}",
  interrupted: "Interrupted fetch: {url}",
} as const satisfies Record<TimelineRowStatus, TimelineTitleTemplate>;

const IMAGE_VIEW_TEMPLATES = {
  pending: "Viewing image: {path}",
  completed: "Viewed image: {path}",
  error: "Viewed image: {path}",
  interrupted: "Interrupted image view: {path}",
} as const satisfies Record<TimelineRowStatus, TimelineTitleTemplate>;

const IMAGE_GENERATION_TEMPLATES = {
  pending: "Generating image",
  completed: "Generated image",
  error: "Image generation failed",
  interrupted: "Interrupted image generation",
} as const satisfies Record<TimelineRowStatus, TimelineTitleTemplate>;

function mapWebFetchTitle(row: TimelineWebFetchWorkRow): TimelineTitle {
  if (row.presentation) {
    return presentedTitle({
      presentation: row.presentation,
      status: row.status,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      content: row.url,
      em: false,
    });
  }
  return templateTitle(
    WEB_FETCH_TEMPLATES[row.status],
    { url: segment(row.url, { truncate: true }) },
    {
      shimmer: row.status === "pending",
      decorations: settledDecorations(row),
    },
  );
}

function mapImageViewTitle(row: TimelineImageViewWorkRow): TimelineTitle {
  if (row.presentation) {
    return presentedTitle({
      presentation: row.presentation,
      status: row.status,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      content: fileNameFromPath(row.path),
      plainContent: row.path,
    });
  }
  return templateTitle(
    IMAGE_VIEW_TEMPLATES[row.status],
    {
      path: segment(fileNameFromPath(row.path), {
        plainText: row.path,
        truncate: true,
      }),
    },
    {
      shimmer: row.status === "pending",
      decorations: settledDecorations(row),
    },
  );
}

function mapImageGenerationTitle(
  row: TimelineImageGenerationWorkRow,
): TimelineTitle {
  if (row.presentation) {
    return presentedTitle({
      presentation: row.presentation,
      status: row.status,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
    });
  }
  return templateTitle(
    IMAGE_GENERATION_TEMPLATES[row.status],
    {},
    {
      shimmer: row.status === "pending",
      decorations:
        row.status === "error" || row.status === "interrupted"
          ? [statusDecoration(row.status, null)]
          : filterNull([durationDecoration(row.startedAt, row.completedAt)]),
    },
  );
}

const DELEGATION_TEMPLATES = {
  pending: {
    plain: "Running subagent: {description}",
    typed: "Running subagent: {description} ({type})",
  },
  completed: {
    plain: "Ran subagent: {description}",
    typed: "Ran subagent: {description} ({type})",
  },
  error: {
    plain: "Failed subagent: {description}",
    typed: "Failed subagent: {description} ({type})",
  },
  interrupted: {
    plain: "Interrupted subagent: {description}",
    typed: "Interrupted subagent: {description} ({type})",
  },
} as const satisfies Record<
  TimelineRowStatus,
  Record<"plain" | "typed", TimelineTitleTemplate>
>;

function mapDelegationTitle(row: TimelineViewDelegationWorkRow): TimelineTitle {
  const description = row.description ?? (row.output.trim() || row.toolName);
  if (row.presentation) {
    return presentedTitle({
      presentation: row.presentation,
      status: row.status,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      content: row.presentation.title ?? description,
    });
  }
  const templates = DELEGATION_TEMPLATES[row.status];
  const descriptionSegment = segment(description, { em: true, truncate: true });
  const options = {
    shimmer: row.status === "pending",
    decorations: filterNull([
      durationDecoration(row.startedAt, row.completedAt),
    ]),
  };
  return row.subagentType
    ? templateTitle(
        templates.typed,
        {
          description: descriptionSegment,
          type: segment(row.subagentType, { truncate: true }),
        },
        options,
      )
    : templateTitle(
        templates.plain,
        { description: descriptionSegment },
        options,
      );
}

const WORKFLOW_TEMPLATES = {
  pending: {
    plain: "Running workflow: {name}",
    agents: "Running workflow: {name} ({done}/{total} agents)",
  },
  completed: {
    plain: "Ran workflow: {name}",
    agents: "Ran workflow: {name} ({done}/{total} agents)",
  },
  error: {
    plain: "Failed workflow: {name}",
    agents: "Failed workflow: {name} ({done}/{total} agents)",
  },
  interrupted: {
    plain: "Interrupted workflow: {name}",
    agents: "Interrupted workflow: {name} ({done}/{total} agents)",
  },
} as const satisfies Record<
  TimelineRowStatus,
  Record<"plain" | "agents", TimelineTitleTemplate>
>;

const BACKGROUND_COMMAND_TEMPLATES = {
  pending: "Running background command: {description}",
  completed: "Ran background command: {description}",
  error: "Background command failed: {description}",
  interrupted: "Background command interrupted: {description}",
} as const satisfies Record<TimelineRowStatus, TimelineTitleTemplate>;

const BACKGROUND_AGENT_TEMPLATES = {
  pending: "Running background agent: {description}",
  completed: "Ran background agent: {description}",
  error: "Background agent failed: {description}",
  interrupted: "Background agent interrupted: {description}",
} as const satisfies Record<TimelineRowStatus, TimelineTitleTemplate>;

function mapWorkflowTitle(row: TimelineViewWorkflowWorkRow): TimelineTitle {
  const options = {
    shimmer: row.status === "pending",
    decorations: filterNull([
      durationDecoration(row.startedAt, row.completedAt),
    ]),
  };
  const isBackgroundCommand = isBackgroundCommandTaskType(row.taskType);
  if (isBackgroundCommand || isBackgroundAgentTaskType(row.taskType)) {
    const templates = isBackgroundCommand
      ? BACKGROUND_COMMAND_TEMPLATES
      : BACKGROUND_AGENT_TEMPLATES;
    return templateTitle(
      templates[row.status],
      { description: segment(row.description, { em: true, truncate: true }) },
      options,
    );
  }
  const templates = WORKFLOW_TEMPLATES[row.status];
  const name = segment(row.workflowName ?? row.description, {
    em: true,
    truncate: true,
  });
  const agents = row.workflow?.agents ?? [];
  if (agents.length === 0) {
    return templateTitle(templates.plain, { name }, options);
  }
  const done = agents.filter((agent) =>
    isSettledWorkflowAgentState(agent.state),
  ).length;
  return templateTitle(
    templates.agents,
    {
      name,
      done: segment(String(done)),
      total: segment(String(agents.length)),
    },
    options,
  );
}

function mapFileEditApprovalTitle(
  row: TimelineFileEditApprovalWorkRow,
): TimelineTitle {
  switch (row.lifecycle) {
    case "waiting":
      return templateTitle(
        "Waiting for approval to edit files",
        {},
        { shimmer: true },
      );
    case "denied":
      return templateTitle("Permission denied: file changes", {});
    default:
      return assertNever(row.lifecycle);
  }
}

const PERMISSION_GRANTED_TEMPLATES = {
  any: {
    plain: "Permission granted",
    tool: "Permission granted: {tool}",
  },
  turn: {
    plain: "Permission granted for this turn",
    tool: "Permission granted for this turn: {tool}",
  },
  session: {
    plain: "Permission granted for this session",
    tool: "Permission granted for this session: {tool}",
  },
} as const satisfies Record<
  "any" | NonNullable<TimelinePermissionGrantApprovalWorkRow["grantScope"]>,
  Record<"plain" | "tool", TimelineTitleTemplate>
>;

function mapPermissionGrantApprovalTitle(
  row: TimelinePermissionGrantApprovalWorkRow,
): TimelineTitle {
  const toolName = row.target.toolName;
  const reason =
    row.statusReason !== null && row.statusReason.trim().length > 0
      ? row.statusReason.trim()
      : null;
  const tool =
    toolName === null ? null : segment(toolName, { em: true, truncate: true });
  switch (row.lifecycle) {
    case "pending":
      return tool
        ? templateTitle(
            "Waiting for permission to use {tool}",
            { tool },
            { shimmer: true },
          )
        : templateTitle("Waiting for permissions", {}, { shimmer: true });
    case "resolving":
      return tool
        ? templateTitle(
            "Delivering permission to use {tool}",
            { tool },
            { shimmer: true },
          )
        : templateTitle("Delivering permissions", {}, { shimmer: true });
    case "granted": {
      const templates = PERMISSION_GRANTED_TEMPLATES[row.grantScope ?? "any"];
      return tool
        ? templateTitle(templates.tool, { tool })
        : templateTitle(templates.plain, {});
    }
    case "denied":
      return tool
        ? templateTitle("Permission denied: {content}", { content: tool })
        : templateTitle("Permission denied", {});
    case "interrupted": {
      if (reason === null) {
        return tool
          ? templateTitle("Permission grant interrupted: {tool}", { tool })
          : templateTitle("Permission grant interrupted", {});
      }
      const reasonSegment = segment(reason, { truncate: true });
      return tool
        ? templateTitle("Permission grant interrupted: {tool} ({reason})", {
            tool,
            reason: reasonSegment,
          })
        : templateTitle("Permission grant interrupted ({reason})", {
            reason: reasonSegment,
          });
    }
    default:
      return assertNever(row.lifecycle);
  }
}

function mapApprovalTitle(row: TimelineApprovalWorkRow): TimelineTitle {
  switch (row.approvalKind) {
    case "file-edit":
      return mapFileEditApprovalTitle(row);
    case "permission-grant":
      return mapPermissionGrantApprovalTitle(row);
    default:
      return assertNever(row);
  }
}

function singleQuestion(
  row: TimelineQuestionViewWorkRow,
): TimelineQuestionViewWorkRow["questions"][number] | null {
  return row.questions.length === 1 ? (row.questions[0] ?? null) : null;
}

function singleQuestionAnswerSummary(
  row: TimelineQuestionViewWorkRow,
  question: TimelineQuestionViewWorkRow["questions"][number],
): string | null {
  const answer = row.answers?.[question.id];
  if (!answer) {
    return null;
  }
  const parts = answer.selected.map((value) => {
    const option = question.options?.find(
      (candidate) => candidate.value === value,
    );
    return option?.label ?? value;
  });
  if (answer.freeText) {
    parts.push(answer.freeText);
  }
  const text = parts.join(", ");
  return text.length > 0 ? text : null;
}

function mapQuestionTitle(row: TimelineQuestionViewWorkRow): TimelineTitle {
  const question = singleQuestion(row);
  if (question === null) {
    const count = row.questions.length;
    const slots = {
      questions: segment(String(count), {
        em: true,
        source: { kind: "count", id: "questions", count },
      }),
    };
    switch (row.lifecycle) {
      case "pending":
        return templateTitle("Waiting for answers to {questions}", slots, {
          shimmer: true,
        });
      case "resolving":
        return templateTitle("Delivering answers to {questions}", slots, {
          shimmer: true,
        });
      case "answered":
        return templateTitle("Answered {questions}", slots);
      case "interrupted":
        return templateTitle("Asked {questions}", slots, {
          decorations: [statusDecoration("interrupted", null)],
        });
      default:
        return assertNever(row.lifecycle);
    }
  }
  const slots = {
    question: segment(question.prompt, { em: true, truncate: true }),
  };
  switch (row.lifecycle) {
    case "pending":
      return templateTitle("Waiting for answer {question}", slots, {
        shimmer: true,
      });
    case "resolving":
      return templateTitle("Delivering answer {question}", slots, {
        shimmer: true,
      });
    case "answered": {
      const answer = singleQuestionAnswerSummary(row, question);
      return answer
        ? templateTitle("Answered {question} — {answer}", {
            ...slots,
            answer: segment(answer, { truncate: true }),
          })
        : templateTitle("Answered {question}", slots);
    }
    case "interrupted":
      return templateTitle("Asked {question}", slots, {
        decorations: [statusDecoration("interrupted", null)],
      });
    default:
      return assertNever(row.lifecycle);
  }
}

function mapFormTitle(row: TimelineFormViewWorkRow): TimelineTitle {
  const { presentation } = row;
  const label = (status: "pending" | "completed") =>
    presentationLabelSegment(presentation, status, {
      truncate: true,
      owner: { kind: "form", name: row.title },
    });
  switch (row.lifecycle) {
    case "pending":
      return segmentsTitle([label("pending")]);
    case "submitted":
      return segmentsTitle([
        presentation.title === undefined
          ? label("completed")
          : segment(presentation.title, { truncate: true }),
      ]);
    case "cancelled":
      return segmentsTitle([label("completed")], {
        decorations: [statusDecoration("interrupted", null)],
      });
    default:
      return assertNever(row.lifecycle);
  }
}

function mapFileReadTitle(row: TimelineFileReadWorkRow): TimelineTitle {
  if (row.presentation) {
    return presentedTitle({
      presentation: row.presentation,
      status: row.status,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      content: formatTimelinePath({ path: row.path, mode: "compact" }),
      plainContent: row.path,
    });
  }
  return (
    mapSingleExplorationIntentTitle(row) ??
    templateTitle(
      row.status === "pending" ? "Reading {path}" : "Read {path}",
      { path: segment(row.path, { em: true, truncate: true }) },
      { shimmer: row.status === "pending" },
    )
  );
}

function presentedSearchTitle(
  row: TimelineSearchWorkRow,
  presentation: TimelineRowPresentation,
): TimelineTitle {
  const label = presentationLabelSegment(presentation, row.status, {
    truncate: false,
  });
  const options = {
    decorations: presentedDecorations(
      presentation,
      row.status,
      row.startedAt,
      row.completedAt,
    ),
  };
  const query = segment(row.query, { truncate: true });
  const path = row.path ? segment(row.path, { truncate: true }) : null;
  switch (row.mode) {
    case "content":
      return path
        ? templateTitle(
            "{label} for {query} in {path}",
            { label, query, path },
            options,
          )
        : templateTitle("{label} for {query}", { label, query }, options);
    case "path":
      return path
        ? templateTitle(
            "{label} matching {query} in {path}",
            { label, query, path },
            options,
          )
        : templateTitle("{label} matching {query}", { label, query }, options);
    case "list": {
      const directory = path ?? (row.query.length > 0 ? query : null);
      return directory
        ? templateTitle(
            "{label} in {path}",
            { label, path: directory },
            options,
          )
        : segmentsTitle([{ ...label, truncate: true }], options);
    }
    default:
      return assertNever(row.mode);
  }
}

function mapSearchTitle(row: TimelineSearchWorkRow): TimelineTitle {
  if (row.presentation) {
    return presentedSearchTitle(row, row.presentation);
  }
  return (
    mapSingleExplorationIntentTitle(row) ??
    templateTitle(
      row.status === "pending" ? "Searching files" : "Searched files",
      {},
      { shimmer: row.status === "pending" },
    )
  );
}

function activePlanStep(row: TimelinePlanStepsWorkRow): string | null {
  const active = row.steps.find((step) => step.status === "active");
  return active?.step ?? row.explanation;
}

function mapPlanStepsTitle(row: TimelinePlanStepsWorkRow): TimelineTitle {
  const content = activePlanStep(row);
  if (row.presentation) {
    return presentedTitle({
      presentation: row.presentation,
      status: row.status,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      content: row.presentation.title ?? content,
      em: false,
    });
  }
  const pending = row.status === "pending";
  const options = {
    shimmer: pending,
    decorations: filterNull([
      durationDecoration(row.startedAt, row.completedAt),
    ]),
  };
  if (content !== null) {
    return templateTitle(
      pending ? "Updating plan {step}" : "Updated plan {step}",
      { step: segment(content, { truncate: true }) },
      options,
    );
  }
  const completedSteps = row.steps.filter(
    (step) => step.status === "completed",
  ).length;
  return templateTitle(
    pending
      ? "Updating plan {completed}/{total} steps done"
      : "Updated plan {completed}/{total} steps done",
    {
      completed: segment(String(completedSteps), { truncate: true }),
      total: segment(String(row.steps.length)),
    },
    options,
  );
}

function mapExtensionTitle(row: TimelineExtensionWorkRow): TimelineTitle {
  return presentedTitle({
    presentation: row.presentation,
    status: row.status,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    em: false,
  });
}

function mapWorkTitle(
  row: TimelineViewWorkRow,
  options: BuildTimelineRowTitleOptions,
): TimelineTitle {
  const title = (() => {
    switch (row.workKind) {
      case "command":
      case "tool":
        return mapExecutionTitle(row);
      case "file-read":
        return mapFileReadTitle(row);
      case "search":
        return mapSearchTitle(row);
      case "plan-steps":
        return mapPlanStepsTitle(row);
      case "extension":
        return mapExtensionTitle(row);
      case "file-change":
        return mapFileChangeTitle(row);
      case "web-search":
        return mapWebSearchTitle(row);
      case "web-fetch":
        return mapWebFetchTitle(row);
      case "image-generation":
        return mapImageGenerationTitle(row);
      case "image-view":
        return mapImageViewTitle(row);
      case "delegation":
        return mapDelegationTitle(row);
      case "workflow":
        return mapWorkflowTitle(row);
      case "approval":
        return mapApprovalTitle(row);
      case "question":
        return mapQuestionTitle(row);
      case "form":
        return mapFormTitle(row);
      default:
        return assertNever(row);
    }
  })();
  if (options.workStyle === "default") {
    return title;
  }
  return {
    ...title,
    tone: "summary",
  };
}

function mapWorkSummaryTitle(
  row: TimelineWorkSummaryRow,
  options: BuildTimelineRowTitleOptions,
): TimelineTitle {
  const isActive =
    row.kind === "bundle-summary" && options.isActiveLatestBundle === true;
  const isBackground = options.summaryStyle === "background";
  return makeTitle({
    phrase: {
      kind: "counts",
      counts: buildTimelineWorkSummaryCounts(row, { active: isActive }),
      layout: isBackground ? "line" : "verb",
      style: {
        shimmer: isActive && !isBackground,
        ...(isActive || isBackground ? {} : { accent: "subtle" }),
      },
    },
    decorations: filterNull([summaryStatusDecoration(row)]),
    tone: isBackground ? "summary" : "default",
  });
}

function mapHiddenSummaryTitle(row: TimelineHiddenSummaryRow): TimelineTitle {
  return makeTitle({
    phrase: {
      kind: "counts",
      counts: [{ id: "hidden", count: row.children.length }],
      layout: "line",
      style: { shimmer: false, accent: "subtle" },
    },
    decorations: filterNull([summaryStatusDecoration(row)]),
    tone: "summary",
  });
}

function mapTurnTitle(row: TimelineViewTurnRow): TimelineTitle {
  const isPending = row.status === "pending";
  const durationDeco = isPending
    ? durationDecoration(row.startedAt, row.completedAt, { em: true })
    : completedTurnDurationDecoration(row.startedAt, row.completedAt);
  const hasCapturedDuration =
    !isPending && row.completedAt !== null && durationDeco !== null;
  if (hasCapturedDuration) {
    return templateTitle(
      "Worked for",
      {},
      { accent: "subtle", decorations: [durationDeco] },
    );
  }
  return isPending
    ? templateTitle(
        "Working",
        {},
        { shimmer: true, decorations: filterNull([durationDeco]) },
      )
    : templateTitle("Worked", {}, { accent: "subtle" });
}

function parentChangeThreadSegment(
  row: TimelineParentChangeSystemRow,
  name: string,
  shimmer: boolean,
): TimelineTitleSegment {
  return segment(name, {
    em: true,
    truncate: true,
    shimmer,
    ...(row.threadId.length > 0
      ? { link: { kind: "thread", threadId: row.threadId } }
      : {}),
  });
}

function parentChangeParentSegment(
  threadId: string | null,
  title: string | null,
): TimelineTitleSegment | null {
  if (threadId === null) {
    return null;
  }
  return segment(title ?? threadId, {
    em: true,
    truncate: true,
    link: { kind: "thread", threadId },
  });
}

function parentChangeThreadName(row: TimelineParentChangeSystemRow): string {
  const verb = OWNERSHIP_CHANGE_VERBS[row.parentChange.action];
  const parentTitle =
    row.parentChange.action === "release"
      ? row.parentChange.previousParentThreadTitle
      : row.parentChange.nextParentThreadTitle;
  const parent =
    parentTitle !== null && parentTitle.trim().length > 0
      ? parentTitle.trim()
      : "parent";
  const suffix = ` ${verb} ${parent}`;
  if (row.title.endsWith(suffix) && row.title.length > suffix.length) {
    return row.title.slice(0, row.title.length - suffix.length);
  }
  return row.threadId;
}

function mapParentChangeSystemTitle(
  row: TimelineParentChangeSystemRow,
): TimelineTitle {
  const assignment = row.parentChange;
  const shimmer = row.status === "pending";
  const threadSegment = parentChangeThreadSegment(
    row,
    parentChangeThreadName(row),
    shimmer,
  );
  const parentSegment =
    assignment.action === "release"
      ? parentChangeParentSegment(
          assignment.previousParentThreadId,
          assignment.previousParentThreadTitle,
        )
      : parentChangeParentSegment(
          assignment.nextParentThreadId,
          assignment.nextParentThreadTitle,
        );

  const decorations: TimelineTitleDecoration[] = (() => {
    switch (row.status) {
      case "error":
        return [statusDecoration("error", null, { emphasis: true })];
      case "interrupted":
        return [statusDecoration("interrupted", null)];
      case "pending":
      case "completed":
        return [];
      default:
        return assertNever(row.status);
    }
  })();

  const verb = OWNERSHIP_CHANGE_VERBS[assignment.action];
  const options = { shimmer, accent: "muted", decorations } as const;
  return parentSegment === null
    ? templateTitle(
        `{thread} ${verb} parent`,
        { thread: threadSegment },
        options,
      )
    : templateTitle(
        `{thread} ${verb} {parent}`,
        { thread: threadSegment, parent: parentSegment },
        options,
      );
}

function mapSystemTitle(row: TimelineSystemViewRow): TimelineTitle {
  const hasError = row.systemKind === "error" || row.status === "error";
  if (row.systemKind === "operation" && row.operationKind === "parent-change") {
    return mapParentChangeSystemTitle(row);
  }
  const isReasoning =
    row.systemKind === "operation" && row.operationKind === "reasoning";
  const isCompaction =
    row.systemKind === "operation" && row.operationKind === "compaction";
  const decorations: TimelineTitleDecoration[] = hasError
    ? [statusDecoration("error", null, { emphasis: true })]
    : isReasoning ||
        (isCompaction &&
          (row.status === "pending" || row.status === "completed"))
      ? filterNull([durationDecoration(row.startedAt, row.completedAt)])
      : [];
  const shimmer = row.status === "pending";
  if (isReasoning) {
    return shimmer
      ? templateTitle("Thinking…", {}, { shimmer, decorations })
      : templateTitle("Thought", {}, { decorations });
  }
  return segmentsTitle(
    [
      segment(isCompaction && shimmer ? addEllipsis(row.title) : row.title, {
        shimmer,
        truncate: true,
        source: { kind: "label", scope: "system" },
      }),
    ],
    { decorations },
  );
}

function addEllipsis(text: string): string {
  return `${text}…`;
}

function mapConversationTitle(row: TimelineConversationViewRow): TimelineTitle {
  return templateTitle(row.role === "user" ? "User" : "Assistant", {});
}

function mapTimelineActivityIntentTitle({
  intent,
  pending,
  failureStatus,
  badges,
}: BuildTimelineActivityIntentTitleArgs): TimelineTitle {
  const { template, slots } = activityIntentTitleParts(intent, { em: false });
  const decorations = [
    ...badges,
    ...(failureStatus ? [statusDecoration(failureStatus, null)] : []),
  ];
  return templateTitle(activityIntentTemplate(template, pending), slots, {
    shimmer: pending,
    decorations,
  });
}

export function buildTimelineActivityIntentTitles(
  row: TimelineExplorationWorkRow,
): TimelineActivityIntentTitle[] {
  if (!hasTimelineExplorationIntent(row)) {
    return [];
  }

  let lastEmittedKey: string | null = null;
  const titles: TimelineActivityIntentTitle[] = [];
  const badges = badgeDecorations(row);
  const failureStatus =
    row.status === "error"
      ? "error"
      : row.status === "interrupted"
        ? "interrupted"
        : undefined;

  timelineRowActivityIntents(row).forEach((intent, index) => {
    if (intent.type === "unknown") {
      return;
    }
    const dedupeKey = getTimelineActivityIntentDetailDedupeKey(intent);
    if (dedupeKey !== null && dedupeKey === lastEmittedKey) {
      return;
    }
    titles.push({
      id: `${row.id}:activity-intent:${index}`,
      intent,
      intentType: intent.type,
      title: mapTimelineActivityIntentTitle({
        intent,
        pending: row.status === "pending",
        badges: titles.length === 0 ? badges : [],
        ...(failureStatus ? { failureStatus } : {}),
      }),
    });
    lastEmittedKey = dedupeKey;
  });

  return titles;
}

function isUserConversationRow(row: ThreadTimelineViewRow): boolean {
  return row.kind === "conversation" && row.role === "user";
}

export function findTimelineFrontierRow(
  rows: readonly ThreadTimelineViewRow[],
): ThreadTimelineViewRow | null {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (!row) continue;
    if (isUserConversationRow(row)) continue;
    return row;
  }
  return null;
}

export function findActiveLatestBundleId(
  rows: readonly ThreadTimelineViewRow[],
): string | null {
  const frontier = findTimelineFrontierRow(rows);
  return frontier?.kind === "bundle-summary" ? frontier.id : null;
}

export function buildTimelineRowTitle(
  row: ThreadTimelineViewRow,
  options: BuildTimelineRowTitleOptions,
): TimelineTitle {
  switch (row.kind) {
    case "conversation":
      return mapConversationTitle(row);
    case "system":
      return mapSystemTitle(row);
    case "work":
      return mapWorkTitle(row, options);
    case "bundle-summary":
    case "step-summary":
      return mapWorkSummaryTitle(row, options);
    case "hidden-summary":
      return mapHiddenSummaryTitle(row);
    case "turn":
      return mapTurnTitle(row);
    default:
      return assertNever(row);
  }
}
