import { describe, expect, it } from "vitest";
import { insertEvents, setExperiments } from "@pult/db";
import {
  THREAD_CONTEXT_CLEAR_OPERATION,
  threadScope,
  turnScope,
  type ContextSnapshot,
} from "@pult/domain";
import { seedThreadFixture } from "../helpers/seed.js";
import { withTestHarness } from "../helpers/test-app.js";

const snapshot: ContextSnapshot = {
  capturedAt: "2026-09-11T12:00:00.000Z",
  providerSessionId: "claude-session",
  providerTurnId: null,
  model: "claude-test",
  usedTokens: 100,
  contextWindowTokens: 1_000,
  autoCompactAtTokens: 900,
  estimated: true,
  categories: [
    { id: "custom", label: "Custom", kind: "used", tokens: 100, entries: [] },
  ],
};

describe("recorded thread context API", () => {
  it("отдаёт сохранённый снимок корня, держит устаревший состав и сбрасывает его после сжатия и очистки", async () => {
    await withTestHarness(async (harness) => {
      const { thread } = seedThreadFixture(harness);
      const endpoint = `/api/v1/threads/${thread.id}/context`;
      const read = async () => {
        const response = await harness.app.request(endpoint);
        expect(response.status, await response.clone().text()).toBe(200);
        return response.json();
      };
      const base = {
        threadId: thread.id,
        providerThreadId: "claude-session",
        scope: threadScope(),
        itemId: null,
        itemKind: null,
        parentToolCallId: null,
      };
      expect(await read()).toEqual({ usage: null });
      insertEvents(harness.db, harness.hub, [
        {
          ...base,
          sequence: 1,
          type: "thread/contextWindowUsage/updated",
          data: JSON.stringify({
            contextWindowUsage: {
              usedTokens: 100,
              modelContextWindow: 1_000,
              estimated: true,
              snapshot,
            },
          }),
        },
        {
          ...base,
          sequence: 2,
          scope: turnScope("nested-turn"),
          parentToolCallId: "nested-tool",
          type: "turn/started",
          data: JSON.stringify({ parentToolCallId: "nested-tool" }),
        },
        {
          ...base,
          sequence: 3,
          scope: turnScope("nested-turn"),
          type: "thread/contextWindowUsage/updated",
          data: JSON.stringify({
            contextWindowUsage: {
              usedTokens: 999,
              modelContextWindow: 1_000,
              estimated: true,
            },
          }),
        },
      ]);
      expect(await read()).toEqual({
        usage: {
          usedTokens: 100,
          modelContextWindow: 1_000,
          estimated: true,
          snapshot,
        },
      });
      const timeline = await harness.app.request(
        `/api/v1/threads/${thread.id}/timeline`,
      );
      expect(await timeline.json()).toMatchObject({
        contextWindowUsage: { snapshot },
      });
      insertEvents(harness.db, harness.hub, [
        {
          ...base,
          sequence: 4,
          type: "thread/contextWindowUsage/updated",
          data: JSON.stringify({
            contextWindowUsage: {
              usedTokens: 150,
              modelContextWindow: 1_000,
              estimated: true,
            },
          }),
        },
      ]);
      expect(await read()).toEqual({
        usage: {
          usedTokens: 150,
          modelContextWindow: 1_000,
          estimated: true,
          snapshot,
        },
      });
      insertEvents(harness.db, harness.hub, [
        {
          ...base,
          sequence: 5,
          type: "thread/contextWindowUsage/updated",
          data: JSON.stringify({
            contextWindowUsage: {
              usedTokens: null,
              modelContextWindow: null,
              estimated: true,
            },
          }),
        },
      ]);
      expect(await read()).toEqual({ usage: null });
      insertEvents(harness.db, harness.hub, [
        {
          ...base,
          sequence: 6,
          scope: turnScope("turn-1"),
          type: "thread/compacted",
          data: JSON.stringify({}),
        },
      ]);
      insertEvents(harness.db, harness.hub, [
        {
          ...base,
          sequence: 7,
          type: "thread/contextWindowUsage/updated",
          data: JSON.stringify({
            contextWindowUsage: {
              usedTokens: 200,
              modelContextWindow: 1_000,
              estimated: true,
            },
          }),
        },
      ]);
      expect(await read()).toEqual({
        usage: { usedTokens: 200, modelContextWindow: 1_000, estimated: true },
      });
      insertEvents(harness.db, harness.hub, [
        {
          ...base,
          sequence: 8,
          type: "system/operation",
          data: JSON.stringify({
            operation: THREAD_CONTEXT_CLEAR_OPERATION,
            operationId: "clear",
            status: "completed",
            message: "Fresh context",
          }),
        },
      ]);
      expect(await read()).toEqual({ usage: null });
    });
  });

  const usageRow = (
    sequence: number,
    usedTokens: number | null,
    extra: { snapshot?: ContextSnapshot; providerThreadId?: string } = {},
  ) => ({
    providerThreadId: extra.providerThreadId ?? "claude-session",
    sequence,
    scope: threadScope(),
    type: "thread/contextWindowUsage/updated" as const,
    data: JSON.stringify({
      contextWindowUsage: {
        usedTokens,
        modelContextWindow: usedTokens === null ? null : 1_000_000,
        estimated: true,
        ...(extra.snapshot ? { snapshot: extra.snapshot } : {}),
      },
    }),
  });
  const measured: ContextSnapshot = {
    ...snapshot,
    usedTokens: 552_761,
    contextWindowTokens: 1_000_000,
  };
  const boundaryRow = (
    sequence: number,
    type: "thread/compacted" | "system/operation",
  ) => ({
    providerThreadId: "claude-session",
    sequence,
    scope: type === "thread/compacted" ? turnScope("turn-2") : threadScope(),
    type,
    data: JSON.stringify(
      type === "thread/compacted"
        ? {}
        : {
            operation: THREAD_CONTEXT_CLEAR_OPERATION,
            operationId: "clear",
            status: "completed",
            message: "Fresh context",
          },
    ),
  });
  const nextTurn = [usageRow(4170, null), usageRow(4173, 553_800)];

  it.each([
    ["пустой замер нового хода", nextTurn, true],
    [
      "сжатие до пустого замера",
      [boundaryRow(4169, "thread/compacted"), ...nextTurn],
      false,
    ],
    [
      "очистка контекста",
      [boundaryRow(4169, "system/operation"), ...nextTurn],
      false,
    ],
    [
      "смена сессии провайдера",
      [
        usageRow(4170, null, { providerThreadId: "other-session" }),
        usageRow(4173, 553_800, { providerThreadId: "other-session" }),
      ],
      false,
    ],
    [
      "расход без оценки",
      [
        {
          ...usageRow(4173, 553_800),
          data: JSON.stringify({
            contextWindowUsage: {
              usedTokens: 553_800,
              modelContextWindow: 1_000_000,
              estimated: false,
            },
          }),
        },
      ],
      true,
    ],
  ])("ищет снимок через настоящую БД: %s", async (_, rows, kept) => {
    await withTestHarness(async (harness) => {
      const { thread } = seedThreadFixture(harness);
      insertEvents(
        harness.db,
        harness.hub,
        [usageRow(4165, 552_761, { snapshot: measured }), ...rows].map(
          (row) => ({
            ...row,
            threadId: thread.id,
            itemId: null,
            itemKind: null,
            parentToolCallId: null,
          }),
        ),
      );
      const response = await harness.app.request(
        `/api/v1/threads/${thread.id}/context`,
      );
      const { usage } = await response.json();
      expect(usage.usedTokens).toBe(553_800);
      expect(usage.snapshot).toEqual(kept ? measured : undefined);
    });
  });

  it.each([
    ["pi", "thread/compacted", "item/completed"],
    ["codex", "item/completed", "thread/compacted"],
  ] as const)(
    "считает успешные compaction корня у %s и начинает заново после очистки",
    async (providerId, successType, otherType) => {
      await withTestHarness(async (harness) => {
        const { thread } = seedThreadFixture(harness, {
          thread: { providerId },
        });
        const read = async () => {
          const context = await harness.app.request(
            `/api/v1/threads/${thread.id}/context`,
          );
          const timeline = await harness.app.request(
            `/api/v1/threads/${thread.id}/timeline`,
          );
          const { usage } = await context.json();
          expect((await timeline.json()).contextWindowUsage).toEqual(usage);
          return usage.compactions;
        };
        const base = {
          threadId: thread.id,
          itemId: null,
          itemKind: null,
          parentToolCallId: null,
        };
        const compaction = (
          sequence: number,
          turnId: string,
          type: "thread/compacted" | "item/completed",
        ) => ({
          ...base,
          providerThreadId: "claude-session",
          sequence,
          createdAt: Date.UTC(2026, 8, 11, 12, sequence),
          scope: turnScope(turnId),
          type,
          ...(type === "item/completed"
            ? {
                itemId: `compaction-${sequence}`,
                itemKind: "contextCompaction" as const,
                data: JSON.stringify({
                  item: {
                    type: "contextCompaction",
                    id: `compaction-${sequence}`,
                  },
                }),
              }
            : { data: JSON.stringify({}) }),
        });
        insertEvents(harness.db, harness.hub, [
          { ...base, ...usageRow(1, 100_000) },
        ]);
        expect(await read()).toBeUndefined();
        insertEvents(harness.db, harness.hub, [
          compaction(2, "turn-1", successType),
          compaction(3, "turn-1", successType),
          compaction(4, "turn-2", otherType),
          {
            ...base,
            providerThreadId: "claude-session",
            sequence: 5,
            scope: turnScope("nested-turn"),
            parentToolCallId: "nested-tool",
            type: "turn/started",
            data: JSON.stringify({ parentToolCallId: "nested-tool" }),
          },
          compaction(6, "nested-turn", successType),
          { ...base, ...usageRow(7, 20_000) },
        ]);
        expect(await read()).toEqual({
          count: 2,
          lastCompactedAt: "2026-09-11T12:03:00.000Z",
        });
        insertEvents(harness.db, harness.hub, [
          { ...base, ...boundaryRow(8, "system/operation") },
          { ...base, ...usageRow(9, 10_000) },
        ]);
        expect(await read()).toBeUndefined();
      });
    },
  );

  it("offers compaction once a large context's prompt cache expires", async () => {
    await withTestHarness(async (harness) => {
      const { thread } = seedThreadFixture(harness, {
        thread: { providerId: "pi" },
      });
      const read = async () => {
        const context = await harness.app.request(
          `/api/v1/threads/${thread.id}/context`,
        );
        const timeline = await harness.app.request(
          `/api/v1/threads/${thread.id}/timeline`,
        );
        const contextUsage = (await context.json()).usage;
        const timelineUsage = (await timeline.json()).contextWindowUsage;
        expect(timelineUsage?.compactionOfferAt).toEqual(
          contextUsage?.compactionOfferAt,
        );
        return contextUsage?.compactionOfferAt;
      };
      const base = {
        threadId: thread.id,
        providerThreadId: "pi-session",
        scope: turnScope("turn-1"),
        itemId: null,
        itemKind: null,
        parentToolCallId: null,
      };
      const usage = {
        totalTokens: 150_000,
        inputTokens: 10,
        cachedInputTokens: 149_990,
        outputTokens: 0,
        reasoningOutputTokens: 0,
      };
      const insertUsage = (
        sequence: number,
        usedTokens: number,
        cache: { promptCacheTtlMs?: number },
      ) =>
        insertEvents(harness.db, harness.hub, [
          {
            ...base,
            sequence,
            type: "thread/contextWindowUsage/updated",
            data: JSON.stringify({
              contextWindowUsage: {
                usedTokens,
                modelContextWindow: 200_000,
                estimated: false,
              },
            }),
          },
          {
            ...base,
            sequence: sequence + 1,
            type: "thread/tokenUsage/updated",
            data: JSON.stringify({
              tokenUsage: {
                total: usage,
                last: usage,
                modelContextWindow: 200_000,
                ...cache,
              },
            }),
          },
        ]);

      const before = Date.now();
      insertUsage(1, 150_000, { promptCacheTtlMs: 3_600_000 });
      const after = Date.now();
      expect(await read()).toBeUndefined();

      setExperiments(harness.db, { compactExpiredCache: true });
      const offerAt = Date.parse(await read());
      expect(offerAt).toBeGreaterThanOrEqual(before + 3_600_000);
      expect(offerAt).toBeLessThanOrEqual(after + 3_600_000);

      insertUsage(3, 150_000, {});
      expect(await read()).toBeUndefined();

      insertUsage(5, 99_999, { promptCacheTtlMs: 300_000 });
      expect(await read()).toBeUndefined();
    });
  });

  it("returns 404 for unknown threads", async () => {
    await withTestHarness(async (harness) => {
      expect(
        (await harness.app.request("/api/v1/threads/missing/context")).status,
      ).toBe(404);
    });
  });
});
