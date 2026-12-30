import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { turnScope, type ThreadEvent } from "@pult/domain";
import { initRepo, makeTempDir } from "@pult/test-helpers";
import { captureTurnFiles } from "@pult/host-workspace";
import {
  createTurnFilesRecorder,
  type TurnFilesRecorderOptions,
} from "./turn-files-recorder.js";

type RecordedEvent = Extract<ThreadEvent, { type: "turn/files/recorded" }>;
type RestoredEvent = Extract<ThreadEvent, { type: "turn/files/restored" }>;

async function createHarness(options: Partial<TurnFilesRecorderOptions> = {}) {
  const repo = await fs.realpath(
    await initRepo(await makeTempDir("pult-turn-files-recorder-")),
  );
  const events: RecordedEvent[] = [];
  const restoredEvents: RestoredEvent[] = [];
  const busyPaths: string[] = [];
  const warn = vi.fn();
  let clock = 1_000;
  const recorder = createTurnFilesRecorder({
    emit(event) {
      if (event.type === "turn/files/recorded") events.push(event);
      if (event.type === "turn/files/restored") restoredEvents.push(event);
    },
    isThreadLive: () => true,
    listBusyPaths: () => busyPaths,
    logger: { debug: vi.fn(), warn },
    now: () => (clock += 1),
    ...options,
  });
  const write = (name: string, content: string) =>
    fs.writeFile(path.join(repo, name), content);
  const read = (name: string) => fs.readFile(path.join(repo, name), "utf8");
  const begin = (threadId: string, turnId: string, parentToolCallId?: string) =>
    recorder.onEvent(
      {
        type: "turn/started",
        threadId,
        providerThreadId: "provider-1",
        ...(parentToolCallId === undefined ? {} : { parentToolCallId }),
        scope: turnScope(turnId),
      },
      repo,
    );
  const accept = (threadId: string, turnId: string, requestId: string) => {
    begin(threadId, turnId);
    recorder.onEvent(
      {
        type: "turn/input/accepted",
        threadId,
        providerThreadId: "provider-1",
        clientRequestId: `creq_${requestId}`,
        scope: turnScope(turnId),
      },
      repo,
    );
  };
  const complete = (
    threadId: string,
    turnId: string,
    status: "completed" | "interrupted" = "completed",
  ) =>
    recorder.onEvent(
      {
        type: "turn/completed",
        threadId,
        providerThreadId: "provider-1",
        status,
        scope: turnScope(turnId),
      },
      repo,
    );
  const submit = (
    threadId: string,
    requestId: string,
    work: () => Promise<void> = async () => undefined,
  ) =>
    recorder.runTurn(
      { cwd: repo, threadId, requestId: `creq_${requestId}` },
      work,
    );
  return {
    accept,
    begin,
    busyPaths,
    complete,
    events,
    read,
    recorder,
    repo,
    restoredEvents,
    submit,
    warn,
    write,
  };
}

describe("запись файлов хода", () => {
  it("отправляет одно событие на ход с верным числом файлов", async () => {
    const h = await createHarness();
    await h.submit("thr_one", "a", async () => h.accept("thr_one", "t1", "a"));
    await h.write("README.md", "agent\n");
    await h.write("new.txt", "agent\n");
    h.complete("thr_one", "t1");
    h.complete("thr_one", "t1");
    await h.submit("thr_one", "b");
    h.accept("thr_one", "t2", "b");
    h.complete("thr_one", "t2", "interrupted");
    await h.recorder.drain();

    expect(h.events).toMatchObject([
      { threadId: "thr_one", targetTurnId: "t1", cwd: h.repo, changedFiles: 2 },
      { threadId: "thr_one", targetTurnId: "t2", cwd: h.repo, changedFiles: 0 },
    ]);
    const [first, second] = h.events;
    expect(first!.startedAt).toBeLessThan(first!.completedAt);
    expect(first!.completedAt).toBeLessThan(second!.completedAt);
  });

  it("снимает состояние после хода раньше, чем начнётся следующий ход", async () => {
    const h = await createHarness();
    await h.submit("thr_one", "a", async () => h.accept("thr_one", "t1", "a"));
    await h.write("README.md", "first\n");
    h.complete("thr_one", "t1");
    await h.submit("thr_one", "b", async () => {
      h.accept("thr_one", "t2", "b");
      await h.write("README.md", "second\n");
      await h.write("other.txt", "second\n");
    });
    h.complete("thr_one", "t2");
    await h.recorder.drain();
    expect(h.events.map((event) => event.changedFiles)).toEqual([1, 2]);
  });

  it("не отдаёт снимок ходу, который начала не эта команда", async () => {
    const h = await createHarness();
    await h.submit("thr_one", "goal");
    h.accept("thr_one", "own", "other");
    h.complete("thr_one", "own");
    h.complete("thr_one", "unknown");
    await h.recorder.drain();
    expect(h.events).toEqual([]);

    h.accept("thr_one", "goal-turn", "goal");
    h.complete("thr_one", "goal-turn");
    h.complete("thr_one", "goal-next-turn");
    await h.recorder.drain();
    expect(h.events.map((event) => event.targetTurnId)).toEqual(["goal-turn"]);
  });

  it("не записывает ход, рядом с которым шёл чужой ход без снимка", async () => {
    const live = new Set(["thr_goal"]);
    const h = await createHarness({
      isThreadLive: (threadId) => live.has(threadId),
    });
    const run = async (requestId: string, during: () => void) => {
      await h.submit("thr_one", requestId);
      h.accept("thr_one", requestId, requestId);
      during();
      h.complete("thr_one", requestId);
      await h.recorder.drain();
    };

    await run("ended", () => {
      h.begin("thr_goal", "g1");
      h.complete("thr_goal", "g1");
    });
    await run("running", () => h.begin("thr_goal", "g2"));
    h.complete("thr_goal", "g2");
    expect(h.events).toEqual([]);

    await run("nested", () => {
      h.begin("thr_goal", "g3", "tool-1");
      h.complete("thr_goal", "g3");
    });
    await run("stopped", () => {
      live.clear();
      h.begin("thr_goal", "g4");
    });
    expect(h.events.map((event) => event.targetTurnId)).toEqual([
      "nested",
      "stopped",
    ]);
  });

  it("записывает оба хода, если снимок есть у каждого", async () => {
    const h = await createHarness();
    await h.submit("thr_one", "a");
    h.accept("thr_one", "t1", "a");
    await h.submit("thr_two", "b");
    h.accept("thr_two", "t2", "b");
    h.complete("thr_one", "t1");
    h.complete("thr_two", "t2");
    await h.recorder.drain();
    expect(h.events.map((event) => event.targetTurnId)).toEqual(["t1", "t2"]);
  });

  it("сбрасывает снимок, если команда не начала ход", async () => {
    const h = await createHarness();
    await expect(
      h.submit("thr_one", "a", async () => {
        throw new Error("not started");
      }),
    ).rejects.toThrow("not started");
    h.accept("thr_one", "t1", "a");
    h.complete("thr_one", "t1");
    await h.recorder.drain();
    expect(h.events).toEqual([]);
  });

  it("начинает ход без снимка при ошибке, долгом снимке и папке без Git", async () => {
    const work = vi.fn(async () => undefined);
    const failed = await createHarness({
      capture: async () => {
        throw new Error("disk full");
      },
    });
    await failed.submit("thr_one", "a", work);
    expect(failed.warn).toHaveBeenCalledOnce();

    let aborted = false;
    const slow = await createHarness({
      beforeTurnWaitMs: 20,
      capture: ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("aborted"));
          });
        }),
    });
    await slow.submit("thr_one", "a", work);
    expect(aborted).toBe(true);
    slow.accept("thr_one", "t1", "a");
    slow.complete("thr_one", "t1");
    await slow.recorder.drain();
    expect(slow.events).toEqual([]);

    const plain = await createHarness();
    const folder = await makeTempDir("pult-turn-files-plain-");
    await plain.recorder.runTurn(
      { cwd: folder, threadId: "thr_one", requestId: "creq_a" },
      work,
    );
    expect(plain.warn).not.toHaveBeenCalled();
    expect(work).toHaveBeenCalledTimes(3);
  });
});

describe("возврат файлов через daemon", () => {
  async function recordChange(h: Awaited<ReturnType<typeof createHarness>>) {
    await h.submit("thr_one", "a", async () => h.accept("thr_one", "t1", "a"));
    await h.write("README.md", "agent\n");
    h.complete("thr_one", "t1");
    await h.recorder.drain();
    const { before, after } = h.events[0]!;
    return {
      apply: true,
      cwd: h.repo,
      kind: "restore" as const,
      overlapping: [],
      steps: [{ before, after }],
      threadId: "thr_one",
      turnId: "t1",
    };
  }

  it("возвращает файлы и отказывает, пока папка занята", async () => {
    const h = await createHarness();
    const original = await h.read("README.md");
    const args = await recordChange(h);
    const link = `${h.repo}-link`;
    await fs.symlink(h.repo, link);

    h.busyPaths.push(link);
    await expect(h.recorder.restore(args)).rejects.toMatchObject({
      code: "folder_busy",
    });
    expect(await h.read("README.md")).toBe("agent\n");

    h.busyPaths.length = 0;
    await expect(
      h.recorder.restore({ ...args, cwd: link }),
    ).resolves.toMatchObject({ restored: ["README.md"], skipped: [] });
    expect(await h.read("README.md")).toBe(original);
    await fs.rm(link);
    await h.recorder.restore(args);
    expect(h.restoredEvents).toMatchObject([
      {
        threadId: "thr_one",
        targetTurnId: "t1",
        kind: "restore",
        cwd: h.repo,
        restored: ["README.md"],
        skipped: [],
      },
    ]);
  });

  it("не возвращает файлы, пока соседний ход запускается", async () => {
    const h = await createHarness();
    const args = await recordChange(h);
    await h.submit("thr_two", "b", async () => {
      await expect(h.recorder.restore(args)).rejects.toMatchObject({
        code: "folder_busy",
      });
    });
    expect(await h.read("README.md")).toBe("agent\n");
  });

  it("новый ход ждёт конца возврата", async () => {
    const listBusyPaths = vi.fn(() => []);
    const h = await createHarness({ listBusyPaths });
    const original = await h.read("README.md");
    const args = await recordChange(h);
    const restored = h.recorder.restore(args);
    await vi.waitFor(() => expect(listBusyPaths).toHaveBeenCalled(), {
      interval: 1,
    });
    const seen: string[] = [];
    await h.submit("thr_two", "b", async () => {
      seen.push(await h.read("README.md"));
    });
    await restored;
    expect(seen).toEqual([original]);
  });

  it("сообщает код ошибки и прекращает возврат по сигналу", async () => {
    const h = await createHarness();
    const args = await recordChange(h);
    await expect(
      h.recorder.restore({
        ...args,
        steps: [{ before: "0".repeat(40), after: "1".repeat(40) }],
      }),
    ).rejects.toMatchObject({ code: "snapshot_unavailable" });
    await expect(
      h.recorder.restore({
        ...args,
        cwd: await makeTempDir("pult-turn-files-plain-"),
      }),
    ).rejects.toMatchObject({ code: "not_git_repository" });
    await expect(
      h.recorder.restore({ ...args, signal: AbortSignal.abort() }),
    ).rejects.toThrow();
    expect(await h.read("README.md")).toBe("agent\n");
  });

  it("раз в сутки удаляет снимки старше 30 дней", async () => {
    const day = 24 * 60 * 60 * 1_000;
    let clock = Date.now();
    const h = await createHarness({ now: () => clock });
    const args = await recordChange(h);
    clock += 31 * day;
    await h.recorder.pruneExpired();
    await expect(
      captureTurnFiles({ cwd: h.repo, refName: "thr_one/check" }),
    ).resolves.not.toBeNull();
    const refs = await fs.readdir(
      path.join(h.repo, ".git/refs/pult/turn-files/thr_one"),
    );
    expect(refs).toEqual(["check"]);
    expect(args.steps).toHaveLength(1);
  });
});
