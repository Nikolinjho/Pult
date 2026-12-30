import { afterEach, describe, expect, it } from "vitest";
import { threadScope, turnScope, type ThreadEventType } from "@pult/domain";
import type { DbConnection } from "../../src/connection.js";
import { appendDaemonEventsInTransaction } from "../../src/data/events.js";
import { upsertHost } from "../../src/data/hosts.js";
import { createProject } from "../../src/data/projects.js";
import { createThread, deleteThread } from "../../src/data/threads.js";
import {
  getTurnTokenUsageTrackedSince,
  pruneTurnTokenUsage,
  sumTurnTokenUsage,
} from "../../src/data/turn-token-usage.js";
import { noopNotifier } from "../../src/notifier.js";
import { events, projects, turnTokenUsage } from "../../src/schema.js";
import { createMigratedConnection } from "../../src/testing.js";

let db: DbConnection;
let threadId: string;
let projectId: string;

afterEach(() => {
  db.$client.close();
});

function setup(): void {
  db = createMigratedConnection();
  const host = upsertHost(db, noopNotifier, { name: "usage-host" });
  const { project } = createProject(db, noopNotifier, {
    name: "Orchard",
    source: { type: "local_path", hostId: host.id, path: "/tmp/orchard" },
  });
  projectId = project.id;
  threadId = createThread(db, noopNotifier, {
    projectId,
    providerId: "codex",
  }).id;
}

function append(
  type: ThreadEventType,
  turnId: string | null,
  data: Record<string, unknown>,
): void {
  db.transaction((tx) =>
    appendDaemonEventsInTransaction(tx, [
      {
        data: JSON.stringify(data),
        environmentId: null,
        itemId: null,
        itemKind: null,
        parentToolCallId: null,
        providerThreadId: "session-1",
        scope: turnId === null ? threadScope() : turnScope(turnId),
        threadId,
        type,
      },
    ]),
  );
}

function request(requestId: string, model: string): void {
  append("client/turn/requested", null, {
    requestId,
    execution: {
      model,
      serviceTier: "default",
      reasoningLevel: "high",
      permissionMode: "full",
      source: "client/turn/requested",
    },
  });
}

function startTurn(turnId: string, requestId?: string): void {
  append("turn/started", turnId, {});
  if (requestId !== undefined) {
    append("turn/input/accepted", turnId, { clientRequestId: requestId });
  }
}

interface Breakdown {
  totalTokens: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheReadInputTokens?: number;
  cacheWriteInputTokens?: number;
  outputTokens: number;
}

function reportUsage(
  turnId: string,
  total: number,
  last: Breakdown,
  promptCacheTtlMs?: number,
): void {
  append("thread/tokenUsage/updated", turnId, {
    tokenUsage: {
      total: {
        totalTokens: total,
        inputTokens: total,
        cachedInputTokens: 0,
        outputTokens: 0,
        reasoningOutputTokens: 0,
      },
      last: { reasoningOutputTokens: 0, ...last },
      modelContextWindow: null,
      ...(promptCacheTtlMs === undefined ? {} : { promptCacheTtlMs }),
    },
  });
}

function plain(tokens: number): Breakdown {
  return {
    totalTokens: tokens,
    inputTokens: tokens,
    cachedInputTokens: 0,
    outputTokens: 0,
  };
}

function rows() {
  return db.select().from(turnTokenUsage).all();
}

describe("учёт токенов хода", () => {
  it("складывает события одного хода", () => {
    setup();
    startTurn("turn-1");
    reportUsage("turn-1", 100, plain(100));
    reportUsage("turn-1", 250, plain(150));

    expect(rows()).toMatchObject([
      { turnId: "turn-1", projectId, providerId: "codex", inputTokens: 250 },
    ]);
  });

  it("не прибавляет токены при повторной доставке пачки", () => {
    setup();
    startTurn("turn-1");
    for (let delivery = 0; delivery < 2; delivery += 1) {
      reportUsage("turn-1", 100, plain(100));
      reportUsage("turn-1", 250, plain(150));
    }

    expect(rows()).toMatchObject([{ inputTokens: 250 }]);
  });

  it("не прибавляет токены при повторе пачки из двух ходов", () => {
    setup();
    startTurn("turn-1");
    startTurn("turn-2");
    for (let delivery = 0; delivery < 2; delivery += 1) {
      reportUsage("turn-1", 100, plain(100));
      reportUsage("turn-2", 250, plain(150));
    }

    expect(rows().map((row) => row.inputTokens)).toEqual([100, 150]);
  });

  it("пропускает итог прошлого хода, повторённый в начале нового", () => {
    setup();
    startTurn("turn-1");
    reportUsage("turn-1", 100, plain(100));
    reportUsage("turn-1", 250, plain(150));
    startTurn("turn-2");
    reportUsage("turn-2", 250, plain(150));

    expect(rows()).toMatchObject([{ turnId: "turn-1", inputTokens: 250 }]);
  });

  it.each([40, 100])(
    "считает новый ход целиком после сброса счётчика на %i",
    (total) => {
      setup();
      startTurn("turn-1");
      reportUsage("turn-1", 100, plain(100));
      startTurn("turn-2");
      reportUsage("turn-2", total, plain(total));

      expect(rows().map((row) => row.inputTokens)).toEqual([100, total]);
    },
  );

  it("не принимает оценку контекста после compaction за расход", () => {
    setup();
    startTurn("turn-1");
    reportUsage("turn-1", 141_221, {
      totalTokens: 4_748,
      inputTokens: 0,
      cachedInputTokens: 0,
      cacheReadInputTokens: 0,
      cacheWriteInputTokens: 0,
      outputTokens: 0,
    });

    expect(rows()).toEqual([]);
  });

  it("делит токены на непересекающиеся части, когда ввод включает cache", () => {
    setup();
    startTurn("turn-1");
    reportUsage("turn-1", 1_000, {
      totalTokens: 1_000,
      inputTokens: 900,
      cachedInputTokens: 800,
      outputTokens: 100,
    });

    expect(rows()).toMatchObject([
      {
        inputTokens: 100,
        cacheReadTokens: 800,
        cacheWriteShortTokens: 0,
        cacheWriteLongTokens: 0,
        outputTokens: 100,
      },
    ]);
  });

  it.each([
    [60 * 60_000, 0, 50],
    [5 * 60_000, 50, 0],
    [undefined, 50, 0],
  ])(
    "относит запись cache к сроку %s, когда ввод не включает cache",
    (ttl, short, long) => {
      setup();
      startTurn("turn-1");
      reportUsage(
        "turn-1",
        1_000,
        {
          totalTokens: 1_000,
          inputTokens: 50,
          cachedInputTokens: 850,
          cacheReadInputTokens: 800,
          cacheWriteInputTokens: 50,
          outputTokens: 100,
        },
        ttl,
      );

      expect(rows()).toMatchObject([
        {
          inputTokens: 50,
          cacheReadTokens: 800,
          cacheWriteShortTokens: short,
          cacheWriteLongTokens: long,
          outputTokens: 100,
        },
      ]);
    },
  );

  it("берёт модель из запроса своего хода", () => {
    setup();
    request("creq_aaaaaaaaaa", "model-a");
    startTurn("turn-1", "creq_aaaaaaaaaa");
    request("creq_bbbbbbbbbb", "model-b");
    startTurn("turn-2", "creq_bbbbbbbbbb");
    reportUsage("turn-1", 100, plain(100));
    reportUsage("turn-2", 250, plain(150));

    expect(rows().map((row) => row.model)).toEqual(["model-a", "model-b"]);
  });

  it("берёт последнюю модель треда для хода без принятого ввода", () => {
    setup();
    request("creq_aaaaaaaaaa", "model-a");
    startTurn("turn-1", "creq_aaaaaaaaaa");
    startTurn("turn-2");
    reportUsage("turn-2", 100, plain(100));

    expect(rows()).toMatchObject([{ turnId: "turn-2", model: "model-a" }]);
  });

  it("хранит null, если модель неизвестна", () => {
    setup();
    startTurn("turn-1");
    reportUsage("turn-1", 100, plain(100));

    expect(rows()).toMatchObject([{ model: null }]);
  });

  it("сохраняет событие с повреждённым расходом и ничего не считает", () => {
    setup();
    startTurn("turn-1");
    append("thread/tokenUsage/updated", "turn-1", { tokenUsage: "broken" });

    expect(rows()).toEqual([]);
    expect(
      db
        .select()
        .from(events)
        .all()
        .filter((row) => row.type === "thread/tokenUsage/updated"),
    ).toHaveLength(1);
  });

  it("сохраняет расход после удаления треда", () => {
    setup();
    startTurn("turn-1");
    reportUsage("turn-1", 100, plain(100));
    deleteThread(db, noopNotifier, threadId);

    expect(rows()).toMatchObject([{ inputTokens: 100 }]);
  });
});

describe("сумма и срок хранения расхода", () => {
  function insert(
    turnId: string,
    createdAt: number,
    fields: { projectId?: string; model?: string | null } = {},
  ): void {
    db.insert(turnTokenUsage)
      .values({
        threadId: "thr_usage",
        turnId,
        providerThreadId: "",
        projectId,
        providerId: "codex",
        model: "model-a",
        inputTokens: 1,
        cacheReadTokens: 2,
        cacheWriteShortTokens: 3,
        cacheWriteLongTokens: 4,
        outputTokens: 5,
        lastTotalTokens: 15,
        createdAt,
        updatedAt: createdAt,
        ...fields,
      })
      .run();
  }

  it("складывает расход периода по проекту и модели", () => {
    setup();
    insert("old", 99);
    insert("first", 100);
    insert("second", 200);
    insert("unknown", 200, { model: null });
    insert("removed", 200, { projectId: "proj_removed" });

    expect(getTurnTokenUsageTrackedSince(db)).toBe(99);
    const sums = sumTurnTokenUsage(db, { createdFrom: 100 });
    expect(sums).toHaveLength(3);
    expect(sums).toEqual(
      expect.arrayContaining([
        {
          projectId,
          projectName: "Orchard",
          model: "model-a",
          inputTokens: 2,
          cacheReadTokens: 4,
          cacheWriteShortTokens: 6,
          cacheWriteLongTokens: 8,
          outputTokens: 10,
        },
        expect.objectContaining({ projectName: "Orchard", model: null }),
        expect.objectContaining({
          projectId: "proj_removed",
          projectName: null,
        }),
      ]),
    );
  });

  it("не отдаёт имя удалённого проекта", () => {
    setup();
    insert("first", 100);
    db.update(projects).set({ deletedAt: 150 }).run();

    expect(sumTurnTokenUsage(db, { createdFrom: 0 })).toMatchObject([
      { projectId, projectName: null },
    ]);
  });

  it("удаляет старые записи пачками", () => {
    setup();
    for (const [index, createdAt] of [10, 20, 30, 100].entries()) {
      insert(`turn-${index}`, createdAt);
    }

    expect(pruneTurnTokenUsage(db, { createdBefore: 100, limit: 2 })).toEqual({
      deleted: 2,
    });
    expect(rows().map((row) => row.createdAt)).toEqual([30, 100]);
    expect(pruneTurnTokenUsage(db, { createdBefore: 100, limit: 2 })).toEqual({
      deleted: 1,
    });
    expect(getTurnTokenUsageTrackedSince(db)).toBe(100);
  });
});
