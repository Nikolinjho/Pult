import {
  gitlabMarkdownForAgents,
  projectLinksFromMergeRequestUrl,
  type GitlabProjectLinks,
} from "../gitlab-markdown.js";
import type { MergeRequestJob, PipelineSummary } from "../contract.js";
import type { CachedMergeRequest } from "./cache.js";
import type { DiscussionNote } from "./gitlab-api.js";

export const WATCH_NOTE_BODY_MAX_CHARS = 600;
export const WATCH_NOTES_MAX = 10;
export const WATCH_FAILED_JOBS_MAX = 5;
export const WATCH_EXCERPT_MAX_LINES = 30;
export const WATCH_EXCERPT_MAX_CHARS = 3_000;

export interface FailedPipelineEvent {
  kind: "pipeline_failed";
  pipeline: PipelineSummary;
  failedJobs: MergeRequestJob[];
  onlyHiddenStages: boolean;
  excerpt: { job: MergeRequestJob; text: string } | null;
}

export interface NotesEvent {
  kind: "notes";
  notes: DiscussionNote[];
}

export interface ConflictsEvent {
  kind: "conflicts";
}

export interface MergedEvent {
  kind: "merged";
}

export interface ReadyToMergeEvent {
  kind: "ready_to_merge";
}

export type WatchEvent =
  | FailedPipelineEvent
  | NotesEvent
  | ConflictsEvent
  | ReadyToMergeEvent
  | MergedEvent;

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1)}…`;
}

export function boundedExcerpt(text: string): string {
  const lines = text.replace(/\s+$/, "").split("\n");
  let excerpt = lines.slice(-WATCH_EXCERPT_MAX_LINES).join("\n");
  if (excerpt.length > WATCH_EXCERPT_MAX_CHARS)
    excerpt = excerpt.slice(excerpt.length - WATCH_EXCERPT_MAX_CHARS);
  return excerpt;
}

function fence(text: string): string {
  const longest = Math.max(
    2,
    ...[...text.matchAll(/`+/g)].map((match) => match[0].length),
  );
  const marker = "`".repeat(longest + 1);
  return `${marker}text\n${text}\n${marker}`;
}

function eventHeadline(event: WatchEvent): string {
  switch (event.kind) {
    case "pipeline_failed":
      return "pipeline failed";
    case "notes":
      return event.notes.length === 1
        ? "new comment"
        : `${event.notes.length} new comments`;
    case "conflicts":
      return "conflicts";
    case "ready_to_merge":
      return "ready to merge";
    case "merged":
      return "merged";
  }
}

function renderPipeline(event: FailedPipelineEvent): string[] {
  const lines = [
    `### Pipeline #${event.pipeline.id} failed`,
    event.pipeline.webUrl,
  ];
  if (event.failedJobs.length > 0) {
    lines.push("");
    if (event.onlyHiddenStages)
      lines.push(
        "Only jobs in stages hidden from the dashboard failed (Settings → MR dashboard → Hidden pipeline stages):",
      );
    for (const job of event.failedJobs.slice(0, WATCH_FAILED_JOBS_MAX))
      lines.push(
        `- ${job.name}${job.stage.length > 0 ? ` (${job.stage})` : ""}: ${job.webUrl}`,
      );
    const hidden = event.failedJobs.length - WATCH_FAILED_JOBS_MAX;
    if (hidden > 0) lines.push(`- …and ${hidden} more failed jobs`);
  }
  if (event.excerpt !== null && event.excerpt.text.length > 0) {
    lines.push(
      "",
      `End of the \`${event.excerpt.job.name}\` log:`,
      fence(event.excerpt.text),
    );
  }
  return lines;
}

function renderNote(
  note: DiscussionNote,
  links: GitlabProjectLinks | null,
): string {
  const where =
    note.position === null
      ? ""
      : ` on ${note.position.path}:${note.position.line}`;
  const kind = note.startsDiscussion
    ? note.unresolved
      ? "started an unresolved thread"
      : "commented"
    : "replied";
  const body = clip(
    gitlabMarkdownForAgents(note.body, links),
    WATCH_NOTE_BODY_MAX_CHARS,
  )
    .split("\n")
    .map((line) => `  > ${line}`)
    .join("\n");
  return `- @${note.author.username} ${kind}${where}: ${note.noteWebUrl}\n${body}`;
}

function renderNotes(
  event: NotesEvent,
  links: GitlabProjectLinks | null,
): string[] {
  const shown = event.notes.slice(0, WATCH_NOTES_MAX);
  const lines = [
    `### ${event.notes.length === 1 ? "New comment" : "New comments"}`,
    ...shown.map((note) => renderNote(note, links)),
  ];
  const hidden = event.notes.length - shown.length;
  if (hidden > 0) lines.push(`- …and ${hidden} more`);
  return lines;
}

function renderReadyToMerge(mergeRequest: CachedMergeRequest): string[] {
  const { given, required } = mergeRequest.approvals;
  const checks = [
    mergeRequest.pipeline === null ? null : "the pipeline succeeded",
    required > 0
      ? `${given} of ${required} approvals`
      : `${given} ${given === 1 ? "approval" : "approvals"}`,
    "no conflicts",
    "no unresolved threads",
  ].filter((check) => check !== null);
  return [
    "### Ready to merge",
    `Current state: ${checks.join(", ")}.`,
    "The user decides when to merge. Do not merge it yourself.",
  ];
}

function closingLine(ref: string, events: readonly WatchEvent[]): string {
  const details = `Details: \`pult mr show ${ref}\``;
  if (events.every((event) => event.kind === "merged"))
    return `You are watching this merge request. Wrap up the work on this branch if anything is left. ${details}.`;
  if (events.every((event) => event.kind === "ready_to_merge"))
    return `You are watching this merge request. Tell the user in one short message that it is ready to merge, with its link. Do not run checks and do not change the branch. ${details}.`;
  return `You are watching this merge request. Look into these updates and address them on this branch. ${details}, job logs: \`pult mr log ${ref} <job>\`.`;
}

export function renderWatchMessage(
  mergeRequest: CachedMergeRequest,
  events: readonly WatchEvent[],
): string {
  const ref = `${mergeRequest.projectPath}!${mergeRequest.iid}`;
  const sections: string[][] = [
    [
      `MR dashboard: ${ref} · ${events.map(eventHeadline).join(", ")}`,
      "",
      `**${mergeRequest.title}** (${mergeRequest.sourceBranch} → ${mergeRequest.targetBranch})`,
      mergeRequest.webUrl,
    ],
  ];
  for (const event of events) {
    switch (event.kind) {
      case "pipeline_failed":
        sections.push(renderPipeline(event));
        break;
      case "notes":
        sections.push(
          renderNotes(
            event,
            projectLinksFromMergeRequestUrl(
              mergeRequest.webUrl,
              mergeRequest.projectPath,
            ),
          ),
        );
        break;
      case "conflicts":
        sections.push([
          "### Conflicts",
          `The branch now conflicts with ${mergeRequest.targetBranch}.`,
        ]);
        break;
      case "ready_to_merge":
        sections.push(renderReadyToMerge(mergeRequest));
        break;
      case "merged":
        sections.push([
          "### Merged",
          `The merge request was merged into ${mergeRequest.targetBranch}.`,
        ]);
        break;
    }
  }
  sections.push([closingLine(ref, events)]);
  return sections.map((section) => section.join("\n")).join("\n\n");
}
