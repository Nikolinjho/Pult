import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { PluginKvStorage } from "@pult/plugin-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  fakeMergeRequest,
  startFakeGitlab,
  type FakeGitlab,
} from "../testing/fake-gitlab";
import {
  CACHE_MIGRATIONS,
  createMergeRequestCache,
  type MergeRequestChange,
} from "./cache";
import { createConfigStore } from "./config-store";
import { createCredentialStore } from "./credentials";
import { createSyncEngine } from "./sync";

function memoryKv(): PluginKvStorage {
  const values = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      return values.get(key) as T | undefined;
    },
    async set(key, value) {
      values.set(key, structuredClone(value));
    },
    async delete(key) {
      values.delete(key);
    },
    async list(prefix = "") {
      return [...values.keys()].filter((key) => key.startsWith(prefix));
    },
  };
}

const silent = { debug() {}, info() {}, warn() {}, error() {} };
let gitlab: FakeGitlab;
let directory: string;
let db: Database.Database;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "mr-dashboard-sync-"));
  db = new Database(":memory:");
  for (const statement of CACHE_MIGRATIONS) db.exec(statement);
  gitlab = await startFakeGitlab({
    tokens: {
      "token-api": {
        user: { id: 7, username: "dev-a", name: "Dev A" },
        scope: "api",
      },
    },
    mergeRequests: [
      fakeMergeRequest({
        projectPath: "backend/api",
        iid: 479,
        author: "dev-a",
        pipeline: { id: 902, status: "running" },
      }),
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 12,
        author: "dev-a",
      }),
    ],
  });
});

afterEach(async () => {
  db.close();
  await gitlab.close();
  rmSync(directory, { recursive: true, force: true });
});

async function engine() {
  const config = createConfigStore(memoryKv());
  const credentials = createCredentialStore({
    directory: () => directory,
    runCommand: async () => ({ stdout: "" }),
    platform: "darwin",
  });
  await config.update((current) => ({
    ...current,
    sources: [
      {
        id: "src_a",
        kind: "gitlab",
        host: gitlab.url,
        auth: { mode: "token" },
      },
    ],
  }));
  await credentials.setToken("src_a", "token-api");
  const cache = createMergeRequestCache(db);
  const sync = createSyncEngine({
    config,
    credentials,
    cache,
    fetch: (input, init) => fetch(input, init),
    log: silent,
    now: () => new Date("2026-12-01T12:00:00.000Z"),
  });
  const changes: MergeRequestChange[][] = [];
  sync.onChange((batch) => changes.push([...batch]));
  return { sync, cache, changes, config };
}

describe("движок синхронизации", () => {
  it("передаёт слушателю прошлое и новое состояние изменённых merge request", async () => {
    const { sync, changes } = await engine();
    await sync.syncAll();
    expect(changes).toHaveLength(1);
    expect(changes[0]!.map((change) => [change.key, change.previous])).toEqual([
      ["src_a:backend/api!479", null],
      ["src_a:shop/storefront!12", null],
    ]);
    gitlab.state.mergeRequests[1]!.hasConflicts = true;
    await sync.syncAll();
    expect(changes).toHaveLength(2);
    expect(changes[1]).toEqual([
      expect.objectContaining({
        key: "src_a:shop/storefront!12",
        previous: expect.objectContaining({ hasConflicts: false }),
        next: expect.objectContaining({
          hasConflicts: true,
          attention: ["conflicts"],
        }),
      }),
    ]);
  });

  it("быстро обновляет только merge request с запущенным пайплайном", async () => {
    const { sync, cache, changes } = await engine();
    await sync.syncAll();
    expect(cache.withActivePipelines().map((mr) => mr.iid)).toEqual([479]);
    gitlab.state.calls.length = 0;
    gitlab.state.mergeRequests[0]!.pipeline = { id: 902, status: "success" };
    await sync.refreshActivePipelines();
    expect(
      gitlab.state.calls.some(
        (call) =>
          call.path.includes("shop%2Fstorefront") ||
          call.path.includes("shop/storefront"),
      ),
    ).toBe(false);
    expect(cache.withActivePipelines()).toEqual([]);
    expect(changes.at(-1)).toEqual([
      expect.objectContaining({
        next: expect.objectContaining({
          pipeline: expect.objectContaining({ status: "success" }),
        }),
      }),
    ]);
  });

  it("убирает из кэша закрытые и исчезнувшие merge request после полной синхронизации", async () => {
    const { sync, cache } = await engine();
    await sync.syncAll();
    gitlab.state.mergeRequests.splice(1, 1);
    await sync.syncAll();
    expect(cache.list(["src_a"]).map((mr) => mr.iid)).toEqual([479]);
  });

  it("не трогает кэш, когда токен отклонён", async () => {
    const { sync, cache, config } = await engine();
    await sync.syncAll();
    gitlab.state.tokens = {};
    const result = await sync.syncAll();
    expect(result.errors[0]?.error.kind).toBe("unauthorized");
    expect(cache.list(["src_a"])).toHaveLength(2);
    expect((await config.sourceState("src_a")).connection).toMatchObject({
      state: "error",
      error: { kind: "unauthorized" },
    });
  });
});
