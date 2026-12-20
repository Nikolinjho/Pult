import type { PromptTextMention } from "@pult/domain";
import type { ThreadHandoffPreview } from "@pult/server-contract";
import {
  sliceUtf16Head,
  sliceUtf16Tail,
  terminalOutputToPlainText,
} from "@pult/text-utils";

export interface ThreadHandoffBriefMessage {
  role: "user" | "assistant";
  text: string;
}

export type ThreadHandoffBriefChanges =
  | { kind: "clean" }
  | {
      kind: "changed";
      shortstat: string;
      files: readonly string[];
      truncated: boolean;
    };

export interface ThreadHandoffBriefCommand {
  command: string;
  exitCode: number | null;
  output: string;
}

export interface ThreadHandoffBriefInput {
  sourceThread: { id: string; projectId: string; title: string };
  sourceProviderName: string;
  sourceModel: string | null;
  messages: readonly ThreadHandoffBriefMessage[];
  changes: ThreadHandoffBriefChanges | null;
  lastCommand: ThreadHandoffBriefCommand | null;
  sourceWorkspacePath: string | null;
}

export interface ThreadHandoffBrief extends Omit<
  ThreadHandoffPreview,
  "revision"
> {
  mentions: PromptTextMention[];
}

export const HANDOFF_BRIEF_RECENT_MESSAGES = 8;
const USER_MESSAGE_MAX_CHARS = 1_500;
const ASSISTANT_MESSAGE_MAX_CHARS = 2_000;
const MAX_OPEN_QUESTIONS = 5;
const OPEN_QUESTION_MAX_CHARS = 300;
const MAX_CHANGED_FILES = 40;
const COMMAND_MAX_CHARS = 500;
const COMMAND_OUTPUT_MAX_LINES = 40;
const COMMAND_OUTPUT_MAX_CHARS = 4_000;

function truncateHead(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${sliceUtf16Head(text, maxChars).trimEnd()} […]`;
}

function fenceFor(text: string): string {
  let fence = "```";
  while (text.includes(fence)) fence += "`";
  return fence;
}

function quoteBlock(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.length === 0 ? ">" : `> ${line}`))
    .join("\n");
}

interface MessageSelection {
  selected: ThreadHandoffBriefMessage[];
  omitted: number;
  hasSeparateFirstRequest: boolean;
}

export function selectHandoffBriefMessages(
  messages: readonly ThreadHandoffBriefMessage[],
): MessageSelection {
  const meaningful = messages.filter(
    (message) => message.text.trim().length > 0,
  );
  if (meaningful.length <= HANDOFF_BRIEF_RECENT_MESSAGES + 1) {
    return { selected: meaningful, omitted: 0, hasSeparateFirstRequest: false };
  }
  const firstUserIndex = meaningful.findIndex(
    (message) => message.role === "user",
  );
  const recent = meaningful.slice(-HANDOFF_BRIEF_RECENT_MESSAGES);
  const recentStart = meaningful.length - HANDOFF_BRIEF_RECENT_MESSAGES;
  const firstUser = meaningful[firstUserIndex];
  if (firstUser === undefined || firstUserIndex >= recentStart) {
    return {
      selected: recent,
      omitted: recentStart,
      hasSeparateFirstRequest: false,
    };
  }
  return {
    selected: [firstUser, ...recent],
    omitted: recentStart - 1,
    hasSeparateFirstRequest: true,
  };
}

export function extractHandoffOpenQuestions(text: string): string[] {
  const withoutCode = text.replace(/```[\s\S]*?```/gu, " ");
  const questions: string[] = [];
  for (const rawLine of withoutCode.split("\n")) {
    const line = rawLine
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+/u, "")
      .replace(/^#+\s+/u, "")
      .trim();
    if (line.length === 0) continue;
    const sentences = line.match(/[^.!?]*\?+/gu) ?? [];
    for (const sentence of sentences) {
      const question = sentence.replace(/\*\*/gu, "").trim();
      if (question.length < 4) continue;
      if (questions.includes(question)) continue;
      questions.push(truncateHead(question, OPEN_QUESTION_MAX_CHARS));
      if (questions.length === MAX_OPEN_QUESTIONS) return questions;
    }
  }
  return questions;
}

function commandOutputTail(output: string): string {
  const plain = terminalOutputToPlainText(output).replace(/\s+$/u, "");
  const lines = plain.split("\n");
  const lineTail =
    lines.length > COMMAND_OUTPUT_MAX_LINES
      ? lines.slice(-COMMAND_OUTPUT_MAX_LINES).join("\n")
      : plain;
  const tail =
    lineTail.length > COMMAND_OUTPUT_MAX_CHARS
      ? sliceUtf16Tail(lineTail, COMMAND_OUTPUT_MAX_CHARS)
      : lineTail;
  return tail.length < plain.length ? `[…]\n${tail}` : tail;
}

function conversationSection(
  input: ThreadHandoffBriefInput,
  { selected, omitted, hasSeparateFirstRequest }: MessageSelection,
): string | null {
  if (selected.length === 0) return null;
  const parts: string[] = ["## Conversation so far"];
  selected.forEach((message, index) => {
    if (omitted > 0 && index === (hasSeparateFirstRequest ? 1 : 0)) {
      parts.push(
        `_${omitted} earlier ${omitted === 1 ? "message" : "messages"} omitted._`,
      );
    }
    const speaker =
      message.role === "user" ? "User" : input.sourceProviderName;
    const body = truncateHead(
      message.text.trim(),
      message.role === "user"
        ? USER_MESSAGE_MAX_CHARS
        : ASSISTANT_MESSAGE_MAX_CHARS,
    );
    parts.push(`**${speaker}:**\n${quoteBlock(body)}`);
  });
  return parts.join("\n\n");
}

function openQuestionsSection(input: ThreadHandoffBriefInput): string {
  const lastAssistant = [...input.messages]
    .reverse()
    .find((message) => message.role === "assistant");
  const questions =
    lastAssistant === undefined
      ? []
      : extractHandoffOpenQuestions(lastAssistant.text);
  const body =
    questions.length === 0
      ? "None in the last reply."
      : questions.map((question) => `- ${question}`).join("\n");
  return `## Open questions\n\n${body}`;
}

function changesSection(input: ThreadHandoffBriefInput): string | null {
  const changes = input.changes;
  if (changes === null) return null;
  if (changes.kind === "clean") {
    return "## Files changed in the environment\n\nNo uncommitted changes.";
  }
  const shown = changes.files.slice(0, MAX_CHANGED_FILES);
  const hidden =
    changes.files.length - shown.length + (changes.truncated ? 1 : 0);
  const list = shown.join("\n");
  const fence = fenceFor(list);
  const lines = ["## Files changed in the environment", ""];
  if (changes.shortstat.trim().length > 0) {
    lines.push(`Uncommitted: ${changes.shortstat.trim()}`, "");
  }
  lines.push(`${fence}\n${list}\n${fence}`);
  if (hidden > 0) {
    lines.push("", "_More files changed than are listed here._");
  }
  return lines.join("\n");
}

function lastCommandSection(input: ThreadHandoffBriefInput): string | null {
  const command = input.lastCommand;
  if (command === null) return null;
  const commandText = truncateHead(
    command.command.trim().replace(/\s+/gu, " "),
    COMMAND_MAX_CHARS,
  );
  const commandFence = commandText.includes("`") ? "``" : "`";
  const status =
    command.exitCode === null ? "" : ` exited with ${command.exitCode}`;
  const lines = [
    "## Last command",
    "",
    `${commandFence}${commandText}${commandFence}${status}`,
  ];
  const output = commandOutputTail(command.output);
  if (output.length > 0) {
    const fence = fenceFor(output);
    lines.push("", `${fence}\n${output}\n${fence}`);
  }
  return lines.join("\n");
}

export function buildThreadHandoffBrief(
  input: ThreadHandoffBriefInput,
): ThreadHandoffBrief {
  const lead = "Continue the work from ";
  const mentionText = `@thread:${input.sourceThread.id}`;
  const ranIn =
    input.sourceModel === null
      ? input.sourceProviderName
      : `${input.sourceProviderName} (${input.sourceModel})`;
  const intro = [
    `${lead}${mentionText}, which ran in ${ranIn}.`,
    "Pult wrote this handoff brief from that thread; read the source thread with",
    `\`pult thread show ${input.sourceThread.id}\` when you need more.`,
  ].join(" ");
  const workspaceNote =
    input.sourceWorkspacePath === null
      ? null
      : `You are in a fresh worktree. The source thread's workspace is \`${input.sourceWorkspacePath}\`; its uncommitted changes are not here.`;
  const selection = selectHandoffBriefMessages(input.messages);
  const sections = [
    intro,
    workspaceNote,
    conversationSection(input, selection),
    openQuestionsSection(input),
    changesSection(input),
    lastCommandSection(input),
  ].filter((section): section is string => section !== null);
  const mention: PromptTextMention = {
    start: lead.length,
    end: lead.length + mentionText.length,
    resource: {
      kind: "thread",
      projectId: input.sourceThread.projectId,
      threadId: input.sourceThread.id,
      label: input.sourceThread.title,
    },
  };
  return {
    text: sections.join("\n\n"),
    mentions: [mention],
    includedMessages: selection.selected.length,
    omittedMessages: selection.omitted,
    hasSeparateFirstRequest: selection.hasSeparateFirstRequest,
  };
}
