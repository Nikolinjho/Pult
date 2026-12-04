import {
  getLatestThreadSequence,
  getThread,
  listThreadsWithPendingInteractionState,
} from "@pult/db";
import { afterEach, describe, it, expect, vi } from "vitest";
import { scheduledThreadDeletionSweep } from "../../src/services/threads/thread-deletion.js";
import {
  seedThread,
  seedThreadFixture,
  seedThreadIdentity,
} from "../helpers/seed.js";
import { withTestHarness } from "../helpers/test-app.js";
import { listQueuedThreadCommands } from "../helpers/commands.js";

describe("Отмена удаления треда", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(["отмена", "истечение", "новый потомок"])(
    "сохраняет границы подтверждённого удаления: %s",
    async (outcome) => {
      await withTestHarness(async (harness) => {
        const { thread, project, environment } = seedThreadFixture(harness);
        const addChild = () =>
          seedThread(harness.deps, {
            projectId: project.id,
            environmentId: environment.id,
            parentThreadId: thread.id,
          });
        const child = addChild();
        seedThreadIdentity(harness.deps, {
          threadId: child.id,
          providerThreadId: "draft-session",
          sequence: 1,
        });
        const receipt = () =>
          harness.app.request(`/api/v1/threads/${thread.id}/pending-deletion`);
        const request = (action: string, payload: Record<string, unknown>) =>
          harness.app.request(`/api/v1/threads/${thread.id}/${action}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          });
        const startedAt = Date.now();
        const clock = vi.spyOn(Date, "now").mockReturnValue(startedAt);
        const scheduled = await request("schedule-deletion", {
          childThreadsConfirmed: true,
        });
        expect(scheduled.status).toBe(200);
        const { requestId, deleteAfter } = await scheduled.json();
        expect(await (await receipt()).json()).toEqual({
          requestId,
          deleteAfter,
        });
        const listed = () =>
          listThreadsWithPendingInteractionState(harness.db, {
            projectId: project.id,
          }).map((row) => row.id);
        expect(listed()).not.toContain(thread.id);
        expect(listed()).not.toContain(child.id);
        expect(deleteAfter).toBe(startedAt + 7_000);
        expect(
          await (
            await request("schedule-deletion", { childThreadsConfirmed: true })
          ).json(),
        ).toEqual({ requestId, deleteAfter });
        const sweep = (now: number) =>
          scheduledThreadDeletionSweep(harness.deps, now).run(
            harness.deps,
            now,
          );
        clock.mockReturnValue(deleteAfter - 1);
        await sweep(deleteAfter - 1);
        expect(getThread(harness.db, child.id)?.deletedAt).toBeNull();
        expect(
          listQueuedThreadCommands(harness, "thread.storage.delete", thread.id),
        ).toHaveLength(0);
        if (outcome === "отмена") {
          expect(
            (await request("cancel-deletion", { requestId: "old-request" }))
              .status,
          ).toBe(409);
          expect((await request("cancel-deletion", { requestId })).status).toBe(
            200,
          );
        }
        clock.mockReturnValue(deleteAfter);
        if (outcome === "истечение")
          expect((await request("cancel-deletion", { requestId })).status).toBe(
            409,
          );
        if (outcome === "отмена")
          expect(await (await receipt()).json()).toBeNull();
        if (outcome === "новый потомок") addChild();
        await sweep(deleteAfter);
        for (const id of [thread.id, child.id]) {
          const deletedAt = getThread(harness.db, id)?.deletedAt;
          if (outcome === "истечение") expect(deletedAt).toBeTypeOf("number");
          else {
            expect(deletedAt).toBeNull();
            expect(listed()).toContain(id);
            expect(
              listQueuedThreadCommands(harness, "thread.storage.delete", id),
            ).toHaveLength(0);
            expect(
              getLatestThreadSequence(harness.db, { threadId: child.id }),
            ).toBe(1);
          }
        }
      });
    },
  );
});
