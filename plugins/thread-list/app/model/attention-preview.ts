import type { PluginBrowserPultSdk } from "@pult/plugin-sdk/app";

type InteractionsArea = PluginBrowserPultSdk["threads"]["interactions"];

export type PendingInteraction = Awaited<
  ReturnType<InteractionsArea["list"]>
>[number];
export type PendingInteractionResolution = Parameters<
  InteractionsArea["resolve"]
>[0]["resolution"];
type ApprovalInteraction = Extract<
  PendingInteraction,
  { payload: { kind: "approval" } }
>;
type UserQuestionInteraction = Extract<
  PendingInteraction,
  { payload: { kind: "user_question" } }
>;

export interface AttentionQuickAction {
  key: string;
  label: string;
  tone: "primary" | "secondary";
  resolution: PendingInteractionResolution;
}

export interface AttentionPreview {
  threadId: string;
  interactionId: string;
  text: string;
  quickActions: readonly AttentionQuickAction[];
}

const QUICK_APPROVAL_SUBJECT_KINDS: ReadonlySet<string> = new Set([
  "command",
  "file_change",
  "tool_use",
]);
const QUICK_ANSWER_OPTION_COUNT = 2;

function firstLine(text: string): string {
  const line = text
    .split("\n")
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  return line ?? text.trim();
}

function isApproval(
  interaction: PendingInteraction,
): interaction is ApprovalInteraction {
  return interaction.payload.kind === "approval";
}

function isUserQuestion(
  interaction: PendingInteraction,
): interaction is UserQuestionInteraction {
  return interaction.payload.kind === "user_question";
}

function describeApproval(interaction: ApprovalInteraction): string {
  const { reason, subject } = interaction.payload;
  switch (subject.kind) {
    case "command":
      return `Approve command: ${firstLine(subject.command)}`;
    case "file_change":
      return subject.writeScope === null
        ? "Approve file changes"
        : `Approve file changes: ${subject.writeScope}`;
    case "plan":
      return "Review plan";
    case "permission_grant":
      return subject.toolName === null
        ? "Grant permission"
        : `Grant permission: ${subject.toolName}`;
    case "tool_use":
      return `Approve: ${firstLine(reason ?? subject.presentation.label.pending)}`;
  }
}

export function describePendingInteractionPreview(
  interaction: PendingInteraction,
): string {
  if (isApproval(interaction)) return describeApproval(interaction);
  if (isUserQuestion(interaction)) {
    const [question, ...rest] = interaction.payload.questions;
    const prompt = question === undefined ? "" : firstLine(question.prompt);
    return rest.length === 0 ? prompt : `${prompt} (+${rest.length} more)`;
  }
  return firstLine(interaction.payload.title);
}

function approvalQuickActions(
  interaction: ApprovalInteraction,
): AttentionQuickAction[] {
  const { availableDecisions, subject } = interaction.payload;
  if (
    !QUICK_APPROVAL_SUBJECT_KINDS.has(subject.kind) ||
    !availableDecisions.includes("allow_once") ||
    !availableDecisions.includes("deny")
  ) {
    return [];
  }
  return [
    {
      key: "allow_once",
      label: "Approve",
      tone: "primary",
      resolution: { decision: "allow_once", grantedPermissions: null },
    },
    {
      key: "deny",
      label: "Deny",
      tone: "secondary",
      resolution: { decision: "deny" },
    },
  ];
}

function questionQuickActions(
  interaction: UserQuestionInteraction,
): AttentionQuickAction[] {
  const { questions } = interaction.payload;
  const question = questions[0];
  if (
    questions.length !== 1 ||
    question === undefined ||
    question.multiSelect ||
    question.options?.length !== QUICK_ANSWER_OPTION_COUNT
  ) {
    return [];
  }
  return question.options.map((option, index) => ({
    key: `option:${option.value}`,
    label: option.label,
    tone: index === 0 ? "primary" : "secondary",
    resolution: {
      kind: "user_answer",
      answers: { [question.id]: { selected: [option.value] } },
    },
  }));
}

function quickActionsFor(
  interaction: PendingInteraction,
): AttentionQuickAction[] {
  if (isApproval(interaction)) return approvalQuickActions(interaction);
  if (isUserQuestion(interaction)) return questionQuickActions(interaction);
  return [];
}

export function buildAttentionPreview(
  threadId: string,
  interactions: readonly PendingInteraction[],
): AttentionPreview | null {
  const pending = interactions
    .filter((interaction) => interaction.status === "pending")
    .sort(
      (left, right) =>
        left.createdAt - right.createdAt || left.id.localeCompare(right.id),
    );
  const first = pending[0];
  if (first === undefined) return null;
  const text = describePendingInteractionPreview(first);
  return {
    threadId,
    interactionId: first.id,
    text: pending.length > 1 ? `${text} · ${pending.length} requests` : text,
    quickActions: pending.length === 1 ? quickActionsFor(first) : [],
  };
}
