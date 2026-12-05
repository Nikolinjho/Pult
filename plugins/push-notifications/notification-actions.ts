import { buildPendingInteractionApprovalResolution } from "@pult/core-ui";
import type {
  PendingInteraction,
  PendingInteractionApprovalDecision,
  PendingInteractionResolution,
} from "@pult/domain";
import {
  NOTIFICATION_ACTION_LABEL_MAX_LENGTH,
  NOTIFICATION_MAX_BUTTONS,
  type NotificationActions,
  type NotificationAnswer,
} from "./contract.js";
import { truncate } from "./notification-text.js";

const DECISION_ORDER: readonly PendingInteractionApprovalDecision[] = [
  "allow_once",
  "allow_for_session",
  "deny",
];

export const REPLY_PLACEHOLDER = "Reply";

function decisionLabel(
  decision: PendingInteractionApprovalDecision,
  plan: boolean,
): string {
  if (plan) return decision === "deny" ? "Keep planning" : "Approve plan";
  if (decision === "allow_once") return "Allow once";
  if (decision === "allow_for_session") return "Allow for session";
  return "Deny";
}

type Button = NotificationActions["buttons"][number];

function uniqueButtons(buttons: readonly Button[]): Button[] {
  const seen = new Set<string>();
  const result: Button[] = [];
  for (const button of buttons) {
    if (seen.has(button.label)) continue;
    seen.add(button.label);
    result.push(button);
  }
  return result.slice(0, NOTIFICATION_MAX_BUTTONS);
}

export function notificationActionsFor(
  interaction: PendingInteraction,
): NotificationActions | null {
  const { payload } = interaction;
  if (payload.kind === "approval") {
    const plan = payload.subject.kind === "plan";
    const buttons = uniqueButtons(
      DECISION_ORDER.filter((decision) =>
        payload.availableDecisions.includes(decision),
      ).map((decision) => ({
        label: decisionLabel(decision, plan),
        answer: { kind: "decision", decision },
      })),
    );
    return buttons.length === 0
      ? null
      : { interactionId: interaction.id, buttons, reply: null };
  }
  if (payload.kind !== "user_question" || payload.questions.length !== 1) {
    return null;
  }
  const question = payload.questions[0];
  if (question === undefined) return null;
  const buttons = uniqueButtons(
    (question.options ?? []).map((option) => ({
      label: truncate(option.label, NOTIFICATION_ACTION_LABEL_MAX_LENGTH),
      answer: { kind: "option", value: option.value },
    })),
  );
  const reply = question.allowFreeText
    ? { placeholder: REPLY_PLACEHOLDER }
    : null;
  if (buttons.length === 0 && reply === null) return null;
  return { interactionId: interaction.id, buttons, reply };
}

export class NotificationAnswerError extends Error {
  readonly code: "not_pending" | "invalid_answer";

  constructor(code: NotificationAnswerError["code"], message: string) {
    super(message);
    this.name = "NotificationAnswerError";
    this.code = code;
  }
}

export function resolutionForAnswer(
  interaction: PendingInteraction,
  answer: NotificationAnswer,
): PendingInteractionResolution {
  if (interaction.status !== "pending") {
    throw new NotificationAnswerError(
      "not_pending",
      `Interaction ${interaction.id} is already ${interaction.status}`,
    );
  }
  const { payload } = interaction;
  if (payload.kind === "approval") {
    if (
      answer.kind !== "decision" ||
      !payload.availableDecisions.includes(answer.decision)
    ) {
      throw new NotificationAnswerError(
        "invalid_answer",
        `Use one of: ${payload.availableDecisions.join(", ")}`,
      );
    }
    return buildPendingInteractionApprovalResolution(
      interaction,
      answer.decision,
    );
  }
  if (payload.kind !== "user_question" || payload.questions.length !== 1) {
    throw new NotificationAnswerError(
      "invalid_answer",
      "Answer this interaction in the thread",
    );
  }
  const question = payload.questions[0];
  if (question === undefined) {
    throw new NotificationAnswerError("invalid_answer", "No question to answer");
  }
  if (
    answer.kind === "option" &&
    (question.options ?? []).some((option) => option.value === answer.value)
  ) {
    return {
      kind: "user_answer",
      answers: { [question.id]: { selected: [answer.value] } },
    };
  }
  if (answer.kind === "reply" && question.allowFreeText) {
    return {
      kind: "user_answer",
      answers: { [question.id]: { selected: [], freeText: answer.text } },
    };
  }
  throw new NotificationAnswerError(
    "invalid_answer",
    answer.kind === "reply"
      ? "This question does not accept a written answer"
      : "Pick one of the question's options",
  );
}
