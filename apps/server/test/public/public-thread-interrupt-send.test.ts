import {
  getThread,
  isThreadQueueAutoSendPaused,
  listQueuedThreadMessages,
} from "@pult/db";
import { sendMessageResponseSchema } from "@pult/server-contract";
import { describe, expect, it, vi } from "vitest";
import {
  listQueuedThreadCommands,
  reportQueuedCommandError,
  reportQueuedCommandSuccess,
  waitForQueuedCommand,
} from "../helpers/commands.js";
import { readJson } from "../helpers/json.js";
import { seedThreadFixture, seedThreadIdentity } from "../helpers/seed.js";
import { withTestHarness, type TestAppHarness } from "../helpers/test-app.js";

const EXECUTION = {
  model: "gpt-5",
  permissionMode: "full",
  reasoningLevel: "medium",
  serviceTier: "default",
} as const;

function sendMessage(
  harness: TestAppHarness,
  threadId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  return Promise.resolve(
    harness.app.request(`/api/v1/threads/${threadId}/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...EXECUTION, ...body }),
    }),
  );
}

function queueMessage(
  harness: TestAppHarness,
  threadId: string,
  text: string,
): Promise<Response> {
  return Promise.resolve(
    harness.app.request(`/api/v1/threads/${threadId}/queued-messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...EXECUTION,
        input: [{ type: "text", text }],
      }),
    }),
  );
}

function listStopCommands(harness: TestAppHarness, threadId: string) {
  return listQueuedThreadCommands(harness, "thread.stop", threadId);
}

describe("отправка с прерыванием текущего хода", () => {
  it("останавливает идущий ход через обычную остановку и отправляет сообщение следующим ходом", async () => {
    await withTestHarness(async (harness) => {
      const { thread } = seedThreadFixture(harness, {
        thread: { status: "active", visibility: "hidden" },
      });
      seedThreadIdentity(harness, {
        threadId: thread.id,
        providerThreadId: "provider-interrupted-thread",
      });
      expect((await queueMessage(harness, thread.id, "Later")).status).toBe(
        201,
      );
      const [heldBack] = listQueuedThreadMessages(harness.db, thread.id);

      const responsePromise = sendMessage(harness, thread.id, {
        input: [{ type: "text", text: "Change course", mentions: [] }],
        mode: "interrupt",
      });
      const stop = await waitForQueuedCommand(
        harness,
        ({ command }) =>
          command.type === "thread.stop" && command.threadId === thread.id,
      );
      expect(stop.command).toMatchObject({ intent: "interrupt" });
      expect(
        listQueuedThreadCommands(harness, "turn.submit", thread.id),
      ).toEqual([]);
      await reportQueuedCommandSuccess(harness, stop, {
        providerCheckpointId: null,
      });

      const response = await responsePromise;
      expect(response.status, await response.clone().text()).toBe(200);
      expect(
        sendMessageResponseSchema.parse(await readJson(response)),
      ).toMatchObject({ delivery: "sent" });
      await vi.waitFor(() => {
        expect(getThread(harness.db, thread.id)?.status).toBe("active");
      });
      const submits = listQueuedThreadCommands(
        harness,
        "turn.submit",
        thread.id,
      );
      expect(submits).toHaveLength(1);
      expect(JSON.stringify(submits[0])).toContain("Change course");
      expect(
        listQueuedThreadMessages(harness.db, thread.id).map((row) => row.id),
      ).toEqual([heldBack!.id]);
      expect(isThreadQueueAutoSendPaused(harness.db, thread.id)).toBe(true);
    });
  });

  it("на свободном треде начинает ход без остановки", async () => {
    await withTestHarness(async (harness) => {
      const { thread } = seedThreadFixture(harness, {
        thread: { status: "idle", visibility: "hidden" },
      });
      seedThreadIdentity(harness, {
        threadId: thread.id,
        providerThreadId: "provider-idle-thread",
      });

      const response = await sendMessage(harness, thread.id, {
        input: [{ type: "text", text: "Start now", mentions: [] }],
        mode: "interrupt",
      });

      expect(response.status, await response.clone().text()).toBe(200);
      expect(
        sendMessageResponseSchema.parse(await readJson(response)),
      ).toMatchObject({ delivery: "sent" });
      expect(listStopCommands(harness, thread.id)).toEqual([]);
      expect(
        listQueuedThreadCommands(harness, "turn.submit", thread.id),
      ).toHaveLength(1);
    });
  });

  it("ставит сообщение в ожидание остановки, если провайдер не подтвердил прерывание", async () => {
    await withTestHarness(async (harness) => {
      const { thread } = seedThreadFixture(harness, {
        thread: { status: "active", visibility: "hidden" },
      });

      const responsePromise = sendMessage(harness, thread.id, {
        input: [{ type: "text", text: "After the stop", mentions: [] }],
        mode: "interrupt",
      });
      const stop = await waitForQueuedCommand(
        harness,
        ({ command }) =>
          command.type === "thread.stop" && command.threadId === thread.id,
      );
      await reportQueuedCommandError(harness, stop, {
        errorCode: "command_failed",
        errorMessage: "Provider refused to stop",
      });

      const response = await responsePromise;
      expect(response.status, await response.clone().text()).toBe(200);
      expect(
        sendMessageResponseSchema.parse(await readJson(response)),
      ).toMatchObject({
        delivery: "queued",
        queuedMessage: { waitingOn: { kind: "stopping" } },
      });
      expect(getThread(harness.db, thread.id)?.status).toBe("stopping");
      expect(
        listQueuedThreadCommands(harness, "turn.submit", thread.id),
      ).toEqual([]);
    });
  });

  it("отклоняет прерывание с отложенной отправкой и не трогает ход", async () => {
    await withTestHarness(async (harness) => {
      const { thread } = seedThreadFixture(harness, {
        thread: { status: "active", visibility: "hidden" },
      });

      const response = await sendMessage(harness, thread.id, {
        input: [{ type: "text", text: "Later", mentions: [] }],
        mode: "interrupt",
        sendAt: Date.now() + 60_000,
      });

      expect(response.status).toBe(400);
      expect(listStopCommands(harness, thread.id)).toEqual([]);
      expect(getThread(harness.db, thread.id)?.status).toBe("active");
    });
  });
});
