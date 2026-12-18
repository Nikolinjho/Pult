import {
  archiveThread,
  getSemanticIndexState,
  markThreadDeleted,
  setAiServiceSelection,
  upsertThreadSearchSegments,
} from "@pult/db";
import type {
  ThreadSemanticIndexStatusResponse,
  ThreadSemanticSearchRequest,
  ThreadSemanticSearchResponse,
} from "@pult/server-contract";
import { describe, expect, it } from "vitest";
import { runSemanticIndexBatch } from "../../src/services/history-search/indexer.js";
import { registerFakeAiService } from "../helpers/ai-services.js";
import { seedHost, seedProjectWithSource, seedThread } from "../helpers/seed.js";
import { withTestHarness, type TestAppHarness } from "../helpers/test-app.js";
import { fakeEmbedAll } from "./fake-embedder.js";

type Message = { seq: number; text: string; kind?: "user_message" | "assistant_message" };

function addMessages(harness: TestAppHarness, threadId: string, messages: Message[]) {
  upsertThreadSearchSegments(harness.db, {
    segments: messages.map((message) => ({
      threadId,
      sourceKind: message.kind ?? "user_message",
      sourceKey: `event:${message.seq}`,
      sourceSeq: message.seq,
      text: message.text,
    })),
  });
}

function registerEmbedder(
  harness: TestAppHarness,
  args: { id?: string; embed?: (texts: readonly string[]) => Promise<number[][]> } = {},
) {
  const calls: string[][] = [];
  const embed = args.embed ?? fakeEmbedAll;
  const service = registerFakeAiService(harness.deps.aiServices, {
    id: args.id ?? "vectors",
    displayName: "Fake vectors",
    pluginId: "vectors-plugin",
    complete: null,
    transcribe: null,
    embed: async (texts) => {
      calls.push([...texts]);
      return embed(texts);
    },
  });
  return { calls, dispose: service.dispose };
}

async function indexEverything(harness: TestAppHarness) {
  for (let round = 0; round < 20; round += 1) {
    const run = await runSemanticIndexBatch(harness.deps, { now: Date.now() + 10_000 });
    if (run.kind !== "indexed") return run;
  }
  throw new Error("indexing did not settle");
}

function seedWorld(harness: TestAppHarness) {
  const host = seedHost(harness.deps);
  const shop = seedProjectWithSource(harness.deps, { hostId: host.id, name: "storefront", path: "/tmp/storefront" }).project;
  const tools = seedProjectWithSource(harness.deps, { hostId: host.id, name: "toolkit", path: "/tmp/toolkit" }).project;
  const header = seedThread(harness.deps, { projectId: shop.id, title: "Mobile layout", providerId: "agent-one" });
  const release = seedThread(harness.deps, { projectId: shop.id, title: "Release train", providerId: "agent-two" });
  const schema = seedThread(harness.deps, { projectId: tools.id, title: "Storage work", providerId: "agent-one" });
  addMessages(harness, header.id, [
    { seq: 10, text: "The topbar got stuck under the filters on mobile." },
    { seq: 11, kind: "assistant_message", text: "Switched the navbar to position sticky with a top offset." },
  ]);
  addMessages(harness, release.id, [{ seq: 5, text: "Ship the rollout to production tonight." }]);
  addMessages(harness, schema.id, [{ seq: 7, text: "Add a sqlite migration for the new table." }]);
  return { shop, tools, header, release, schema };
}

async function search(
  harness: TestAppHarness,
  body: ThreadSemanticSearchRequest,
): Promise<ThreadSemanticSearchResponse> {
  const response = await harness.app.request("/api/v1/threads/semantic-search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as ThreadSemanticSearchResponse;
}

describe("поиск по истории: индексация", () => {
  it("индексирует только осевшие сообщения и дообрабатывает новые инкрементально", async () => {
    await withTestHarness({}, async (harness) => {
      const embedder = registerEmbedder(harness);
      const world = seedWorld(harness);

      expect(await runSemanticIndexBatch(harness.deps, { now: Date.now() })).toEqual({ kind: "idle" });
      expect(await indexEverything(harness)).toEqual({ kind: "idle" });
      const firstPass = embedder.calls.flat();
      expect(firstPass).toHaveLength(4);
      expect(firstPass).not.toContain("Mobile layout");

      addMessages(harness, world.release.id, [{ seq: 6, kind: "assistant_message", text: "Release is out." }]);
      await indexEverything(harness);
      expect(embedder.calls.flat().slice(firstPass.length)).toEqual(["Release is out."]);
    });
  });

  it("не отправляет повторно неизменившийся текст при перезаписи сообщения", async () => {
    await withTestHarness({}, async (harness) => {
      const embedder = registerEmbedder(harness);
      const world = seedWorld(harness);
      await indexEverything(harness);
      const before = embedder.calls.flat().length;

      addMessages(harness, world.schema.id, [{ seq: 7, text: "Add a sqlite migration for the new table." }]);
      await indexEverything(harness);

      expect(embedder.calls.flat().length).toBe(before);
      const found = await search(harness, { query: "database schema change" });
      expect(found.results[0]?.thread.id).toBe(world.schema.id);
    });
  });

  it("при отключённой задаче ничего не индексирует", async () => {
    await withTestHarness({}, async (harness) => {
      const embedder = registerEmbedder(harness);
      seedWorld(harness);
      setAiServiceSelection(harness.db, "history-search", { mode: "off" });

      expect(await runSemanticIndexBatch(harness.deps, { now: Date.now() + 10_000 })).toMatchObject({ kind: "off" });
      expect(embedder.calls).toEqual([]);
    });
  });

  it("запоминает ошибку, не сдвигая курсор, и продолжает после восстановления", async () => {
    await withTestHarness({}, async (harness) => {
      let failing = true;
      registerEmbedder(harness, {
        embed: async (texts) => {
          if (failing) throw new Error("quota exceeded");
          return fakeEmbedAll(texts);
        },
      });
      seedWorld(harness);

      expect(await runSemanticIndexBatch(harness.deps, { now: Date.now() + 10_000 })).toEqual({
        kind: "failed",
        message: "quota exceeded",
      });
      const state = getSemanticIndexState(harness.db, "vectors-plugin/vectors");
      expect(state.lastError).toBe("quota exceeded");
      expect(state.cursor.updatedAt).toBe(0);

      failing = false;
      await indexEverything(harness);
      expect(getSemanticIndexState(harness.db, "vectors-plugin/vectors").lastError).toBeNull();
    });
  });

  it("отклоняет векторы неверной формы", async () => {
    await withTestHarness({}, async (harness) => {
      registerEmbedder(harness, { embed: async (texts) => texts.map(() => [Number.NaN, 1]) });
      seedWorld(harness);
      expect(await runSemanticIndexBatch(harness.deps, { now: Date.now() + 10_000 })).toEqual({
        kind: "failed",
        message: "Fake vectors returned an invalid vector",
      });
    });
  });

  it("переиндексирует историю при смене сервиса и убирает старые векторы", async () => {
    await withTestHarness({}, async (harness) => {
      const first = registerEmbedder(harness);
      seedWorld(harness);
      await indexEverything(harness);
      first.dispose();
      const second = registerEmbedder(harness, { id: "vectors-next" });

      await indexEverything(harness);

      expect(second.calls.flat()).toHaveLength(4);
      const count = harness.db.$client
        .prepare("SELECT model_key AS modelKey, count(*) AS n FROM thread_semantic_chunks GROUP BY model_key")
        .all();
      expect(count).toEqual([{ modelKey: "vectors-plugin/vectors-next", n: 4 }]);
    });
  });
});

describe("поиск по истории: запрос", () => {
  it("находит тред по смыслу, даже когда слова не совпадают", async () => {
    await withTestHarness({}, async (harness) => {
      registerEmbedder(harness);
      const world = seedWorld(harness);
      await indexEverything(harness);

      const found = await search(harness, { query: "where did we fix the pinned header" });

      expect(found.semantic).toEqual({ kind: "ready", serviceName: "Fake vectors" });
      expect(found.results.map((result) => result.thread.id)).toEqual([world.header.id]);
      const top = found.results[0];
      expect([10, 11]).toContain(top?.sourceSeq);
      expect(top?.keywordMatch).toBe(false);
      expect(top?.score).toBeGreaterThan(0.5);
      expect(found.stats.scannedChunks).toBe(4);
      expect(found.stats.scanCapped).toBe(false);
    });
  });

  it("поднимает выше тред, где совпали и смысл, и слова", async () => {
    await withTestHarness({}, async (harness) => {
      registerEmbedder(harness);
      const host = seedHost(harness.deps);
      const project = seedProjectWithSource(harness.deps, { hostId: host.id }).project;
      const meaningOnly = seedThread(harness.deps, { projectId: project.id, title: "One" });
      const both = seedThread(harness.deps, { projectId: project.id, title: "Two" });
      addMessages(harness, meaningOnly.id, [{ seq: 1, text: "The topbar is stuck." }]);
      addMessages(harness, both.id, [{ seq: 1, text: "The sticky header is stuck." }]);
      await indexEverything(harness);

      const found = await search(harness, { query: "sticky header" });
      expect(found.results.map((result) => result.thread.id)).toEqual([both.id, meaningOnly.id]);
      expect(found.results[0]?.snippet.highlightRanges.length).toBeGreaterThan(0);
    });
  });

  it("фильтрует по проекту, агенту и дате", async () => {
    await withTestHarness({}, async (harness) => {
      registerEmbedder(harness);
      const world = seedWorld(harness);
      await indexEverything(harness);

      const byProject = await search(harness, { query: "sqlite migration", projectIds: [world.shop.id] });
      expect(byProject.results.map((result) => result.thread.id)).not.toContain(world.schema.id);
      const byAgent = await search(harness, { query: "ship the release", providerIds: ["agent-one"] });
      expect(byAgent.results.map((result) => result.thread.id)).not.toContain(world.release.id);
      const future = await search(harness, { query: "ship the release", since: Date.now() + 86_400_000 });
      expect(future.results).toEqual([]);
    });
  });

  it("не показывает удалённые и скрытые треды, архивные — только по запросу", async () => {
    await withTestHarness({}, async (harness) => {
      registerEmbedder(harness);
      const world = seedWorld(harness);
      const hidden = seedThread(harness.deps, { projectId: world.shop.id, title: "Hidden", visibility: "hidden" });
      addMessages(harness, hidden.id, [{ seq: 1, text: "Deploy the release to staging." }]);
      await indexEverything(harness);
      markThreadDeleted(harness.db, harness.hub, { threadId: world.schema.id });
      archiveThread(harness.db, harness.hub, world.release.id);

      const deleted = await search(harness, { query: "sqlite migration table" });
      expect(deleted.results).toEqual([]);
      const withArchived = await search(harness, { query: "deploy release" });
      expect(withArchived.results.map((result) => result.thread.id)).toEqual([world.release.id]);
      const withoutArchived = await search(harness, { query: "deploy release", includeArchived: false });
      expect(withoutArchived.results).toEqual([]);
    });
  });

  it("без сервиса эмбеддингов ищет по словам и объясняет причину", async () => {
    await withTestHarness({}, async (harness) => {
      const world = seedWorld(harness);

      const found = await search(harness, { query: "sqlite migration" });

      expect(found.semantic).toEqual({
        kind: "unavailable",
        message: "No AI service can embed text. Add one in Settings → AI services",
      });
      expect(found.results.map((result) => result.thread.id)).toEqual([world.schema.id]);
      expect(found.results[0]).toMatchObject({ semanticScore: null, keywordMatch: true, sourceSeq: 7 });
    });
  });

  it("возвращает исходную дату сообщения для совпадения по словам", async () => {
    await withTestHarness({}, async (harness) => {
      const { header } = seedWorld(harness);
      const messageAt = new Date(2024, 11, 31, 23, 55).getTime();
      const segment = {
        threadId: header.id,
        sourceKind: "user_message" as const,
        sourceKey: "event:20",
        sourceSeq: 20,
        text: "Adjust alignment",
      };
      upsertThreadSearchSegments(harness.db, {
        segments: [segment],
        updatedAt: messageAt,
      });
      upsertThreadSearchSegments(harness.db, { segments: [segment] });

      const found = await search(harness, { query: "alignment" });
      expect(found.results[0]).toMatchObject({ sourceSeq: 20, messageAt });
      const title = await search(harness, { query: "layout" });
      expect(title.results[0]).toMatchObject({
        sourceKind: "title",
        messageAt: null,
      });
    });
  });

  it("отвергает слишком короткий запрос", async () => {
    await withTestHarness({}, async (harness) => {
      const response = await harness.app.request("/api/v1/threads/semantic-search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: " a " }),
      });
      expect(response.status).toBe(400);
    });
  });

  it("показывает прогресс индексации по проектам", async () => {
    await withTestHarness({}, async (harness) => {
      registerEmbedder(harness);
      const world = seedWorld(harness);
      const before = (await (await harness.app.request("/api/v1/threads/semantic-index")).json()) as ThreadSemanticIndexStatusResponse;
      expect(before).toMatchObject({ totalMessages: 4, indexedMessages: 0, lastError: null });

      await indexEverything(harness);
      const after = (await (await harness.app.request("/api/v1/threads/semantic-index")).json()) as ThreadSemanticIndexStatusResponse;
      expect(after.semantic).toEqual({ kind: "ready", serviceName: "Fake vectors" });
      expect(after.indexedMessages).toBe(4);
      expect(after.projects).toEqual(
        expect.arrayContaining([
          { projectId: world.shop.id, totalMessages: 3, indexedMessages: 3 },
          { projectId: world.tools.id, totalMessages: 1, indexedMessages: 1 },
        ]),
      );
    });
  });
});
