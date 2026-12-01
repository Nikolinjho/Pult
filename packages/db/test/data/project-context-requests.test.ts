import { expect, it } from "vitest";
import { threadScope, turnScope } from "@pult/domain";
import {
  createThread,
  createProject,
  getLatestNonContextUpdateTurnRequest,
  insertEvents,
  upsertHost,
} from "../../src/data/index.js";
import { noopNotifier } from "../../src/notifier.js";
import { createMigratedConnection } from "../../src/testing.js";

it("выбирает принятый запрос пользователя, пропуская обновления контекста и вложенные вызовы", () => {
  const db = createMigratedConnection();
  try {
    const host = upsertHost(db, noopNotifier, { name: "velora" });
    const { project } = createProject(db, noopNotifier, {
      name: "velora",
      source: { type: "local_path", hostId: host.id, path: "/work/velora" },
    });
    const thread = createThread(db, noopNotifier, {
      status: "idle",
      projectId: project.id,
      providerId: "codex",
    });
    const common = {
      threadId: thread.id,
      itemId: null,
      itemKind: null,
      parentToolCallId: null,
    };
    const args = { threadId: thread.id, turnId: "turn-velora" };
    expect(getLatestNonContextUpdateTurnRequest(db, args)).toBeNull();

    insertEvents(db, noopNotifier, [
      {
        ...common,
        scope: threadScope(),
        sequence: 1,
        type: "client/turn/requested",
        data: JSON.stringify({ requestId: "initial" }),
      },
      {
        ...common,
        scope: turnScope(args.turnId),
        sequence: 2,
        type: "turn/started",
        data: "{}",
      },
      {
        ...common,
        scope: threadScope(),
        sequence: 3,
        type: "client/turn/requested",
        data: JSON.stringify({ requestId: "steer" }),
      },
      {
        ...common,
        scope: threadScope(),
        sequence: 4,
        type: "client/turn/requested",
        data: JSON.stringify({
          requestId: "context",
          systemMessageKind: "project-context-updated",
        }),
      },
      {
        ...common,
        scope: turnScope(args.turnId),
        sequence: 5,
        type: "turn/input/accepted",
        data: JSON.stringify({ clientRequestId: "context" }),
      },
      {
        ...common,
        scope: turnScope(args.turnId),
        parentToolCallId: "nested-velora",
        sequence: 6,
        type: "turn/input/accepted",
        data: JSON.stringify({ clientRequestId: "steer" }),
      },
    ]);

    expect(getLatestNonContextUpdateTurnRequest(db, args)?.sequence).toBe(1);

    insertEvents(db, noopNotifier, [
      {
        ...common,
        scope: turnScope(args.turnId),
        sequence: 7,
        type: "turn/input/accepted",
        data: JSON.stringify({ clientRequestId: "steer" }),
      },
    ]);

    expect(getLatestNonContextUpdateTurnRequest(db, args)?.sequence).toBe(3);
  } finally {
    db.$client.close();
  }
});
