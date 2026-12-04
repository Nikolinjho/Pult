import { archiveThread, getThread, noopNotifier } from "@pult/db";
import { threadSchema } from "@pult/domain";
import { apiErrorSchema } from "@pult/server-contract";
import { describe, expect, it } from "vitest";
import { readJson } from "../helpers/json.js";
import {
  seedHostSession,
  seedProjectWithSource,
  seedThread,
} from "../helpers/seed.js";
import { withTestHarness } from "../helpers/test-app.js";
import {
  PERIODIC_SWEEP_JOBS,
  runPeriodicSweepJobs,
} from "../../src/services/system/periodic-sweeps.js";

function postJson(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

describe("отложенные треды в публичном API", () => {
  it("откладывает и возвращает тред", async () => {
    await withTestHarness(async (harness) => {
      const { host } = seedHostSession(harness.deps, { id: "host-snooze" });
      const { project } = seedProjectWithSource(harness.deps, {
        hostId: host.id,
        path: "/tmp/snooze-source",
      });
      const thread = seedThread(harness.deps, { projectId: project.id });
      const until = Date.now() + 60 * 60_000;

      const snoozeResponse = await harness.app.request(
        `/api/v1/threads/${thread.id}/snooze`,
        postJson({ until }),
      );
      expect(snoozeResponse.status).toBe(200);
      expect(
        threadSchema.parse(await readJson(snoozeResponse)).snoozedUntil,
      ).toBe(until);

      const unsnoozeResponse = await harness.app.request(
        `/api/v1/threads/${thread.id}/unsnooze`,
        { method: "POST" },
      );
      expect(unsnoozeResponse.status).toBe(200);
      expect(
        threadSchema.parse(await readJson(unsnoozeResponse)).snoozedUntil,
      ).toBeNull();
    });
  });

  it("отклоняет время в прошлом и архивный тред", async () => {
    await withTestHarness(async (harness) => {
      const { host } = seedHostSession(harness.deps, {
        id: "host-snooze-reject",
      });
      const { project } = seedProjectWithSource(harness.deps, {
        hostId: host.id,
        path: "/tmp/snooze-reject-source",
      });
      const thread = seedThread(harness.deps, { projectId: project.id });

      const pastResponse = await harness.app.request(
        `/api/v1/threads/${thread.id}/snooze`,
        postJson({ until: Date.now() - 1_000 }),
      );
      expect(pastResponse.status).toBe(400);
      expect(apiErrorSchema.parse(await readJson(pastResponse)).message).toBe(
        "Snooze time must be in the future",
      );

      archiveThread(harness.db, noopNotifier, thread.id);
      const archivedResponse = await harness.app.request(
        `/api/v1/threads/${thread.id}/snooze`,
        postJson({ until: Date.now() + 60_000 }),
      );
      expect(archivedResponse.status).toBe(409);
      expect(getThread(harness.db, thread.id)?.snoozedUntil).toBeNull();
    });
  });

  it("периодическая проверка будит тред, когда время наступило", async () => {
    await withTestHarness(async (harness) => {
      const { host } = seedHostSession(harness.deps, { id: "host-snooze-wake" });
      const { project } = seedProjectWithSource(harness.deps, {
        hostId: host.id,
        path: "/tmp/snooze-wake-source",
      });
      const thread = seedThread(harness.deps, { projectId: project.id });
      const until = Date.now() + 60_000;
      await harness.app.request(
        `/api/v1/threads/${thread.id}/snooze`,
        postJson({ until }),
      );
      const deps = {
        ...harness.deps,
        pluginSchedules: harness.pluginService,
        plugins: harness.pluginService,
      };
      const wakeJob = PERIODIC_SWEEP_JOBS.filter(
        (job) => job.name === "snoozed-thread-wake",
      );

      await runPeriodicSweepJobs(deps, wakeJob, until - 1);
      expect(getThread(harness.db, thread.id)?.snoozedUntil).toBe(until);

      await runPeriodicSweepJobs(deps, wakeJob, until + 1);
      const woken = getThread(harness.db, thread.id);
      expect(woken?.snoozedUntil).toBeNull();
      expect(woken?.latestAttentionAt).toBe(until + 1);
    });
  });
});
