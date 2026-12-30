import { describe, expect, it } from "vitest";
import {
  deleteThread,
  listThreadFileSteps,
  THREAD_FILE_STEP_RETENTION_MS,
} from "@pult/db";
import {
  threadScope,
  turnScope,
  type ThreadEvent,
  type TurnFilesOutcome,
} from "@pult/domain";
import {
  groupHostDaemonEvents,
  type HostDaemonOnlineRpcCommand,
} from "@pult/host-daemon-contract";
import type {
  RestoreThreadFilesResponse,
  ThreadFileStepsResponse,
} from "@pult/server-contract";
import { PERIODIC_SWEEP_JOBS } from "../../src/services/system/periodic-sweeps.js";
import {
  createTestDaemonEventEnvelope,
  internalAuthHeaders,
} from "../helpers/commands.js";
import {
  registerHostRpcResponder,
  type HostRpcHandlerResult,
} from "../helpers/host-rpc.js";
import {
  seedEnvironment,
  seedHostSession,
  seedProjectWithSource,
  seedThread,
} from "../helpers/seed.js";
import { withTestHarness, type TestAppHarness } from "../helpers/test-app.js";

type RestoreCommand = Extract<
  HostDaemonOnlineRpcCommand,
  { type: "workspace.files.restore" }
>;

const FOLDER = "/tmp/orchard";

function setup(harness: TestAppHarness) {
  const { host, session } = seedHostSession(harness.deps, { id: "host-files" });
  const { project } = seedProjectWithSource(harness.deps, { hostId: host.id });
  const createEnvironment = (path: string) =>
    seedEnvironment(harness.deps, {
      hostId: host.id,
      projectId: project.id,
      path,
    });
  const createThread = (environmentId: string) =>
    seedThread(harness.deps, {
      environmentId,
      projectId: project.id,
      providerId: "codex",
      status: "active",
    });
  const environment = createEnvironment(FOLDER);
  const thread = createThread(environment.id);
  const commands: RestoreCommand[] = [];
  let clock = 10_000;
  let outcome: TurnFilesOutcome = { restored: ["a.txt"], skipped: [] };
  let failure: Extract<HostRpcHandlerResult, { ok: false }> | null = null;

  async function post(events: ThreadEvent[]): Promise<void> {
    const response = await harness.app.request("/internal/session/events", {
      method: "POST",
      headers: {
        ...internalAuthHeaders(harness, { hostId: host.id }),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sessionId: session.id,
        eventGroups: groupHostDaemonEvents(
          events.map((event) => createTestDaemonEventEnvelope({ event })),
        ),
      }),
    });
    expect(response.status, await response.clone().text()).toBe(200);
  }

  const started = (turnId: string, threadId = thread.id): ThreadEvent => ({
    type: "turn/started",
    threadId,
    providerThreadId: "provider-1",
    scope: turnScope(turnId),
  });
  const completed = (turnId: string, threadId = thread.id): ThreadEvent => ({
    type: "turn/completed",
    threadId,
    providerThreadId: "provider-1",
    status: "completed",
    scope: turnScope(turnId),
  });
  const recorded = (
    turnId: string,
    options: {
      cwd?: string;
      startedAt?: number;
      completedAt?: number;
      threadId?: string;
    } = {},
  ): Extract<ThreadEvent, { type: "turn/files/recorded" }> => ({
    type: "turn/files/recorded",
    threadId: options.threadId ?? thread.id,
    scope: threadScope(),
    targetTurnId: turnId,
    cwd: options.cwd ?? FOLDER,
    before: `${turnId}-before`,
    after: `${turnId}-after`,
    changedFiles: 2,
    startedAt: options.startedAt ?? (clock += 10),
    completedAt: options.completedAt ?? (clock += 10),
  });
  const runTurn = async (
    turnId: string,
    options: Parameters<typeof recorded>[1] = {},
  ) => {
    await post([
      started(turnId, options.threadId),
      completed(turnId, options.threadId),
    ]);
    await post([recorded(turnId, options)]);
  };

  registerHostRpcResponder(harness, {
    hostId: host.id,
    sessionId: session.id,
    async handle({ command }) {
      if (command.type !== "workspace.files.restore") {
        throw new Error(`Unexpected command ${command.type}`);
      }
      commands.push(command);
      if (failure !== null) return failure;
      const before = command.apply ? `restore-${commands.length}-before` : null;
      const after = command.apply ? `restore-${commands.length}-after` : null;
      if (before !== null && after !== null && outcome.restored.length > 0) {
        await post([
          {
            type: "turn/files/restored",
            threadId: command.threadId,
            scope: threadScope(),
            targetTurnId: command.turnId,
            kind: command.kind,
            cwd: command.cwd,
            before,
            after,
            ...outcome,
            startedAt: (clock += 10),
            completedAt: (clock += 10),
          },
        ]);
      }
      return { ok: true, result: { ...outcome, before, after } };
    },
  });

  function sequenceOf(turnId: string): number {
    const row = harness.db.$client
      .prepare<[string, string], { sequence: number }>(
        "SELECT sequence FROM events WHERE turn_id = ? AND type = ?",
      )
      .get(turnId, "turn/completed");
    if (row === undefined) throw new Error(`Unknown turn ${turnId}`);
    return row.sequence;
  }

  async function request(
    turnId: string | number,
    mode: "preview" | "apply" | "undo",
  ) {
    const response = await harness.app.request(
      `/api/v1/threads/${thread.id}/restore-files`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          toSequence: typeof turnId === "number" ? turnId : sequenceOf(turnId),
          mode,
        }),
      },
    );
    return { status: response.status, body: await response.json() };
  }

  return {
    commands,
    createEnvironment,
    createThread,
    environment,
    post,
    recorded,
    request,
    runTurn,
    started,
    completed,
    thread,
    async files(turnId: string, mode: "preview" | "apply" | "undo") {
      const { body, status } = await request(turnId, mode);
      expect(status, JSON.stringify(body)).toBe(200);
      return body as RestoreThreadFilesResponse;
    },
    async steps(): Promise<ThreadFileStepsResponse["turns"]> {
      const response = await harness.app.request(
        `/api/v1/threads/${thread.id}/file-steps`,
      );
      expect(response.status).toBe(200);
      return ((await response.json()) as ThreadFileStepsResponse).turns;
    },
    setFailure(errorCode: string | null) {
      failure =
        errorCode === null
          ? null
          : { ok: false, errorCode, errorMessage: "Not now" };
    },
    setOutcome(next: TurnFilesOutcome) {
      outcome = next;
    },
  };
}

const turnStep = (turnId: string) => ({
  before: `${turnId}-before`,
  after: `${turnId}-after`,
});
const restoreStep = (index: number) => ({
  before: `restore-${index}-before`,
  after: `restore-${index}-after`,
});

describe("возврат файлов треда", () => {
  it("записывает шаг один раз, даже если событие пришло повторно", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      await h.post([h.started("t1"), h.completed("t1")]);
      expect(await h.steps()).toEqual([]);
      const event = h.recorded("t1");
      await h.post([event]);
      await h.post([event]);
      expect(await h.steps()).toEqual([
        {
          turnId: "t1",
          changedFiles: 2,
          state: "available",
          restoredFiles: 0,
          skipped: [],
          canUndo: false,
        },
      ]);
    });
  });

  it("отдаёт хосту шаги с выбранного хода и показывает итог в списке", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      await h.runTurn("t1");
      await h.runTurn("t2");
      await h.runTurn("t3");
      const outcome: TurnFilesOutcome = {
        restored: ["a.txt", "b.txt"],
        skipped: [{ path: "c.txt", reason: "contested" }],
      };
      h.setOutcome(outcome);

      expect(await h.files("t2", "preview")).toEqual({
        ...outcome,
        canUndo: false,
      });
      expect(h.commands[0]).toMatchObject({ apply: false });
      expect((await h.steps()).map((turn) => turn.state)).toEqual([
        "available",
        "available",
        "available",
      ]);

      expect(await h.files("t2", "apply")).toEqual({
        ...outcome,
        canUndo: true,
      });
      expect(h.commands[1]).toEqual({
        type: "workspace.files.restore",
        threadId: h.thread.id,
        turnId: "t2",
        kind: "restore",
        cwd: FOLDER,
        steps: [turnStep("t2"), turnStep("t3")],
        overlapping: [],
        apply: true,
      });
      expect(await h.steps()).toMatchObject([
        { turnId: "t1", state: "available", canUndo: false },
        {
          turnId: "t2",
          state: "restored",
          restoredFiles: 2,
          skipped: outcome.skipped,
          canUndo: true,
        },
        { turnId: "t3", state: "covered", canUndo: false },
      ]);

      expect(await h.files("t2", "apply")).toEqual({
        ...outcome,
        canUndo: true,
      });
      expect(h.commands).toHaveLength(2);
    });
  });

  it("возврат позднего хода и его отмена остаются шагами для раннего", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      await h.runTurn("t1");
      await h.runTurn("t2");
      await h.files("t2", "apply");
      await h.files("t1", "preview");
      expect(h.commands.at(-1)?.steps).toEqual([
        turnStep("t1"),
        turnStep("t2"),
        restoreStep(1),
      ]);

      expect(await h.files("t2", "undo")).toMatchObject({ canUndo: false });
      expect(h.commands.at(-1)).toMatchObject({
        kind: "undo",
        apply: true,
        steps: [restoreStep(1)],
      });
      expect((await h.steps()).map((turn) => turn.state)).toEqual([
        "available",
        "available",
      ]);
      const sent = h.commands.length;
      expect(await h.files("t2", "undo")).toMatchObject({
        restored: ["a.txt"],
        canUndo: false,
      });
      expect(h.commands).toHaveLength(sent);

      await h.files("t1", "apply");
      expect(h.commands.at(-1)?.steps).toEqual([
        turnStep("t1"),
        turnStep("t2"),
        restoreStep(1),
        restoreStep(3),
      ]);
    });
  });

  it("запрещает отмену после нового хода", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      await h.runTurn("t1");
      await h.files("t1", "apply");
      await h.post([h.started("t2")]);
      expect((await h.steps())[0]).toMatchObject({
        state: "restored",
        canUndo: false,
      });
      expect(await h.request("t1", "undo")).toMatchObject({
        status: 409,
        body: { code: "undo_unavailable" },
      });
    });
  });

  it("пока тред работает, прошлые ходы остаются в списке, а возврат отвечает folder_busy", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      await h.runTurn("t1");
      await h.post([h.started("t2")]);
      expect(await h.steps()).toMatchObject([
        { turnId: "t1", state: "available" },
      ]);
      expect(await h.request("t1", "apply")).toMatchObject({
        status: 409,
        body: { code: "folder_busy" },
      });
      expect(h.commands).toEqual([]);
      await h.post([h.recorded("t2"), h.completed("t2")]);
      await h.files("t1", "apply");
      expect(h.commands).toHaveLength(1);
    });
  });

  it("не возвращает файлы, если у более позднего хода нет снимка", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      await h.runTurn("t1");
      await h.post([h.started("t2"), h.completed("t2")]);
      await h.runTurn("t3");
      for (const turnId of ["t1", "t2"]) {
        expect(await h.request(turnId, "apply")).toMatchObject({
          status: 409,
          body: { code: "snapshot_unavailable" },
        });
      }
      expect(h.commands).toEqual([]);
      expect(await h.steps()).toMatchObject([
        { turnId: "t1", state: "unavailable" },
        { turnId: "t3", state: "available" },
      ]);
      await h.files("t3", "apply");
      expect(h.commands).toHaveLength(1);
    });
  });

  it("передаёт ходы других тредов, которые шли в той же папке в то же время", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      const sameFolder = h.createThread(h.environment.id);
      const elsewhere = h.createThread(h.createEnvironment("/tmp/meadow").id);
      await h.runTurn("t1", { startedAt: 100, completedAt: 200 });
      await h.runTurn("t2", { startedAt: 300, completedAt: 400 });
      for (const [turnId, startedAt, completedAt] of [
        ["crossing", 150, 250],
        ["between", 210, 290],
        ["later", 500, 600],
      ] as const) {
        await h.runTurn(turnId, {
          startedAt,
          completedAt,
          threadId: sameFolder.id,
        });
      }
      await h.runTurn("other-folder", {
        cwd: "/tmp/meadow",
        startedAt: 100,
        completedAt: 400,
        threadId: elsewhere.id,
      });
      await h.files("t1", "apply");
      expect(h.commands[0]?.overlapping).toEqual([turnStep("crossing")]);
    });
  });

  it("возвращает файлы в папке хода, даже если тред работал и в другой", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      await h.runTurn("t1");
      await h.runTurn("t2", { cwd: "/tmp/meadow" });
      await h.files("t1", "apply");
      expect(h.commands[0]).toMatchObject({
        cwd: FOLDER,
        steps: [turnStep("t1")],
      });
    });
  });

  it("отвечает понятными ошибками", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      await h.runTurn("t1");
      for (const code of [
        "folder_busy",
        "not_git_repository",
        "snapshot_unavailable",
      ]) {
        h.setFailure(code);
        expect(await h.request("t1", "apply")).toMatchObject({
          status: 409,
          body: { code },
        });
      }
      h.setFailure(null);
      expect(await h.request(9_999, "apply")).toMatchObject({
        status: 400,
        body: { code: "invalid_request" },
      });
      expect(await h.request("t1", "undo")).toMatchObject({
        status: 409,
        body: { code: "undo_unavailable" },
      });
      expect((await h.steps())[0]).toMatchObject({ state: "available" });

      h.setOutcome({
        restored: [],
        skipped: [{ path: "a.txt", reason: "contested" }],
      });
      expect(await h.files("t1", "apply")).toMatchObject({ canUndo: false });
      expect((await h.steps())[0]).toMatchObject({ state: "available" });
    });
  });

  it("удаляет шаги вместе с тредом и через 30 дней", async () => {
    await withTestHarness(async (harness) => {
      const h = setup(harness);
      const now = Date.now();
      await h.runTurn("old", {
        startedAt: now - THREAD_FILE_STEP_RETENTION_MS - 2,
        completedAt: now - THREAD_FILE_STEP_RETENTION_MS - 1,
      });
      await h.runTurn("fresh", { startedAt: now - 2, completedAt: now - 1 });
      const job = PERIODIC_SWEEP_JOBS.find(
        (candidate) => candidate.name === "thread-file-step-prune",
      );
      if (job === undefined) throw new Error("Expected the prune job");
      const sweep = job.sweep(
        {
          ...harness.deps,
          pluginSchedules: harness.pluginService,
          plugins: harness.pluginService,
        },
        now,
      );
      await sweep.run(harness.deps, now);
      const list = () =>
        listThreadFileSteps(harness.db, { threadId: h.thread.id });
      expect(list().map((step) => step.turnId)).toEqual(["fresh"]);
      deleteThread(harness.db, harness.hub, h.thread.id);
      expect(list()).toEqual([]);
    });
  });
});
