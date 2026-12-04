import { describe, expect, it } from "vitest";
import {
  buildAttentionPreview,
  type PendingInteraction,
} from "./attention-preview.js";

type ApprovalPendingInteraction = Extract<
  PendingInteraction,
  { payload: { kind: "approval" } }
>;
type UserQuestionPendingInteraction = Extract<
  PendingInteraction,
  { payload: { kind: "user_question" } }
>;
type PendingInteractionApprovalSubject =
  ApprovalPendingInteraction["payload"]["subject"];
type PendingInteractionUserQuestionQuestion =
  UserQuestionPendingInteraction["payload"]["questions"][number];

const providerFields = {
  threadId: "thr_waiting",
  statusReason: null,
  resolvedAt: null,
  turnId: "turn_one",
  providerId: "provider-test",
  providerThreadId: "provider-thread",
  providerRequestId: "request-one",
};

function approval(
  subject: PendingInteractionApprovalSubject,
  overrides: Partial<ApprovalPendingInteraction> = {},
): ApprovalPendingInteraction {
  return {
    ...providerFields,
    id: "int_approval",
    status: "pending",
    createdAt: 1,
    payload: {
      kind: "approval",
      subject,
      reason: null,
      availableDecisions: ["allow_once", "allow_for_session", "deny"],
    },
    resolution: null,
    ...overrides,
  };
}

function question(
  questions: PendingInteractionUserQuestionQuestion[],
  overrides: Partial<UserQuestionPendingInteraction> = {},
): UserQuestionPendingInteraction {
  return {
    ...providerFields,
    id: "int_question",
    status: "pending",
    createdAt: 2,
    payload: { kind: "user_question", questions },
    resolution: null,
    ...overrides,
  };
}

const commandSubject: PendingInteractionApprovalSubject = {
  kind: "command",
  itemId: "item_one",
  command: "npm install\nnpm test",
  cwd: null,
  actions: [],
  sessionGrant: null,
};

const yesNoQuestion: PendingInteractionUserQuestionQuestion = {
  id: "q_deploy",
  prompt: "Deploy to staging now?",
  multiSelect: false,
  allowFreeText: false,
  required: true,
  options: [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No" },
  ],
};

describe("buildAttentionPreview", () => {
  it("показывает первую строку команды и кнопки Approve и Deny", () => {
    const preview = buildAttentionPreview("thr_waiting", [
      approval(commandSubject),
    ]);
    expect(preview?.text).toBe("Approve command: npm install");
    expect(preview?.quickActions.map((action) => action.label)).toEqual([
      "Approve",
      "Deny",
    ]);
    expect(preview?.quickActions[1]?.resolution).toEqual({ decision: "deny" });
  });

  it("не даёт быстрых кнопок, если отказ недоступен", () => {
    const preview = buildAttentionPreview("thr_waiting", [
      approval(commandSubject, {
        payload: {
          kind: "approval",
          subject: commandSubject,
          reason: null,
          availableDecisions: ["allow_once"],
        },
      }),
    ]);
    expect(preview?.quickActions).toEqual([]);
  });

  it("не даёт быстрых кнопок для плана", () => {
    const preview = buildAttentionPreview("thr_waiting", [
      approval({
        kind: "plan",
        itemId: "item_plan",
        plan: "Step one",
        planFilePath: null,
      }),
    ]);
    expect(preview?.text).toBe("Review plan");
    expect(preview?.quickActions).toEqual([]);
  });

  it("превращает вопрос с двумя вариантами в два ответа", () => {
    const preview = buildAttentionPreview("thr_waiting", [
      question([yesNoQuestion]),
    ]);
    expect(preview?.text).toBe("Deploy to staging now?");
    expect(preview?.quickActions.map((action) => action.label)).toEqual([
      "Yes",
      "No",
    ]);
    expect(preview?.quickActions[0]?.resolution).toEqual({
      kind: "user_answer",
      answers: { q_deploy: { selected: ["yes"] } },
    });
  });

  it("не отвечает из строки на вопрос с множественным выбором", () => {
    const preview = buildAttentionPreview("thr_waiting", [
      question([{ ...yesNoQuestion, multiSelect: true }]),
    ]);
    expect(preview?.quickActions).toEqual([]);
  });

  it("называет число вопросов и прячет кнопки, если вопросов несколько", () => {
    const preview = buildAttentionPreview("thr_waiting", [
      question([yesNoQuestion, { ...yesNoQuestion, id: "q_second" }]),
    ]);
    expect(preview?.text).toBe("Deploy to staging now? (+1 more)");
    expect(preview?.quickActions).toEqual([]);
  });

  it("берёт самый ранний запрос и считает все ожидающие", () => {
    const interactions: PendingInteraction[] = [
      question([yesNoQuestion], { createdAt: 9 }),
      approval(commandSubject, { createdAt: 3 }),
    ];
    const preview = buildAttentionPreview("thr_waiting", interactions);
    expect(preview?.interactionId).toBe("int_approval");
    expect(preview?.text).toBe("Approve command: npm install · 2 requests");
    expect(preview?.quickActions).toEqual([]);
  });

  it("пропускает уже разрешённые запросы", () => {
    expect(
      buildAttentionPreview("thr_waiting", [
        approval(commandSubject, { status: "resolving" }),
      ]),
    ).toBeNull();
  });
});
