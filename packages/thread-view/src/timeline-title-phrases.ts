import { matchTimelineTitleLabel } from "./timeline-title-labels.js";
import type {
  TimelineTitleLabelOwner,
  TimelineTitleLabelScope,
} from "./timeline-title-labels.js";

export type TimelineTitleLink = { kind: "thread"; threadId: string };

export type TimelineTitleSegmentAccent = "muted" | "subtle" | "file";

export type TimelineTitleSegmentSource =
  | {
      kind: "label";
      scope: TimelineTitleLabelScope;
      owner?: TimelineTitleLabelOwner;
    }
  | { kind: "count"; id: TimelineTitleCountId; count: number };

export interface TimelineTitleSegment {
  text: string;
  plainText?: string;
  em: boolean;
  shimmer: boolean;
  truncate: boolean;
  accent?: TimelineTitleSegmentAccent;
  link?: TimelineTitleLink;
  source?: TimelineTitleSegmentSource;
}

export const TIMELINE_TITLE_TEMPLATES = [
  "Waiting for approval to run {content}",
  "Waiting for approval to use {content}",
  "Waiting for approval to edit {content}",
  "Waiting for approval to edit files",
  "Permission denied: {content}",
  "Permission denied: file changes",
  "Permission denied",
  "Running {content}",
  "Running tool: {content}",
  "Ran {content}",
  "Ran tool {content}",
  "Read {path}",
  "Reading {path}",
  "Listed files",
  "Listed files in {path}",
  "Listing files",
  "Listing files in {path}",
  "Searched files",
  "Searched for {query}",
  "Searched for {query} in {path}",
  "Searched in {path}",
  "Searching files",
  "Searching for {query}",
  "Searching for {query} in {path}",
  "Searching in {path}",
  "Permission denied: Read {path}",
  "Permission denied: Listed files",
  "Permission denied: Listed files in {path}",
  "Permission denied: Searched files",
  "Permission denied: Searched for {query}",
  "Permission denied: Searched for {query} in {path}",
  "Permission denied: Searched in {path}",
  "Waiting for approval to use Read {path}",
  "Waiting for approval to use Listed files",
  "Waiting for approval to use Listed files in {path}",
  "Waiting for approval to use Searched files",
  "Waiting for approval to use Searched for {query}",
  "Waiting for approval to use Searched for {query} in {path}",
  "Waiting for approval to use Searched in {path}",
  "Creating {path}",
  "Deleting {path}",
  "Renaming {path}",
  "Editing {path}",
  "Created {path}",
  "Deleted {path}",
  "Renamed {path}",
  "Edited {path}",
  "Failed to create {path}",
  "Failed to delete {path}",
  "Failed to rename {path}",
  "Failed to edit {path}",
  "Interrupted while creating {path}",
  "Interrupted while deleting {path}",
  "Interrupted while renaming {path}",
  "Interrupted while editing {path}",
  "Running web search: web search",
  "Running web search: {query}",
  "Ran web search: web search",
  "Ran web search: {query}",
  "Interrupted web search: web search",
  "Interrupted web search: {query}",
  "Fetching: {url}",
  "Fetched: {url}",
  "Interrupted fetch: {url}",
  "Viewing image: {path}",
  "Viewed image: {path}",
  "Interrupted image view: {path}",
  "Generating image",
  "Generated image",
  "Image generation failed",
  "Interrupted image generation",
  "Running subagent: {description}",
  "Ran subagent: {description}",
  "Failed subagent: {description}",
  "Interrupted subagent: {description}",
  "Running subagent: {description} ({type})",
  "Ran subagent: {description} ({type})",
  "Failed subagent: {description} ({type})",
  "Interrupted subagent: {description} ({type})",
  "Running workflow: {name}",
  "Ran workflow: {name}",
  "Failed workflow: {name}",
  "Interrupted workflow: {name}",
  "Running workflow: {name} ({done}/{total} agents)",
  "Ran workflow: {name} ({done}/{total} agents)",
  "Failed workflow: {name} ({done}/{total} agents)",
  "Interrupted workflow: {name} ({done}/{total} agents)",
  "Running background command: {description}",
  "Ran background command: {description}",
  "Background command failed: {description}",
  "Background command interrupted: {description}",
  "Running background agent: {description}",
  "Ran background agent: {description}",
  "Background agent failed: {description}",
  "Background agent interrupted: {description}",
  "Waiting for permission to use {tool}",
  "Waiting for permissions",
  "Delivering permission to use {tool}",
  "Delivering permissions",
  "Permission granted",
  "Permission granted: {tool}",
  "Permission granted for this turn",
  "Permission granted for this turn: {tool}",
  "Permission granted for this session",
  "Permission granted for this session: {tool}",
  "Permission grant interrupted",
  "Permission grant interrupted ({reason})",
  "Permission grant interrupted: {tool}",
  "Permission grant interrupted: {tool} ({reason})",
  "Waiting for answer {question}",
  "Waiting for answers to {questions}",
  "Delivering answer {question}",
  "Delivering answers to {questions}",
  "Answered {question}",
  "Answered {question} — {answer}",
  "Answered {questions}",
  "Asked {question}",
  "Asked {questions}",
  "{label} for {query}",
  "{label} for {query} in {path}",
  "{label} matching {query}",
  "{label} matching {query} in {path}",
  "{label} in {path}",
  "Updating plan {step}",
  "Updated plan {step}",
  "Updating plan {completed}/{total} steps done",
  "Updated plan {completed}/{total} steps done",
  "Worked for",
  "Worked",
  "Working",
  "{thread} assigned to {parent}",
  "{thread} released from {parent}",
  "{thread} transferred to {parent}",
  "{thread} assigned to parent",
  "{thread} released from parent",
  "{thread} transferred to parent",
  "Thinking…",
  "Thought",
  "User",
  "Assistant",
] as const;

export type TimelineTitleTemplate = (typeof TIMELINE_TITLE_TEMPLATES)[number];

type TitleSlotName<Template extends string> =
  Template extends `${string}{${infer Slot}}${infer Rest}`
    ? Slot | TitleSlotName<Rest>
    : never;

export type TimelineTitleSlots<Template extends string> = {
  [Slot in TitleSlotName<Template>]: TimelineTitleSegment;
};

export const TIMELINE_TITLE_COUNTS = {
  commandsRan: ["Ran {count} command", "Ran {count} commands"],
  commandsRunning: ["Running {count} command", "Running {count} commands"],
  toolsRan: ["Ran {count} tool", "Ran {count} tools"],
  toolsRunning: ["Running {count} tool", "Running {count} tools"],
  subagentsRan: ["Ran {count} subagent", "Ran {count} subagents"],
  subagentsRunning: ["Running {count} subagent", "Running {count} subagents"],
  pluginStepsRan: ["Ran {count} plugin step", "Ran {count} plugin steps"],
  pluginStepsRunning: [
    "Running {count} plugin step",
    "Running {count} plugin steps",
  ],
  planUpdated: ["Updated plan {count} time", "Updated plan {count} times"],
  planUpdating: ["Updating plan", "Updating plan"],
  filesExplored: ["Explored {count} file", "Explored {count} files"],
  filesExploring: ["Exploring {count} file", "Exploring {count} files"],
  searchesExplored: ["Explored {count} search", "Explored {count} searches"],
  searchesExploring: ["Exploring {count} search", "Exploring {count} searches"],
  listsExplored: ["Explored {count} list", "Explored {count} lists"],
  listsExploring: ["Exploring {count} list", "Exploring {count} lists"],
  searchQueriesResearched: [
    "Researched {count} search query",
    "Researched {count} search queries",
  ],
  searchQueriesResearching: [
    "Researching {count} search query",
    "Researching {count} search queries",
  ],
  webPagesResearched: [
    "Researched {count} web page",
    "Researched {count} web pages",
  ],
  webPagesResearching: [
    "Researching {count} web page",
    "Researching {count} web pages",
  ],
  imagesViewed: ["Viewed {count} image", "Viewed {count} images"],
  imagesViewing: ["Viewing {count} image", "Viewing {count} images"],
  imagesGenerated: ["Generated {count} image", "Generated {count} images"],
  imagesGenerating: ["Generating {count} image", "Generating {count} images"],
  filesCreated: ["Created {count} file", "Created {count} files"],
  filesCreating: ["Creating {count} file", "Creating {count} files"],
  filesDeleted: ["Deleted {count} file", "Deleted {count} files"],
  filesDeleting: ["Deleting {count} file", "Deleting {count} files"],
  filesEdited: ["Edited {count} file", "Edited {count} files"],
  filesEditing: ["Editing {count} file", "Editing {count} files"],
  filesRenamed: ["Renamed {count} file", "Renamed {count} files"],
  filesRenaming: ["Renaming {count} file", "Renaming {count} files"],
  commandsDenied: ["Denied {count} command", "Denied {count} commands"],
  fileChangesDenied: [
    "Denied {count} file change",
    "Denied {count} file changes",
  ],
  toolsDenied: ["Denied {count} tool", "Denied {count} tools"],
  commandsWaiting: [
    "Waiting for approval on {count} command",
    "Waiting for approval on {count} commands",
  ],
  fileChangesWaiting: [
    "Waiting for approval on {count} file change",
    "Waiting for approval on {count} file changes",
  ],
  toolsWaiting: [
    "Waiting for approval on {count} tool",
    "Waiting for approval on {count} tools",
  ],
  worked: ["Worked", "Worked"],
  working: ["Working", "Working"],
  hidden: ["{count} hidden", "{count} hidden"],
  questions: ["{count} question", "{count} questions"],
} as const satisfies Record<string, readonly [one: string, other: string]>;

export type TimelineTitleCountId = keyof typeof TIMELINE_TITLE_COUNTS;

export interface TimelineTitleCount {
  id: TimelineTitleCountId;
  count: number;
  continued?: boolean;
}

interface TimelineTitlePhraseStyle {
  shimmer: boolean;
  accent?: TimelineTitleSegmentAccent;
}

export type TimelineTitlePhrase =
  | { kind: "segments"; segments: readonly TimelineTitleSegment[] }
  | {
      kind: "template";
      template: TimelineTitleTemplate;
      slots: Readonly<Record<string, TimelineTitleSegment>>;
      style: TimelineTitlePhraseStyle;
    }
  | {
      kind: "counts";
      counts: readonly TimelineTitleCount[];
      layout: "line" | "verb";
      style: TimelineTitlePhraseStyle;
    };

export interface TimelineTitleLanguage {
  template: (template: TimelineTitleTemplate) => string;
  label: (label: string) => string;
  count: (count: TimelineTitleCount) => string;
}

export function fillTitleTemplate(
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(/\{(\w+)\}/gu, (match, slot: string) =>
    Object.hasOwn(values, slot) ? (values[slot] ?? "") : match,
  );
}

export const ENGLISH_TIMELINE_TITLE_LANGUAGE: TimelineTitleLanguage = {
  template: (template) => template,
  label: (label) => label,
  count: ({ id, count, continued = false }) => {
    const form = TIMELINE_TITLE_COUNTS[id][count === 1 ? 0 : 1];
    return fillTitleTemplate(
      continued ? form.slice(form.indexOf("{count}")) : form,
      { count: String(count) },
    );
  },
};

function lowerFirst(value: string): string {
  return `${value.charAt(0).toLowerCase()}${value.slice(1)}`;
}

export function joinTitleCounts(
  counts: readonly TimelineTitleCount[],
  language: TimelineTitleLanguage,
): string {
  return counts
    .map((count, index) => {
      const label = language.count(count);
      return index === 0 ? label : lowerFirst(label);
    })
    .join(", ");
}

function resolveSegment(
  segment: TimelineTitleSegment,
  language: TimelineTitleLanguage,
): TimelineTitleSegment {
  switch (segment.source?.kind) {
    case undefined:
      return segment;
    case "count":
      return { ...segment, text: language.count(segment.source) };
    case "label": {
      const match = matchTimelineTitleLabel(
        segment.text,
        segment.source.scope,
        segment.source.owner,
      );
      return match === null
        ? segment
        : {
            ...segment,
            text: fillTitleTemplate(
              language.label(match.template),
              match.values,
            ),
          };
    }
  }
}

function isPlain(segment: TimelineTitleSegment): boolean {
  return segment.link === undefined && !segment.shimmer;
}

function canMerge(
  left: TimelineTitleSegment,
  right: TimelineTitleSegment,
): boolean {
  return (
    isPlain(left) &&
    isPlain(right) &&
    left.em === right.em &&
    left.accent === right.accent
  );
}

function mergeSegments(
  left: TimelineTitleSegment,
  right: TimelineTitleSegment,
): TimelineTitleSegment {
  const plainText =
    left.plainText === undefined && right.plainText === undefined
      ? undefined
      : `${left.plainText ?? left.text}${right.plainText ?? right.text}`;
  return {
    ...left,
    text: `${left.text}${right.text}`,
    truncate: left.truncate || right.truncate,
    ...(plainText === undefined ? {} : { plainText }),
  };
}

function trimSegment(segment: TimelineTitleSegment): TimelineTitleSegment {
  return {
    ...segment,
    text: segment.text.trim(),
    ...(segment.plainText === undefined
      ? {}
      : { plainText: segment.plainText.trim() }),
  };
}

type TitleSlots = Readonly<Record<string, TimelineTitleSegment>>;

function slotAt(
  part: string | undefined,
  slots: TitleSlots,
): TimelineTitleSegment | undefined {
  return part?.startsWith("{") ? slots[part.slice(1, -1)] : undefined;
}

function connectorStyle(
  previous: TimelineTitleSegment | undefined,
  next: TimelineTitleSegment | undefined,
  style: TimelineTitlePhraseStyle,
): Pick<TimelineTitleSegment, "em" | "accent"> {
  const sharesSlotStyle =
    previous !== undefined && next !== undefined && canMerge(previous, next);
  const { em, accent } = sharesSlotStyle
    ? previous
    : { em: false, accent: style.accent };
  return { em, ...(accent === undefined ? {} : { accent }) };
}

function renderTemplateSegments(
  template: string,
  slots: TitleSlots,
  style: TimelineTitlePhraseStyle,
): TimelineTitleSegment[] {
  const parts = template
    .split(/(\{\w+\}|[(«“"]+(?=\{))/u)
    .filter((part) => part.length > 0);
  const hasLead = slotAt(parts[0], slots) === undefined;
  const merged: TimelineTitleSegment[] = [];
  let shimmer = style.shimmer;
  for (const [index, part] of parts.entries()) {
    const slot = slotAt(part, slots);
    const segment = slot ?? {
      text: part,
      ...connectorStyle(
        slotAt(parts[index - 1], slots),
        slotAt(parts[index + 1], slots),
        style,
      ),
      shimmer: shimmer && part.trim().length > 0,
      truncate: parts.length === 1,
    };
    if (segment.shimmer && slot === undefined) shimmer = false;
    const previous = merged.at(-1);
    const previousIsLead = hasLead && merged.length === 1;
    if (previous && !previousIsLead && canMerge(previous, segment)) {
      merged[merged.length - 1] = mergeSegments(previous, segment);
    } else {
      merged.push(segment);
    }
  }
  return merged.map(trimSegment).filter((segment) => segment.text.length > 0);
}

function renderCountSegments(
  text: string,
  layout: "line" | "verb",
  style: TimelineTitlePhraseStyle,
): TimelineTitleSegment[] {
  const accent = style.accent === undefined ? {} : { accent: style.accent };
  const line = {
    text,
    em: false,
    shimmer: style.shimmer,
    truncate: true,
    ...accent,
  };
  const spaceIndex = text.indexOf(" ");
  if (layout === "line" || spaceIndex === -1) return [line];
  return [
    { ...line, text: text.slice(0, spaceIndex), truncate: false },
    {
      text: text.slice(spaceIndex + 1),
      em: true,
      shimmer: false,
      truncate: true,
      ...accent,
    },
  ];
}

export function renderTimelineTitlePhrase(
  phrase: TimelineTitlePhrase,
  language: TimelineTitleLanguage,
): TimelineTitleSegment[] {
  switch (phrase.kind) {
    case "segments":
      return phrase.segments.map((segment) =>
        resolveSegment(segment, language),
      );
    case "template":
      return renderTemplateSegments(
        language.template(phrase.template),
        Object.fromEntries(
          Object.entries(phrase.slots).map(([slot, segment]) => [
            slot,
            resolveSegment(segment, language),
          ]),
        ),
        phrase.style,
      );
    case "counts":
      return renderCountSegments(
        joinTitleCounts(phrase.counts, language),
        phrase.layout,
        phrase.style,
      );
  }
}
