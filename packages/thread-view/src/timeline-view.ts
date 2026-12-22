import type {
  TimelineActivityIntent,
  TimelineCommandWorkRow,
  TimelineConversationRow,
  TimelineDelegationWorkRow,
  TimelineFileChangeWorkRow,
  TimelineRow,
  TimelineRowBase,
  TimelineRowStatus,
  TimelineSystemRow,
  TimelineTurnRow,
  TimelineWorkRow,
} from "@pult/server-contract";
import type { ToolTimelineDetail } from "@pult/domain";
import { assertNever } from "./assert-never.js";
import { toolTimelineDetailLevelForWorkRow } from "./tool-timeline-detail.js";
import { parseSentThreadMessage } from "./tool-call-parsing.js";
import {
  getFileChangeAction,
  type FileChangeAction,
} from "./file-change-summary.js";
import {
  ENGLISH_TIMELINE_TITLE_LANGUAGE,
  joinTitleCounts,
  type TimelineTitleCount,
  type TimelineTitleCountId,
} from "./timeline-title-phrases.js";
import {
  getTimelineActivityIntentDetailDedupeKey,
  hasTimelineExplorationIntent,
  timelineRowActivityIntents,
  type TimelineExplorationWorkRow,
} from "./timeline-activity-intents.js";

export interface TimelineViewDelegationWorkRow extends Omit<
  TimelineDelegationWorkRow,
  "childRows"
> {
  childRows: ThreadTimelineViewRow[] | null;
  inClosedStep?: boolean;
}

type TimelineViewLeafWorkRow = Exclude<
  TimelineWorkRow,
  TimelineDelegationWorkRow
> & {
  inClosedStep?: boolean;
};

export type TimelineViewWorkRow =
  | TimelineViewLeafWorkRow
  | TimelineViewDelegationWorkRow;

export type TimelineQuestionViewWorkRow = Extract<
  TimelineViewWorkRow,
  { workKind: "question" }
>;
export type TimelineViewWorkflowWorkRow = Extract<
  TimelineViewWorkRow,
  { workKind: "workflow" }
>;

type TimelineViewSourceRow =
  | TimelineConversationRow
  | TimelineViewWorkRow
  | TimelineSystemRow;

type TimelineReasoningSummaryChild = Extract<
  TimelineSystemRow,
  { systemKind: "operation" }
> & {
  operationKind: "reasoning";
  status: "completed";
};

export type TimelineWorkSummaryChild =
  | TimelineViewWorkRow
  | TimelineReasoningSummaryChild;

export interface TimelineStepSummaryRow extends TimelineRowBase {
  kind: "step-summary";
  status: TimelineRowStatus;
  children: TimelineWorkSummaryChild[];
}

export interface TimelineBundleSummaryRow extends TimelineRowBase {
  kind: "bundle-summary";
  status: TimelineRowStatus;
  children: TimelineWorkSummaryChild[];
}

export type TimelineWorkSummaryRow =
  | TimelineStepSummaryRow
  | TimelineBundleSummaryRow;

export interface TimelineHiddenSummaryRow extends TimelineRowBase {
  kind: "hidden-summary";
  status: TimelineRowStatus;
  children: TimelineViewWorkRow[];
}

export interface TimelineViewTurnRow extends Omit<TimelineTurnRow, "children"> {
  children: ThreadTimelineViewRow[] | null;
}

export type ThreadTimelineViewRow =
  | TimelineViewSourceRow
  | TimelineWorkSummaryRow
  | TimelineHiddenSummaryRow
  | TimelineViewTurnRow;

type TimelineExplorationKind = "files" | "searches" | "lists";

interface TimelineWorkSummaryCounts {
  commands: number;
  createdFiles: number;
  deletedFiles: number;
  delegations: number;
  editedFiles: number;
  extensions: number;
  fileChanges: number;
  files: number;
  lists: number;
  planUpdates: number;
  renamedFiles: number;
  searches: number;
  tools: number;
  webFetches: number;
  webSearches: number;
  imageGenerations: number;
  imageViews: number;
  explorationKindOrder: readonly TimelineExplorationKind[];
}

type TimelineWorkSummaryCategory =
  | "commands"
  | "delegations"
  | "exploration"
  | "extensions"
  | "fileChanges"
  | "imageGenerations"
  | "imageViews"
  | "planUpdates"
  | "tools"
  | "webResearch";

interface TimelineWorkSummaryRange extends TimelineRowBase {
  status: TimelineRowStatus;
}

function getExploredFileIdentity(
  intent: TimelineCommandWorkRow["activityIntents"][number],
): string | null {
  switch (intent.type) {
    case "read":
      return intent.path ?? intent.name;
    case "list_files":
    case "search":
    case "unknown":
      return null;
    default:
      return assertNever(intent);
  }
}

function countExplorationIntents(
  row: TimelineExplorationWorkRow,
  counts: TimelineWorkSummaryCounts,
  exploredFileIdentities: Set<string>,
  noteExplorationKind: (kind: TimelineExplorationKind) => void,
): void {
  for (const intent of timelineRowActivityIntents(row)) {
    switch (intent.type) {
      case "read": {
        const identity = getExploredFileIdentity(intent);
        if (identity) {
          exploredFileIdentities.add(identity);
          noteExplorationKind("files");
        }
        break;
      }
      case "list_files":
        counts.lists += 1;
        noteExplorationKind("lists");
        break;
      case "search":
        counts.searches += 1;
        noteExplorationKind("searches");
        break;
      case "unknown":
        break;
      default:
        assertNever(intent);
    }
  }
}

function getFileChangeIdentity(row: TimelineFileChangeWorkRow): string {
  return row.change.movePath ?? row.change.path;
}

function summarizeTimelineWork(
  rows: readonly TimelineViewWorkRow[],
): TimelineWorkSummaryCounts {
  const explorationKindOrder: TimelineExplorationKind[] = [];
  const seenExplorationKinds = new Set<TimelineExplorationKind>();
  const noteExplorationKind = (kind: TimelineExplorationKind) => {
    if (!seenExplorationKinds.has(kind)) {
      seenExplorationKinds.add(kind);
      explorationKindOrder.push(kind);
    }
  };

  const counts: TimelineWorkSummaryCounts = {
    commands: 0,
    createdFiles: 0,
    deletedFiles: 0,
    delegations: 0,
    editedFiles: 0,
    extensions: 0,
    fileChanges: 0,
    files: 0,
    lists: 0,
    planUpdates: 0,
    renamedFiles: 0,
    searches: 0,
    tools: 0,
    webFetches: 0,
    webSearches: 0,
    imageGenerations: 0,
    imageViews: 0,
    explorationKindOrder,
  };
  const exploredFileIdentities = new Set<string>();
  const createdFileIdentities = new Set<string>();
  const deletedFileIdentities = new Set<string>();
  const editedFileIdentities = new Set<string>();
  const renamedFileIdentities = new Set<string>();

  for (const row of rows) {
    switch (row.workKind) {
      case "command":
        if (hasTimelineExplorationIntent(row)) {
          countExplorationIntents(
            row,
            counts,
            exploredFileIdentities,
            noteExplorationKind,
          );
        } else {
          counts.commands += 1;
        }
        break;
      case "tool":
        counts.tools += 1;
        break;
      case "file-read":
      case "search":
        countExplorationIntents(
          row,
          counts,
          exploredFileIdentities,
          noteExplorationKind,
        );
        break;
      case "plan-steps":
        counts.planUpdates += 1;
        break;
      case "extension":
        counts.extensions += 1;
        break;
      case "file-change":
        switch (getFileChangeAction(row.change)) {
          case "created":
            createdFileIdentities.add(getFileChangeIdentity(row));
            break;
          case "deleted":
            deletedFileIdentities.add(getFileChangeIdentity(row));
            break;
          case "edited":
            editedFileIdentities.add(getFileChangeIdentity(row));
            break;
          case "renamed":
            renamedFileIdentities.add(getFileChangeIdentity(row));
            break;
        }
        break;
      case "web-fetch":
        counts.webFetches += 1;
        break;
      case "web-search":
        counts.webSearches += Math.max(1, row.queries.length);
        break;
      case "image-generation":
        counts.imageGenerations += 1;
        break;
      case "image-view":
        counts.imageViews += 1;
        break;
      case "delegation":
        counts.delegations += 1;
        break;
      case "question":
      case "form":
      case "approval":
      case "workflow":
        break;
      default:
        assertNever(row);
    }
  }

  counts.files = exploredFileIdentities.size;
  counts.createdFiles = createdFileIdentities.size;
  counts.deletedFiles = deletedFileIdentities.size;
  counts.editedFiles = editedFileIdentities.size;
  counts.renamedFiles = renamedFileIdentities.size;
  counts.fileChanges =
    counts.createdFiles +
    counts.deletedFiles +
    counts.editedFiles +
    counts.renamedFiles;
  return counts;
}

const EXPLORATION_COUNT_IDS = {
  files: { active: "filesExploring", completed: "filesExplored" },
  searches: { active: "searchesExploring", completed: "searchesExplored" },
  lists: { active: "listsExploring", completed: "listsExplored" },
} as const satisfies Record<
  TimelineExplorationKind,
  Record<"active" | "completed", TimelineTitleCountId>
>;

function sharedVerbCounts(
  counts: readonly TimelineTitleCount[],
): TimelineTitleCount[] {
  return counts
    .filter(({ count }) => count > 0)
    .map((count, index) =>
      index === 0 ? count : { ...count, continued: true },
    );
}

function explorationCounts(
  counts: TimelineWorkSummaryCounts,
  active: boolean,
): TimelineTitleCount[] {
  return sharedVerbCounts(
    counts.explorationKindOrder.map((kind) => ({
      id: EXPLORATION_COUNT_IDS[kind][active ? "active" : "completed"],
      count: counts[kind],
    })),
  );
}

function approvalStatusCounts(
  rows: readonly TimelineViewWorkRow[],
): TimelineTitleCount[] | null {
  let status: "waiting_for_approval" | "denied" | null = null;
  let commands = 0;
  let fileChanges = 0;
  let tools = 0;

  for (const row of rows) {
    let rowApprovalStatus: "waiting_for_approval" | "denied";
    switch (row.workKind) {
      case "command":
        if (row.approvalStatus === null) {
          return null;
        }
        rowApprovalStatus = row.approvalStatus;
        commands += 1;
        break;
      case "file-change":
        if (row.approvalStatus === null) {
          return null;
        }
        rowApprovalStatus = row.approvalStatus;
        fileChanges += 1;
        break;
      case "tool":
        if (row.approvalStatus === null) {
          return null;
        }
        rowApprovalStatus = row.approvalStatus;
        tools += 1;
        break;
      case "approval":
      case "question":
      case "form":
      case "delegation":
      case "extension":
      case "file-read":
      case "image-generation":
      case "image-view":
      case "plan-steps":
      case "search":
      case "web-fetch":
      case "web-search":
      case "workflow":
        return null;
      default:
        assertNever(row);
    }

    if (status === null) {
      status = rowApprovalStatus;
    } else if (status !== rowApprovalStatus) {
      return null;
    }
  }

  if (status === null) {
    return null;
  }

  return sharedVerbCounts(
    status === "denied"
      ? [
          { id: "commandsDenied", count: commands },
          { id: "fileChangesDenied", count: fileChanges },
          { id: "toolsDenied", count: tools },
        ]
      : [
          { id: "commandsWaiting", count: commands },
          { id: "fileChangesWaiting", count: fileChanges },
          { id: "toolsWaiting", count: tools },
        ],
  );
}

function getTimelineWorkSummaryCategory(
  row: TimelineViewWorkRow,
): TimelineWorkSummaryCategory | null {
  switch (row.workKind) {
    case "command":
      return hasTimelineExplorationIntent(row) ? "exploration" : "commands";
    case "tool":
      return "tools";
    case "file-read":
    case "search":
      return "exploration";
    case "plan-steps":
      return "planUpdates";
    case "extension":
      return "extensions";
    case "file-change":
      return "fileChanges";
    case "web-fetch":
    case "web-search":
      return "webResearch";
    case "image-generation":
      return "imageGenerations";
    case "image-view":
      return "imageViews";
    case "delegation":
      return "delegations";
    case "approval":
    case "question":
    case "form":
    case "workflow":
      return null;
    default:
      return assertNever(row);
  }
}

function getOrderedSummaryCategories(
  rows: readonly TimelineViewWorkRow[],
): TimelineWorkSummaryCategory[] {
  const categories: TimelineWorkSummaryCategory[] = [];
  for (const row of rows) {
    const category = getTimelineWorkSummaryCategory(row);
    if (category && !categories.includes(category)) {
      categories.push(category);
    }
  }
  return categories;
}

const FILE_CHANGE_COUNT_IDS = {
  created: { active: "filesCreating", completed: "filesCreated" },
  deleted: { active: "filesDeleting", completed: "filesDeleted" },
  edited: { active: "filesEditing", completed: "filesEdited" },
  renamed: { active: "filesRenaming", completed: "filesRenamed" },
} as const satisfies Record<
  FileChangeAction,
  Record<"active" | "completed", TimelineTitleCountId>
>;

function fileChangeCounts(
  counts: TimelineWorkSummaryCounts,
  phase: "active" | "completed",
): TimelineTitleCount[] {
  const present = (
    [
      ["created", counts.createdFiles],
      ["deleted", counts.deletedFiles],
      ["edited", counts.editedFiles],
      ["renamed", counts.renamedFiles],
    ] as const
  ).filter(([, count]) => count > 0);
  const [only] = present;
  return countWhenPositive(
    FILE_CHANGE_COUNT_IDS[
      only !== undefined && present.length === 1 ? only[0] : "edited"
    ][phase],
    counts.fileChanges,
  );
}

function countWhenPositive(
  id: TimelineTitleCountId,
  count: number,
): TimelineTitleCount[] {
  return count > 0 ? [{ id, count }] : [];
}

function summaryCounts(
  category: TimelineWorkSummaryCategory,
  counts: TimelineWorkSummaryCounts,
  active: boolean,
): TimelineTitleCount[] {
  switch (category) {
    case "exploration":
      return explorationCounts(counts, active);
    case "commands":
      return countWhenPositive(
        active ? "commandsRunning" : "commandsRan",
        counts.commands,
      );
    case "fileChanges":
      return fileChangeCounts(counts, active ? "active" : "completed");
    case "webResearch":
      return webResearchCounts(counts, active);
    case "imageGenerations":
      return countWhenPositive(
        active ? "imagesGenerating" : "imagesGenerated",
        counts.imageGenerations,
      );
    case "imageViews":
      return countWhenPositive(
        active ? "imagesViewing" : "imagesViewed",
        counts.imageViews,
      );
    case "delegations":
      return countWhenPositive(
        active ? "subagentsRunning" : "subagentsRan",
        counts.delegations,
      );
    case "tools":
      return countWhenPositive(
        active ? "toolsRunning" : "toolsRan",
        counts.tools,
      );
    case "planUpdates":
      return countWhenPositive(
        active ? "planUpdating" : "planUpdated",
        counts.planUpdates,
      );
    case "extensions":
      return countWhenPositive(
        active ? "pluginStepsRunning" : "pluginStepsRan",
        counts.extensions,
      );
    default:
      return assertNever(category);
  }
}

function webResearchCounts(
  counts: TimelineWorkSummaryCounts,
  active: boolean,
): TimelineTitleCount[] {
  return sharedVerbCounts([
    {
      id: active ? "searchQueriesResearching" : "searchQueriesResearched",
      count: counts.webSearches,
    },
    {
      id: active ? "webPagesResearching" : "webPagesResearched",
      count: counts.webFetches,
    },
  ]);
}

export function buildTimelineWorkSummaryCounts(
  row: TimelineWorkSummaryRow,
  { active }: { active: boolean } = { active: false },
): TimelineTitleCount[] {
  const work = row.children.filter((child) => child.kind === "work");
  const approvalCounts = approvalStatusCounts(work);
  if (approvalCounts !== null) {
    return approvalCounts;
  }
  const counts = summarizeTimelineWork(work);
  const summary = getOrderedSummaryCategories(work).flatMap((category) =>
    summaryCounts(category, counts, active),
  );
  return summary.length > 0
    ? summary
    : [{ id: active ? "working" : "worked", count: 0 }];
}

export function buildTimelineWorkSummaryLabel(
  row: TimelineWorkSummaryRow,
  options: { active: boolean } = { active: false },
): string {
  return joinTitleCounts(
    buildTimelineWorkSummaryCounts(row, options),
    ENGLISH_TIMELINE_TITLE_LANGUAGE,
  );
}

function mergeTimelineStatus(
  left: TimelineRowStatus,
  right: TimelineRowStatus,
): TimelineRowStatus {
  if (left === "error" || right === "error") {
    return "error";
  }
  if (left === "pending" || right === "pending") {
    return "pending";
  }
  if (left === "interrupted" || right === "interrupted") {
    return "interrupted";
  }
  return "completed";
}

function summarizeRange(
  children: readonly TimelineWorkSummaryChild[],
): TimelineWorkSummaryRange {
  const first = children[0];
  if (!first) {
    throw new Error("Cannot summarize an empty timeline activity run");
  }

  let sourceSeqStart = first.sourceSeqStart;
  let sourceSeqEnd = first.sourceSeqEnd;
  let startedAt = first.startedAt;
  let createdAt = first.createdAt;
  let turnId = first.turnId;
  let status = first.status;

  for (const child of children) {
    sourceSeqStart = Math.min(sourceSeqStart, child.sourceSeqStart);
    sourceSeqEnd = Math.max(sourceSeqEnd, child.sourceSeqEnd);
    startedAt = Math.min(startedAt, child.startedAt);
    createdAt = Math.max(createdAt, child.createdAt);
    status = mergeTimelineStatus(status, child.status);
    if (turnId !== child.turnId) {
      turnId = null;
    }
  }

  return {
    id: [first.threadId, turnId ?? "thread", "work-summary", first.id].join(
      ":",
    ),
    threadId: first.threadId,
    turnId,
    sourceSeqStart,
    sourceSeqEnd,
    startedAt,
    createdAt,
    status,
  };
}

function isSummarizableActivityRow(
  row: ThreadTimelineViewRow,
): row is TimelineWorkSummaryChild {
  if (
    row.kind === "system" &&
    row.systemKind === "operation" &&
    row.operationKind === "reasoning" &&
    row.status === "completed"
  ) {
    return true;
  }
  return (
    row.kind === "work" &&
    row.workKind !== "approval" &&
    row.workKind !== "question" &&
    row.workKind !== "workflow" &&
    (row.workKind !== "command" || parseSentThreadMessage(row) === null)
  );
}

function isTimelineStepBoundary(row: ThreadTimelineViewRow): boolean {
  if (row.kind !== "conversation") return false;
  if (row.role === "user" && row.turnRequest.status === "pending") {
    return false;
  }
  return true;
}

function rowConcept(row: TimelineViewWorkRow): TimelineWorkSummaryCategory {
  switch (row.workKind) {
    case "command":
      return hasTimelineExplorationIntent(row) ? "exploration" : "commands";
    case "tool":
      return "tools";
    case "file-read":
    case "search":
      return "exploration";
    case "plan-steps":
      return "planUpdates";
    case "extension":
      return "extensions";
    case "file-change":
      return "fileChanges";
    case "delegation":
      return "delegations";
    case "web-search":
    case "web-fetch":
      return "webResearch";
    case "image-generation":
      return "imageGenerations";
    case "image-view":
      return "imageViews";
    case "approval":
    case "question":
    case "form":
    case "workflow":
      return "tools";
    default:
      return assertNever(row);
  }
}

function dedupeBundleChildIntents(
  children: TimelineWorkSummaryChild[],
): TimelineWorkSummaryChild[] {
  let lastEmittedKey: string | null = null;
  const out: TimelineWorkSummaryChild[] = [];
  for (const child of children) {
    if (child.kind === "system") {
      lastEmittedKey = null;
      out.push(child);
      continue;
    }
    if (child.workKind === "file-read" || child.workKind === "search") {
      const [intent] = timelineRowActivityIntents(child);
      const key = intent
        ? getTimelineActivityIntentDetailDedupeKey(intent)
        : null;
      if (key !== null && key === lastEmittedKey) {
        continue;
      }
      lastEmittedKey = key;
      out.push(child);
      continue;
    }
    if (child.workKind !== "command" || child.activityIntents.length === 0) {
      lastEmittedKey = null;
      out.push(child);
      continue;
    }
    const wasExploration = hasTimelineExplorationIntent(child);
    const filtered: TimelineActivityIntent[] = [];
    for (const intent of child.activityIntents) {
      if (intent.type === "unknown") {
        filtered.push(intent);
        continue;
      }
      const key = getTimelineActivityIntentDetailDedupeKey(intent);
      if (key !== null && key === lastEmittedKey) {
        continue;
      }
      filtered.push(intent);
      lastEmittedKey = key;
    }
    if (filtered.length === child.activityIntents.length) {
      out.push(child);
      continue;
    }
    if (
      wasExploration &&
      !filtered.some((intent) => intent.type !== "unknown")
    ) {
      continue;
    }
    out.push({ ...child, activityIntents: filtered });
  }
  return out;
}

function buildStepSummaryRow(
  children: TimelineWorkSummaryChild[],
): TimelineStepSummaryRow {
  const dedupedChildren = dedupeBundleChildIntents(children);
  return {
    ...summarizeRange(dedupedChildren),
    kind: "step-summary",
    children: dedupedChildren,
  };
}

function buildBundleSummaryRow(
  children: TimelineWorkSummaryChild[],
): TimelineBundleSummaryRow {
  const dedupedChildren = dedupeBundleChildIntents(children);
  return {
    ...summarizeRange(dedupedChildren),
    kind: "bundle-summary",
    children: dedupedChildren,
  };
}

function buildHiddenSummaryRow(
  children: TimelineViewWorkRow[],
): TimelineHiddenSummaryRow {
  const range = summarizeRange(children);
  return {
    ...range,
    id: range.id.replace(":work-summary:", ":hidden-summary:"),
    kind: "hidden-summary",
    children,
  };
}

function hiddenSummaryRows(
  hidden: TimelineViewWorkRow[],
): ThreadTimelineViewRow[] {
  return hidden.length === 0 ? [] : [buildHiddenSummaryRow(hidden)];
}

function closeOpenStepAtBoundary(
  work: TimelineWorkSummaryChild[],
): ThreadTimelineViewRow[] {
  if (work.length === 0) return [];
  if (!work.some((row) => row.kind === "work")) return work;
  if (work.length === 1) {
    return work.map((row) =>
      row.kind === "work" ? { ...row, inClosedStep: true } : row,
    );
  }
  return [buildStepSummaryRow(work)];
}

function flushOpenStepAsBundles(
  work: TimelineWorkSummaryChild[],
): ThreadTimelineViewRow[] {
  if (work.length === 0) return [];

  interface Group {
    concept: TimelineWorkSummaryCategory;
    rows: TimelineWorkSummaryChild[];
  }

  const groups: Group[] = [];
  const leadingThoughts: TimelineWorkSummaryChild[] = [];
  for (const row of work) {
    if (row.kind === "system") {
      const last = groups[groups.length - 1];
      if (last) last.rows.push(row);
      else leadingThoughts.push(row);
      continue;
    }
    const concept = rowConcept(row);
    const last = groups[groups.length - 1];
    if (last && last.concept === concept) {
      last.rows.push(row);
    } else {
      groups.push({ concept, rows: [...leadingThoughts.splice(0), row] });
    }
  }

  const out: ThreadTimelineViewRow[] = [...leadingThoughts];
  for (const group of groups) {
    if (group.rows.length === 1) {
      out.push(group.rows[0]!);
    } else {
      out.push(buildBundleSummaryRow(group.rows));
    }
  }
  return out;
}

type TimelineViewRowsCache = WeakMap<
  readonly TimelineRow[],
  ThreadTimelineViewRow[]
>;

export function createTimelineViewRowsCache(): TimelineViewRowsCache {
  return new WeakMap();
}

function toTimelineViewWorkRow(
  row: TimelineWorkRow,
  cache: TimelineViewRowsCache,
  toolTimelineDetail: ToolTimelineDetail | undefined,
): TimelineViewWorkRow {
  if (row.workKind !== "delegation") {
    return row;
  }

  const closedScope = row.status !== "pending";
  return {
    ...row,
    childRows:
      row.childRows === null
        ? null
        : buildTimelineViewRows(row.childRows, {
            cache,
            closedScope,
            toolTimelineDetail,
          }),
  };
}

function toTimelineViewRow(
  row: TimelineRow,
  cache: TimelineViewRowsCache,
  toolTimelineDetail: ToolTimelineDetail | undefined,
): ThreadTimelineViewRow {
  switch (row.kind) {
    case "conversation":
    case "system":
      return row;
    case "work":
      return toTimelineViewWorkRow(row, cache, toolTimelineDetail);
    case "turn":
      return {
        ...row,
        children: row.children
          ? buildTimelineViewRows(row.children, {
              cache,
              closedScope: true,
              toolTimelineDetail,
            })
          : null,
      };
    default:
      return assertNever(row);
  }
}

export interface BuildTimelineViewRowsOptions {
  closedScope?: boolean;
  cache?: TimelineViewRowsCache;
  toolTimelineDetail?: ToolTimelineDetail;
}

function isHiddenToolRow(
  row: ThreadTimelineViewRow,
  toolTimelineDetail: ToolTimelineDetail | undefined,
): row is TimelineViewWorkRow {
  return (
    toolTimelineDetail !== undefined &&
    row.kind === "work" &&
    toolTimelineDetailLevelForWorkRow(row, toolTimelineDetail) === "hidden"
  );
}

export function buildTimelineViewRows(
  rows: readonly TimelineRow[],
  options: BuildTimelineViewRowsOptions = {},
): ThreadTimelineViewRow[] {
  const cache = options.cache;
  if (cache) {
    const cached = cache.get(rows);
    if (cached) return cached;
  }
  const { toolTimelineDetail } = options;
  const childCache = cache ?? createTimelineViewRowsCache();
  const viewRows = rows.map((row) =>
    toTimelineViewRow(row, childCache, toolTimelineDetail),
  );
  const result: ThreadTimelineViewRow[] = [];
  let openStep: TimelineWorkSummaryChild[] = [];
  let openHidden: TimelineViewWorkRow[] = [];

  for (const row of viewRows) {
    if (isHiddenToolRow(row, toolTimelineDetail)) {
      openHidden.push(row);
      continue;
    }
    if (isSummarizableActivityRow(row)) {
      openStep.push(row);
      continue;
    }
    if (isTimelineStepBoundary(row)) {
      result.push(...closeOpenStepAtBoundary(openStep));
      result.push(...hiddenSummaryRows(openHidden));
      openStep = [];
      openHidden = [];
      result.push(row);
      continue;
    }
    result.push(...flushOpenStepAsBundles(openStep));
    result.push(...hiddenSummaryRows(openHidden));
    openStep = [];
    openHidden = [];
    result.push(row);
  }
  if (options.closedScope) {
    result.push(...closeOpenStepAtBoundary(openStep));
  } else {
    result.push(...flushOpenStepAsBundles(openStep));
  }
  result.push(...hiddenSummaryRows(openHidden));
  if (cache) {
    cache.set(rows, result);
  }
  return result;
}
