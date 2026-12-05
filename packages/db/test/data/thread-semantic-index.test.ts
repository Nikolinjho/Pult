import { describe, expect, it } from "vitest";
import { noopNotifier } from "../../src/notifier.js";
import { upsertHost } from "../../src/data/hosts.js";
import { createProject } from "../../src/data/projects.js";
import {
  archiveThread,
  createThread,
  deleteThread,
  markThreadDeleted,
  updateThread,
  upsertThreadSearchSegments,
} from "../../src/data/threads.js";
import {
  commitSemanticIndexBatch,
  deleteOtherModelSemanticChunks,
  getSemanticIndexProgress,
  getSemanticIndexState,
  listSemanticIndexSegmentBatch,
  listStoredSemanticChunkVectors,
  recordSemanticIndexError,
  scanSemanticChunks,
  SEMANTIC_INDEX_START_CURSOR,
  type SemanticChunkScanFilters,
  type SemanticIndexSegment,
} from "../../src/data/thread-semantic-index.js";
import { createMigratedConnection } from "../../src/testing.js";

type Db = ReturnType<typeof createMigratedConnection>;

const MODEL = "plugin-a/vectors";

function setup() {
  const db = createMigratedConnection();
  const host = upsertHost(db, noopNotifier, { name: "test-host" });
  const projectA = createProject(db, noopNotifier, {
    name: "alpha",
    source: { type: "local_path", hostId: host.id, path: "/tmp/alpha" },
  }).project;
  const projectB = createProject(db, noopNotifier, {
    name: "beta",
    source: { type: "local_path", hostId: host.id, path: "/tmp/beta" },
  }).project;
  return { db, projectA, projectB };
}

function thread(db: Db, projectId: string, providerId = "agent-one") {
  return createThread(db, noopNotifier, { projectId, providerId });
}

function addMessages(
  db: Db,
  threadId: string,
  messages: readonly { seq: number; text: string; kind?: "user_message" | "assistant_message" | "system_message" }[],
  updatedAt: number,
) {
  upsertThreadSearchSegments(db, {
    updatedAt,
    segments: messages.map((message) => ({
      threadId,
      sourceKind: message.kind ?? "user_message",
      sourceKey: `event:${message.seq}`,
      sourceSeq: message.seq,
      text: message.text,
    })),
  });
}

function vector(values: readonly number[]): Buffer {
  return Buffer.from(new Float32Array(values).buffer);
}

function indexAll(db: Db, now: number, modelKey = MODEL): SemanticIndexSegment[] {
  const batch = listSemanticIndexSegmentBatch(db, {
    cursor: getSemanticIndexState(db, modelKey).cursor,
    settledBefore: now,
    limit: 1000,
  });
  commitSemanticIndexBatch(db, {
    modelKey,
    cursor: batch.cursor,
    now,
    segments: batch.segments.map((segment, index) => ({
      segment,
      chunks: [
        {
          chunkIndex: 0,
          text: segment.text,
          textHash: `h${index}`,
          dims: 2,
          vector: vector([1, index]),
        },
      ],
    })),
  });
  return batch.segments;
}

function filters(
  overrides: Partial<SemanticChunkScanFilters> = {},
): SemanticChunkScanFilters {
  return {
    modelKey: MODEL,
    dims: 2,
    projectIds: null,
    providerIds: null,
    since: null,
    includeArchived: true,
    limit: 100,
    ...overrides,
  };
}

describe("семантический индекс сообщений", () => {
  it("отдаёт в пачке только сообщения пользователя и агента, уже успевшие осесть", () => {
    const { db, projectA } = setup();
    const t = thread(db, projectA.id);
    addMessages(
      db,
      t.id,
      [
        { seq: 1, text: "fix the sticky header" },
        { seq: 2, text: "done", kind: "assistant_message" },
        { seq: 3, text: "context compacted", kind: "system_message" },
      ],
      1_000,
    );
    addMessages(db, t.id, [{ seq: 4, text: "still writing" }], 5_000);

    const batch = listSemanticIndexSegmentBatch(db, {
      cursor: SEMANTIC_INDEX_START_CURSOR,
      settledBefore: 2_000,
      limit: 10,
    });

    expect(batch.segments.map((segment) => segment.sourceSeq).sort()).toEqual([1, 2]);
    expect(batch.cursor.updatedAt).toBe(1_000);
    const next = listSemanticIndexSegmentBatch(db, {
      cursor: batch.cursor,
      settledBefore: 2_000,
      limit: 10,
    });
    expect(next.segments).toEqual([]);
  });

  it("продвигает курсор и снова находит сообщение после правки текста", () => {
    const { db, projectA } = setup();
    const t = thread(db, projectA.id);
    addMessages(db, t.id, [{ seq: 1, text: "first draft" }], 1_000);
    indexAll(db, 2_000);
    expect(
      listSemanticIndexSegmentBatch(db, {
        cursor: getSemanticIndexState(db, MODEL).cursor,
        settledBefore: 10_000,
        limit: 10,
      }).segments,
    ).toEqual([]);

    addMessages(db, t.id, [{ seq: 1, text: "edited draft" }], 3_000);
    const again = listSemanticIndexSegmentBatch(db, {
      cursor: getSemanticIndexState(db, MODEL).cursor,
      settledBefore: 10_000,
      limit: 10,
    });
    expect(again.segments.map((segment) => segment.text)).toEqual([
      "edited draft",
    ]);
  });

  it("заменяет чанки сообщения и сохраняет векторы для повторного использования", () => {
    const { db, projectA } = setup();
    const t = thread(db, projectA.id);
    addMessages(db, t.id, [{ seq: 1, text: "alpha" }], 1_000);
    const [segment] = indexAll(db, 2_000);
    if (segment === undefined) throw new Error("expected a segment");
    commitSemanticIndexBatch(db, {
      modelKey: MODEL,
      cursor: getSemanticIndexState(db, MODEL).cursor,
      now: 3_000,
      segments: [
        {
          segment,
          chunks: [0, 1].map((chunkIndex) => ({
            chunkIndex,
            text: `part ${chunkIndex}`,
            textHash: `p${chunkIndex}`,
            dims: 2,
            vector: vector([0, 1]),
          })),
        },
      ],
    });

    expect(
      listStoredSemanticChunkVectors(db, {
        modelKey: MODEL,
        segmentIds: [segment.id],
      }).map((row) => row.textHash),
    ).toEqual(["p0", "p1"]);
    expect(
      listStoredSemanticChunkVectors(db, {
        modelKey: "other/model",
        segmentIds: [segment.id],
      }),
    ).toEqual([]);
  });

  it("удаляет чанки вместе с сообщением и с тредом", () => {
    const { db, projectA } = setup();
    const kept = thread(db, projectA.id);
    const removed = thread(db, projectA.id);
    addMessages(db, kept.id, [{ seq: 1, text: "kept text" }, { seq: 2, text: "gone soon" }], 1_000);
    addMessages(db, removed.id, [{ seq: 1, text: "removed thread" }], 1_000);
    indexAll(db, 2_000);

    addMessages(db, kept.id, [{ seq: 2, text: "   " }], 3_000);
    deleteThread(db, noopNotifier, removed.id);

    expect(scanSemanticChunks(db, filters()).map((row) => row.text)).toEqual([
      "kept text",
    ]);
  });

  it("фильтрует по проекту, агенту, дате и скрывает удалённые, скрытые и архивные треды", () => {
    const { db, projectA, projectB } = setup();
    const a = thread(db, projectA.id, "agent-one");
    const b = thread(db, projectB.id, "agent-two");
    const archived = thread(db, projectA.id);
    const softDeleted = thread(db, projectA.id);
    const hidden = thread(db, projectA.id);
    addMessages(db, a.id, [{ seq: 1, text: "in alpha" }], 1_000);
    addMessages(db, b.id, [{ seq: 1, text: "in beta" }], 1_000);
    addMessages(db, archived.id, [{ seq: 1, text: "archived" }], 1_000);
    addMessages(db, softDeleted.id, [{ seq: 1, text: "soft deleted" }], 1_000);
    addMessages(db, hidden.id, [{ seq: 1, text: "hidden" }], 1_000);
    indexAll(db, 2_000);
    archiveThread(db, noopNotifier, archived.id);
    markThreadDeleted(db, noopNotifier, { threadId: softDeleted.id });
    updateThread(db, noopNotifier, hidden.id, { visibility: "hidden" });

    const texts = (overrides: Partial<SemanticChunkScanFilters>) =>
      scanSemanticChunks(db, filters(overrides))
        .map((row) => row.text)
        .sort();

    expect(texts({})).toEqual(["archived", "in alpha", "in beta"]);
    expect(texts({ includeArchived: false })).toEqual(["in alpha", "in beta"]);
    expect(texts({ projectIds: [projectB.id] })).toEqual(["in beta"]);
    expect(texts({ projectIds: [] })).toEqual([]);
    expect(texts({ providerIds: ["agent-two"] })).toEqual(["in beta"]);
    expect(texts({ since: Date.now() + 60_000 })).toEqual([]);
    expect(texts({ dims: 3 })).toEqual([]);
    expect(texts({ modelKey: "other/model" })).toEqual([]);
  });

  it("считает прогресс по проектам относительно курсора", () => {
    const { db, projectA, projectB } = setup();
    const a = thread(db, projectA.id);
    const b = thread(db, projectB.id);
    addMessages(db, a.id, [{ seq: 1, text: "one" }, { seq: 2, text: "two" }], 1_000);
    addMessages(db, b.id, [{ seq: 1, text: "three" }], 3_000);
    indexAll(db, 2_000);

    const progress = getSemanticIndexProgress(db, {
      cursor: getSemanticIndexState(db, MODEL).cursor,
    });
    expect(progress).toEqual(
      expect.arrayContaining([
        { projectId: projectA.id, totalMessages: 2, indexedMessages: 2 },
        { projectId: projectB.id, totalMessages: 1, indexedMessages: 0 },
      ]),
    );
  });

  it("убирает чанки прежней модели и её состояние", () => {
    const { db, projectA } = setup();
    const t = thread(db, projectA.id);
    addMessages(db, t.id, [{ seq: 1, text: "one" }, { seq: 2, text: "two" }], 1_000);
    indexAll(db, 2_000, "old/model");
    recordSemanticIndexError(db, {
      modelKey: MODEL,
      message: "Service unavailable",
      now: 2_500,
    });

    expect(deleteOtherModelSemanticChunks(db, { modelKey: MODEL, limit: 1 })).toBe(1);
    expect(getSemanticIndexState(db, "old/model").cursor.updatedAt).toBe(1_000);
    expect(deleteOtherModelSemanticChunks(db, { modelKey: MODEL, limit: 10 })).toBe(1);
    expect(getSemanticIndexState(db, "old/model").cursor).toEqual(
      SEMANTIC_INDEX_START_CURSOR,
    );
    expect(getSemanticIndexState(db, MODEL)).toMatchObject({
      lastError: "Service unavailable",
      cursor: SEMANTIC_INDEX_START_CURSOR,
    });
  });
});
