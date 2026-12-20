import type { ApprovalPendingInteraction } from "@pult/domain";
import { describe, expect, it } from "vitest";
import {
  notificationActionsFor,
  resolutionForAnswer,
} from "./notification-actions.js";

const permissions = { network: { enabled: true }, fileSystem: null };
const grant: ApprovalPendingInteraction = {
  id: "request",
  threadId: "thread",
  turnId: "turn",
  providerId: "codex",
  providerThreadId: "provider_thread",
  providerRequestId: "provider_request",
  status: "pending",
  statusReason: null,
  createdAt: 1,
  resolvedAt: null,
  resolution: null,
  payload: {
    kind: "approval",
    reason: null,
    availableDecisions: ["deny", "allow_for_session", "allow_once"],
    subject: {
      kind: "permission_grant",
      itemId: "grant",
      toolName: null,
      allowOnceScope: "turn",
      permissions,
    },
  },
};

describe("Срок разрешения в уведомлении", () => {
  it.each([
    ["en", "Allow until end of turn", "Allow for entire session", "Deny"],
    ["ru", "Разрешить до конца хода", "На всю сессию", "Отказать"],
  ] as const)(
    "сохраняет порядок кнопок и выдаваемые права (%s)",
    (language, turn, session, deny) => {
      const buttons = notificationActionsFor(grant, language)?.buttons;
      expect(buttons?.map((button) => button.label)).toEqual([
        turn,
        session,
        deny,
      ]);
      expect(
        buttons?.map((button) => resolutionForAnswer(grant, button.answer)),
      ).toEqual([
        { decision: "allow_once", grantedPermissions: permissions },
        { decision: "allow_for_session", grantedPermissions: permissions },
        { decision: "deny" },
      ]);
    },
  );

  it("не добавляет скрытые решения и не меняет подпись разовых запросов", () => {
    for (const subject of [
      {
        kind: "command",
        itemId: "a",
        command: "pwd",
        cwd: null,
        actions: [],
        sessionGrant: null,
      },
      {
        kind: "file_change",
        itemId: "b",
        writeScope: null,
        sessionGrant: null,
      },
      { kind: "permission_grant", itemId: "c", toolName: "Read", permissions },
    ] satisfies ApprovalPendingInteraction["payload"]["subject"][]) {
      const actions = notificationActionsFor({
        ...grant,
        payload: {
          ...grant.payload,
          subject,
          availableDecisions: ["deny", "allow_once"],
        },
      });
      expect(actions?.buttons.map((button) => button.label)).toEqual([
        "Allow once",
        "Deny",
      ]);
    }
  });
});
