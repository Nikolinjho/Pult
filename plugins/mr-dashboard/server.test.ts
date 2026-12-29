import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { experimental_PultHttpError } from "@pult/plugin-sdk";
import {
  createFakePluginHost,
  makeThreadResponse,
} from "@pult/plugin-sdk/testing";
import type {
  Dashboard,
  GuideState,
  MergeRequestChanges,
  ViewedProgress,
  EnvironmentMergeRequest,
  SettingsView,
  SyncResult,
  ThreadMergeRequestBadge,
  ThreadMergeRequests,
} from "./contract";
import {
  MERGE_REQUESTS_CHANGED_CHANNEL,
  environmentMergeRequestTag,
} from "./read-contract";
import { createMrDashboardPlugin } from "./server";
import type { CommandRunner } from "./server/credentials";
import {
  fakeMergeRequest,
  startFakeGitlab,
  type FakeGitlab,
} from "./testing/fake-gitlab";
import { CHECK_BOT_COMMENT } from "./testing/rich-text-fixtures";

const NOW = new Date("2026-12-01T12:00:00.000Z");
const viewer = { id: 7, username: "dev-a", name: "Dev A" };

let gitlab: FakeGitlab;
let dataDir: string;
let keychainCalls: (readonly string[])[];

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "mr-dashboard-plugin-"));
  keychainCalls = [];
  gitlab = await startFakeGitlab({
    tokens: {
      "token-api": { user: viewer, scope: "api" },
      "token-read": { user: viewer, scope: "read_api" },
    },
    mergeRequests: [
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 482,
        title: "Payment: retry failed charges",
        author: "dev-a",
        sourceBranch: "feat/payment-retry",
        headSha: "aaa111",
        diffs: [
          {
            oldPath: "src/payment/retry.ts",
            newPath: "src/payment/retry.ts",
            diff: "@@ -10,3 +10,4 @@ export function retry() {\n   const limit = 3;\n-  return run(limit);\n+  const delay = backoff(limit);\n+  return run(limit, delay);\n }\n@@ -40,2 +41,2 @@\n-old tail\n+new tail\n",
          },
          {
            oldPath: "src/payment/backoff.ts",
            newPath: "src/payment/backoff.ts",
            newFile: true,
            diff: "@@ -0,0 +1,3 @@\n+export function backoff(limit: number) {\n+  return limit * 100;\n+}\n",
          },
          {
            oldPath: "src/payment/retry.test.ts",
            newPath: "src/payment/retry.test.ts",
            diff: "@@ -1,2 +1,3 @@\n import { retry } from './retry';\n+it('waits between attempts', () => {});\n",
          },
        ],
        pipeline: { id: 900, status: "failed" },
        approvalsRequired: 2,
        approvedBy: ["dev-b"],
        discussions: [
          {
            id: "disc-1",
            notes: [
              {
                id: 31,
                author: "dev-b",
                body: "Why 3 retries?",
                createdAt: "2026-11-30T09:00:00.000Z",
                resolvable: true,
                position: { path: "src/payment/retry.ts", line: 14 },
              },
            ],
          },
        ],
      }),
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 490,
        title: "Search: highlight matched words",
        author: "dev-c",
        reviewers: ["dev-a"],
        pipeline: { id: 901, status: "success" },
      }),
      fakeMergeRequest({
        projectPath: "backend/api",
        iid: 479,
        title: "Catalog: cache category tree",
        author: "dev-a",
        sourceBranch: "perf/category-cache",
        pipeline: { id: 902, status: "running" },
      }),
      fakeMergeRequest({
        projectPath: "shop/ui-kit",
        iid: 466,
        title: "Button: loading state",
        author: "dev-a",
        state: "merged",
        updatedAt: "2026-11-29T10:00:00.000Z",
      }),
      fakeMergeRequest({
        projectPath: "shop/ui-kit",
        iid: 400,
        title: "Old merged change",
        author: "dev-a",
        state: "merged",
        updatedAt: "2026-10-01T10:00:00.000Z",
      }),
      fakeMergeRequest({
        projectPath: "backend/partner-dashboard",
        iid: 470,
        title: "Bump analytics SDK",
        author: "dev-d",
        assignees: ["dev-a"],
      }),
      fakeMergeRequest({
        projectPath: "backend/api",
        iid: 300,
        title: "Unrelated change",
        author: "dev-e",
      }),
    ],
    jobs: {
      900: [
        {
          id: 7001,
          name: "build",
          stage: "build",
          status: "success",
          duration: 72,
        },
        {
          id: 7002,
          name: "unit",
          stage: "test",
          status: "failed",
          duration: 220,
        },
      ],
    },
    traces: {
      7002: "\u001b[32m$ npm test\u001b[0m\nsection_start:1:step_script\r\n ok 1 retries\n ✕ times out after 3 attempts\nERROR: Job failed: exit code 1\n",
    },
  });
});

afterEach(async () => {
  await gitlab.close();
  rmSync(dataDir, { recursive: true, force: true });
});

interface TestRepositoryHead {
  path: string;
  branch: string | null;
  remoteUrls: string[];
}

type TestThreadEvent =
  | { seq: number; item: unknown }
  | { seq: number; input: unknown };

function threadEventRow(row: TestThreadEvent) {
  return "item" in row
    ? { seq: row.seq, type: "item/completed", data: { item: row.item } }
    : {
        seq: row.seq,
        type: "client/turn/requested",
        data: {
          initiator: "user",
          input: row.input,
        },
      };
}

async function setup(
  options: {
    keychainToken?: string | null;
    repositories?: Record<string, TestRepositoryHead[]>;
    origins?: Record<
      string,
      { originKind: "handoff" | "fork"; sourceThreadId: string }
    >;
    events?: Record<string, TestThreadEvent[]>;
  } = {},
) {
  const runCommand: CommandRunner = async (_file, args) => {
    keychainCalls.push(args);
    if (options.keychainToken === null || options.keychainToken === undefined)
      throw new Error("item not found");
    return { stdout: `${options.keychainToken}\n` };
  };
  const plugin = createMrDashboardPlugin({
    fetch: (input, init) => fetch(input, init),
    runCommand,
    platform: "darwin",
    now: () => NOW,
    requestTimeoutMs: 2_000,
  });
  const { pult, harness } = createFakePluginHost({
    pluginId: "pult--mr-dashboard",
    dataDir,
  });
  harness.sdk.stub("projects.list", async () => [
    {
      id: "proj_store",
      name: "storefront",
      gitRemoteUrl: `git@127.0.0.1:shop/storefront.git`,
    },
    {
      id: "proj_api",
      name: "api",
      gitRemoteUrl: `${gitlab.url}/backend/api.git`,
    },
    {
      id: "proj_other",
      name: "elsewhere",
      gitRemoteUrl: "git@code.example.org:shop/other.git",
    },
  ]);
  harness.sdk.stub(
    "environments.get",
    async ({ environmentId }: { environmentId: string }) =>
      environmentId === "env_personal"
        ? {
            id: environmentId,
            projectId: "proj_personal",
            branchName: null,
            isGitRepo: false,
            path: "/home/dev",
          }
        : {
            id: environmentId,
            projectId: "proj_store",
            branchName:
              environmentId === "env_payment" ? "feat/payment-retry" : "main",
            isGitRepo: true,
            path: `/work/${environmentId}`,
          },
  );
  harness.sdk.stub(
    "plugins.callRpc",
    async ({
      method,
      input,
    }: {
      method: string;
      input: { threadId: string };
    }) => {
      if (method !== "threadRepositoryHeads")
        throw new Error(`unexpected rpc ${method}`);
      return { repositories: options.repositories?.[input.threadId] ?? [] };
    },
  );
  harness.sdk.stub(
    "threads.events.list",
    async ({ threadId, afterSeq }: { threadId: string; afterSeq: string }) =>
      (options.events?.[threadId] ?? [])
        .filter((row) => row.seq > Number(afterSeq))
        .map(threadEventRow),
  );
  const environmentEvents: ((event: {
    id?: string;
    changes: readonly string[];
  }) => void)[] = [];
  harness.sdk.stub(
    "subscribe",
    ({
      callback,
    }: {
      callback: (event: { id?: string; changes: readonly string[] }) => void;
    }) => {
      environmentEvents.push(callback);
      return () => {};
    },
  );
  harness.sdk.stub(
    "threads.get",
    async ({ threadId }: { threadId: string }) => {
      if (threadId === "thr_missing")
        throw new experimental_PultHttpError({
          status: 404,
          message: "Thread not found",
          body: null,
          code: null,
        });
      return {
        id: threadId,
        archivedAt: null,
        ...options.origins?.[threadId],
        environmentId:
          threadId === "thr_payment"
            ? "env_payment"
            : threadId === "thr_main"
              ? "env_main"
              : threadId.startsWith("thr_personal")
                ? "env_personal"
                : null,
      };
    },
  );
  plugin(pult);
  const emitEnvironmentChange = (id: string, changes: readonly string[]) => {
    for (const callback of environmentEvents) callback({ id, changes });
  };
  const call = <T>(method: string, input: unknown) =>
    harness.behavior.callRpc(method, input) as Promise<T>;
  return { pult, harness, call, emitEnvironmentChange };
}

async function addTokenSource(
  call: <T>(method: string, input: unknown) => Promise<T>,
  token = "token-api",
) {
  const result = await call<{ source: SettingsView["sources"][number] }>(
    "saveSource",
    {
      sourceId: null,
      kind: "gitlab",
      host: gitlab.url,
      auth: { mode: "token" },
      token,
    },
  );
  return result.source;
}

describe("плагин MR dashboard", () => {
  it("подключает источник по токену и синхронизирует отношения", async () => {
    const { call } = await setup();
    const source = await addTokenSource(call);
    expect(source.connection).toMatchObject({
      state: "connected",
      user: { username: "dev-a" },
    });
    expect(source.hasToken).toBe(true);
    const sync = await call<SyncResult>("sync", null);
    expect(sync).toEqual({ sources: 1, mergeRequests: 5, errors: [] });

    const all = await call<Dashboard>("dashboard", {
      relation: "all",
      applicationIds: null,
      sort: "updated",
    });
    const byIid = new Map(all.mergeRequests.map((mr) => [mr.iid, mr]));
    expect([...byIid.keys()].sort()).toEqual([466, 470, 479, 482, 490]);
    expect(byIid.get(482)).toMatchObject({
      applicationId: `${source.id}:shop/storefront`,
      state: "open",
      relations: ["authored"],
      pipeline: { id: 900, status: "failed" },
      approvals: { given: 1, required: 2 },
      unresolvedDiscussions: 1,
      attention: ["pipeline_failed", "unresolved_discussions"],
    });
    expect(byIid.get(490)).toMatchObject({
      relations: ["review"],
      attention: ["review_requested"],
    });
    expect(byIid.get(470)).toMatchObject({
      relations: ["assigned"],
      applicationId: `${source.id}:backend/partner-dashboard`,
    });
    expect(byIid.get(466)).toMatchObject({ state: "merged", attention: [] });
    expect(all.needsMeCount).toBe(2);
    expect(
      all.applications.map((app) => [app.projectPath, app.origin, app.name]),
    ).toEqual([
      ["shop/storefront", "project", "storefront"],
      ["backend/api", "project", "api"],
      ["backend/partner-dashboard", "discovered", "partner-dashboard"],
      ["shop/ui-kit", "discovered", "ui-kit"],
    ]);
    expect(
      all.mergeRequests.every((mr) =>
        all.applications.some((app) => app.id === mr.applicationId),
      ),
    ).toBe(true);

    const filtered = await call<Dashboard>("dashboard", {
      relation: "all",
      applicationIds: [`${source.id}:backend/api`, `${source.id}:shop/ui-kit`],
      sort: "attention",
    });
    expect(filtered.mergeRequests.map((mr) => mr.iid).sort()).toEqual([
      466, 479,
    ]);
    const attention = await call<Dashboard>("dashboard", {
      relation: "all",
      applicationIds: null,
      sort: "attention",
    });
    expect(
      attention.mergeRequests
        .slice(0, 2)
        .map((mr) => mr.iid)
        .sort(),
    ).toEqual([482, 490]);

    const review = await call<Dashboard>("dashboard", {
      relation: "review",
      applicationIds: null,
      sort: "updated",
    });
    expect(review.mergeRequests.map((mr) => mr.iid)).toEqual([490]);
    const mine = await call<Dashboard>("dashboard", {
      relation: "mine",
      applicationIds: null,
      sort: "updated",
    });
    expect(mine.mergeRequests.map((mr) => mr.iid).sort()).toEqual([
      466, 479, 482,
    ]);
  });

  it("публикует обновление только когда данные изменились", async () => {
    const { call, harness } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    const published = () =>
      harness.inspection.realtimeSignals.filter(
        (signal) => signal.channel === MERGE_REQUESTS_CHANGED_CHANNEL,
      ).length;
    const afterFirst = published();
    expect(afterFirst).toBeGreaterThan(0);
    await call("sync", null);
    expect(published()).toBe(afterFirst);
    gitlab.state.mergeRequests[0]!.pipeline = { id: 905, status: "running" };
    await call("sync", null);
    expect(published()).toBe(afterFirst + 1);
  });

  it("показывает недоступный хост и сохраняет кэш", async () => {
    const { call } = await setup();
    const source = await addTokenSource(call);
    await call("sync", null);
    await gitlab.close();
    const sync = await call<SyncResult>("sync", null);
    expect(sync.errors).toEqual([
      expect.objectContaining({
        sourceId: source.id,
        error: expect.objectContaining({ kind: "unreachable" }),
      }),
    ]);
    const dashboard = await call<Dashboard>("dashboard", {
      relation: "all",
      applicationIds: null,
      sort: "updated",
    });
    expect(dashboard.mergeRequests).toHaveLength(5);
    expect(dashboard.sourceErrors[0]?.error.message).toContain(
      "Can't reach 127.0.0.1",
    );
    const settings = await call<SettingsView>("settings", null);
    expect(settings.sources[0]?.connection).toMatchObject({
      state: "error",
      error: { kind: "unreachable" },
    });
    gitlab = await startFakeGitlab();
  });

  it("возвращает ошибку GitLab, когда у токена нет scope api", async () => {
    const { call } = await setup();
    const source = await addTokenSource(call, "token-read");
    await call("sync", null);
    await expect(
      call("approve", { key: `${source.id}:shop/storefront!490` }),
    ).rejects.toMatchObject({
      code: "forbidden",
      message: expect.stringContaining("requires higher privileges"),
    });
  });

  it("читает токен из Keychain через переданный исполнитель команд", async () => {
    const { call } = await setup({ keychainToken: "token-api" });
    const result = await call<{ source: SettingsView["sources"][number] }>(
      "saveSource",
      {
        sourceId: null,
        kind: "gitlab",
        host: gitlab.url,
        auth: { mode: "keychain", service: "gitlab-token", account: null },
        token: null,
      },
    );
    expect(result.source.connection).toMatchObject({ state: "connected" });
    expect(keychainCalls[0]).toEqual([
      "find-generic-password",
      "-s",
      "gitlab-token",
      "-w",
    ]);
    const sync = await call<SyncResult>("sync", null);
    expect(sync.errors).toEqual([]);
  });

  it("сообщает об отсутствующем элементе Keychain как об ошибке учётных данных", async () => {
    const { call } = await setup({ keychainToken: null });
    const result = await call<{ source: SettingsView["sources"][number] }>(
      "saveSource",
      {
        sourceId: null,
        kind: "gitlab",
        host: gitlab.url,
        auth: { mode: "keychain", service: "missing-item", account: null },
        token: null,
      },
    );
    expect(result.source.connection).toMatchObject({
      state: "error",
      error: { kind: "credentials" },
    });
  });

  it("не принимает источник с токеном без токена", async () => {
    const { call } = await setup();
    await expect(
      call("saveSource", {
        sourceId: null,
        kind: "gitlab",
        host: gitlab.url,
        auth: { mode: "token" },
        token: null,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("отдаёт детали, лог джобы и выполняет действия", async () => {
    const { call } = await setup();
    const source = await addTokenSource(call);
    await call("sync", null);
    const key = `${source.id}:shop/storefront!482`;
    const detail = await call<{
      jobs: { id: number; status: string }[];
      discussions: { id: string; position: unknown }[];
      approvals: { approvedBy: { username: string }[] };
    }>("mergeRequest", { key });
    expect(detail.jobs.map((job) => [job.id, job.status])).toEqual([
      [7001, "success"],
      [7002, "failed"],
    ]);
    expect(detail.discussions).toEqual([
      expect.objectContaining({
        id: "disc-1",
        position: { path: "src/payment/retry.ts", line: 14 },
      }),
    ]);
    const trace = await call<{ tail: string; failedLines: number[] }>(
      "jobTrace",
      { key, jobId: 7002 },
    );
    expect(trace.tail).not.toContain("\u001b");
    expect(trace.tail).not.toContain("section_start");
    const lines = trace.tail.split("\n");
    expect(trace.failedLines.map((index) => lines[index])).toEqual([
      " ✕ times out after 3 attempts",
      "ERROR: Job failed: exit code 1",
    ]);
    const retried = await call<{ job: { status: string } }>("retryJob", {
      key,
      jobId: 7002,
    });
    expect(retried.job.status).toBe("pending");
    const reply = await call<{ noteWebUrl: string }>("replyToDiscussion", {
      key,
      discussionId: "disc-1",
      body: "Made it a setting.",
    });
    expect(reply.noteWebUrl).toContain(
      "/shop/storefront/-/merge_requests/482#note_",
    );
    await call("resolveDiscussion", {
      key,
      discussionId: "disc-1",
      resolved: true,
    });
    const after = await call<{ discussions: unknown[] }>("mergeRequest", {
      key,
    });
    expect(after.discussions).toEqual([]);
  });

  it("находит merge request по ветке проекта и по окружению", async () => {
    const { call } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    const byBranch = await call<{ mergeRequest: { iid: number } | null }>(
      "mergeRequestForBranch",
      {
        projectId: "proj_store",
        branch: "feat/payment-retry",
      },
    );
    expect(byBranch.mergeRequest?.iid).toBe(482);
    const none = await call<{ mergeRequest: unknown }>(
      "mergeRequestForBranch",
      {
        projectId: "proj_api",
        branch: "feat/payment-retry",
      },
    );
    expect(none.mergeRequest).toBeNull();
    const rows = await call<Record<string, { outcome: string }>>(
      "environmentMergeRequests",
      {
        keys: ["env_payment", "env_main"],
      },
    );
    expect(rows.env_payment).toMatchObject({
      outcome: "available",
      mergeRequest: { iid: 482 },
    });
    expect(rows.env_main).toEqual({ outcome: "absent" });
  });

  it("хранит состояние наблюдения с привязанным тредом", async () => {
    const { call } = await setup();
    const source = await addTokenSource(call);
    const key = `${source.id}:shop/storefront!482`;
    expect(await call("watchStates", { keys: [key] })).toEqual({
      [key]: { watching: false, threadId: null, updatedAt: null },
    });
    await call("setWatch", { key, watching: true, threadId: "thr_1" });
    expect(await call("watchStates", { keys: [key] })).toEqual({
      [key]: {
        watching: true,
        threadId: "thr_1",
        updatedAt: NOW.toISOString(),
      },
    });
  });

  it("скрывает приложение и добавляет дополнительный путь", async () => {
    const { call } = await setup();
    const source = await addTokenSource(call);
    await call("sync", null);
    await call("setApplication", {
      applicationId: `${source.id}:shop/storefront`,
      showInDashboard: false,
      watchByDefault: true,
      startThreadOnWatch: false,
    });
    const hidden = await call<Dashboard>("dashboard", {
      relation: "all",
      applicationIds: null,
      sort: "updated",
    });
    expect(hidden.mergeRequests.map((mr) => mr.iid).sort()).toEqual([
      466, 470, 479,
    ]);
    await call("addApplicationPath", {
      sourceId: source.id,
      projectPath: "shop/ui-kit",
    });
    const extra = await call<Dashboard>("dashboard", {
      relation: "all",
      applicationIds: [`${source.id}:shop/ui-kit`],
      sort: "updated",
    });
    expect(extra.mergeRequests.map((mr) => mr.iid)).toEqual([466]);
    await expect(
      call("removeApplicationPath", {
        applicationId: `${source.id}:backend/api`,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      call("removeApplicationPath", {
        applicationId: `${source.id}:backend/partner-dashboard`,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    await call("setApplication", {
      applicationId: `${source.id}:backend/partner-dashboard`,
      showInDashboard: false,
      watchByDefault: false,
      startThreadOnWatch: false,
    });
    const withoutDiscovered = await call<Dashboard>("dashboard", {
      relation: "all",
      applicationIds: null,
      sort: "updated",
    });
    expect(withoutDiscovered.mergeRequests.map((mr) => mr.iid).sort()).toEqual([
      466, 479,
    ]);
    const settings = await call<SettingsView>("settings", null);
    expect(
      settings.applications.find(
        (app) => app.projectPath === "backend/partner-dashboard",
      ),
    ).toMatchObject({ origin: "discovered", showInDashboard: false });
  });

  it("needs-me считает только свежие MR, где нужен пользователь, и раскладывает их по причинам", async () => {
    gitlab.state.mergeRequests.push(
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 520,
        title: "Own note to self",
        author: "dev-a",
        discussions: [
          {
            id: "self-1",
            notes: [
              {
                id: 70,
                author: "dev-a",
                body: "Remember to rename",
                createdAt: "2026-11-30T09:00:00.000Z",
                resolvable: true,
              },
            ],
          },
        ],
      }),
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 521,
        title: "Stale failed change",
        author: "dev-a",
        pipeline: { id: 950, status: "failed" },
        updatedAt: "2026-09-01T10:00:00.000Z",
      }),
    );
    const { harness, call } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    const all = await call<Dashboard>("dashboard", {
      relation: "all",
      applicationIds: null,
      sort: "updated",
    });
    expect(all.mergeRequests.find((mr) => mr.iid === 520)).toMatchObject({
      unresolvedDiscussions: 1,
      attention: [],
    });
    expect(all.mergeRequests.find((mr) => mr.iid === 521)?.attention).toEqual([
      "pipeline_failed",
    ]);
    expect(all.needsMeCount).toBe(2);
    expect(await call("needsMeCount", null)).toEqual({
      count: 2,
      review: 1,
      failedPipelines: 1,
      conflicts: 0,
      unresolvedDiscussions: 1,
    });
    const text = await harness.behavior.runCli(["needs-me"]);
    expect(text.stdout).toBe(
      "2 merge requests need you: 1 to review · 1 failed pipeline · 1 with unresolved threads",
    );
  });

  it("удаление источника стирает его кэш и токен", async () => {
    const { call } = await setup();
    const source = await addTokenSource(call);
    await call("sync", null);
    await call("removeSource", { sourceId: source.id });
    const dashboard = await call<Dashboard>("dashboard", {
      relation: "all",
      applicationIds: null,
      sort: "updated",
    });
    expect(dashboard).toMatchObject({ mergeRequests: [], hasSources: false });
  });
});

describe("CLI pult mr", () => {
  it("скрывает влитые MR в списке по сохранённой настройке и поддерживает разовый показ", async () => {
    const { call, harness } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    const run = harness.behavior.runCli;
    const filter = await run(["display", "--hide-merged", "on", "--json"]);
    expect(filter.exitCode).toBe(0);
    expect(JSON.parse(filter.stdout)).toMatchObject({
      display: { hideMerged: true },
    });

    const query = { relation: "all", applicationIds: null, sort: "updated" };
    const filtered = await call<Dashboard>("dashboard", query);
    expect(filtered.mergeRequests.map((mr) => mr.iid).sort()).toEqual([
      470, 479, 482, 490,
    ]);
    const all = await call<Dashboard>("dashboard", {
      ...query,
      includeHiddenMerged: true,
    });
    expect(all.mergeRequests.map((mr) => mr.iid)).toContain(466);
    expect(filtered.needsMeCount).toBe(all.needsMeCount);

    const list = await run(["list", "--json"]);
    const includingMerged = await run([
      "list",
      "--include-hidden-merged",
      "--json",
    ]);
    expect(
      JSON.parse(list.stdout).mergeRequests.map(
        (mr: { iid: number }) => mr.iid,
      ),
    ).not.toContain(466);
    expect(
      JSON.parse(includingMerged.stdout).mergeRequests.map(
        (mr: { iid: number }) => mr.iid,
      ),
    ).toContain(466);
  });

  it("печатает справку с кодом 0", async () => {
    const { harness } = await setup();
    const help = await harness.behavior.runCli(["--help"]);
    expect(help.exitCode).toBe(0);
    for (const command of [
      "list",
      "show",
      "jobs",
      "log",
      "watch",
      "unwatch",
      "sync",
      "sources",
    ])
      expect(help.stdout).toContain(command);
    expect((await harness.behavior.runCli(["log", "--help"])).exitCode).toBe(0);
  });

  it("добавляет источник с токеном из stdin-опции и выводит список в JSON", async () => {
    const { harness } = await setup();
    const added = await harness.behavior.runCli([
      "source",
      "add",
      gitlab.url,
      "--token",
      "token-api",
      "--json",
    ]);
    expect(added.exitCode).toBe(0);
    expect(added.stdout).not.toContain("token-api");
    expect((await harness.behavior.runCli(["sync"])).stdout).toContain(
      "Synced 5 merge request(s)",
    );
    const list = await harness.behavior.runCli([
      "list",
      "--rel",
      "review",
      "--json",
    ]);
    expect(JSON.parse(list.stdout)).toMatchObject({
      ok: true,
      mergeRequests: [expect.objectContaining({ iid: 490 })],
    });
    const show = await harness.behavior.runCli(["show", "shop/storefront!482"]);
    expect(show.exitCode).toBe(0);
    expect(show.stdout).toContain("Approvals: 1/2 (dev-b)");
    expect(show.stdout).toContain("src/payment/retry.ts:14");
    const log = await harness.behavior.runCli([
      "log",
      "!482",
      "unit",
      "--app",
      "storefront",
    ]);
    expect(log.stdout).toContain("ERROR: Job failed");
    const watch = await harness.behavior.runCli([
      "watch",
      `${gitlab.url}/shop/storefront/-/merge_requests/482`,
      "--thread",
      "thr_9",
      "--json",
    ]);
    expect(JSON.parse(watch.stdout)).toMatchObject({
      watch: { watching: true, threadId: "thr_9" },
    });
  });

  it("jobs группирует задания по стадиям, параллельные — в одну строку, скрытые стадии свёрнуты", async () => {
    gitlab.state.jobs[900]!.push(
      {
        id: 7003,
        name: "e2e 1/2",
        stage: "test",
        status: "success",
        duration: 30,
      },
      {
        id: 7004,
        name: "e2e 2/2",
        stage: "test",
        status: "success",
        duration: 31,
      },
      {
        id: 7005,
        name: "deploy:review",
        stage: "deploy",
        status: "manual",
        duration: null,
      },
    );
    const { harness, call } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    const text = await harness.behavior.runCli(["jobs", "shop/storefront!482"]);
    expect(text.stdout.split("\n")).toEqual([
      "build — success (1 job)",
      "  7001\tbuild\tsuccess\t72s",
      "test — failed (3 jobs)",
      "  7002\tunit\tfailed\t220s",
      "  e2e ×2 — success (--all lists its jobs)",
      "deploy — manual (1 job, hidden stage, --all lists its jobs)",
    ]);
    const all = await harness.behavior.runCli([
      "jobs",
      "shop/storefront!482",
      "--all",
    ]);
    expect(all.stdout).toContain("    7004\te2e 2/2\tsuccess\t31s");
    expect(all.stdout).toContain("  7005\tdeploy:review\tmanual");
    const json = JSON.parse(
      (await harness.behavior.runCli(["jobs", "shop/storefront!482", "--json"]))
        .stdout,
    ) as {
      stages: {
        name: string;
        hidden: boolean;
        groups: { name: string; jobs: unknown[] }[];
      }[];
    };
    expect(
      json.stages.map((stage) => [
        stage.name,
        stage.hidden,
        stage.groups.map((group) => [group.name, group.jobs.length]),
      ]),
    ).toEqual([
      ["build", false, [["build", 1]]],
      [
        "test",
        false,
        [
          ["unit", 1],
          ["e2e", 2],
        ],
      ],
      ["deploy", true, [["deploy:review", 1]]],
    ]);
  });

  it("activity печатает историю по времени и фильтрует комментарии и события", async () => {
    gitlab.state.mergeRequests[0]!.discussions.push(
      {
        id: "sys-1",
        notes: [
          {
            id: 40,
            author: "dev-a",
            body: "added 1 commit\n\n<ul><li>a1b2c3d4e5f6 - Retry declined charges</li></ul>",
            createdAt: "2026-11-30T08:00:00.000Z",
            system: true,
          },
        ],
      },
      {
        id: "sys-2",
        notes: [
          {
            id: 41,
            author: "dev-b",
            body: "approved this merge request",
            createdAt: "2026-11-30T09:30:00.000Z",
            system: true,
          },
        ],
      },
    );
    gitlab.state.mergeRequests[0]!.discussions[0]!.notes.push({
      id: 33,
      author: "dev-a",
      body: "Three is the processor limit.",
      createdAt: "2026-11-30T09:05:00.000Z",
      resolvable: true,
    });
    const { harness, call } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    const text = await harness.behavior.runCli([
      "activity",
      "shop/storefront!482",
    ]);
    expect(text.stdout.split("\n")).toEqual([
      "2026-11-30 08:00  @dev-a  added 1 commit",
      "    a1b2c3d4  Retry declined charges",
      "2026-11-30 09:00  @dev-b on src/payment/retry.ts:14 [unresolved] [disc-1]: Why 3 retries?",
      "    ↳ @dev-a: Three is the processor limit.",
      "2026-11-30 09:30  @dev-b  approved this merge request",
    ]);
    const comments = await harness.behavior.runCli([
      "activity",
      "shop/storefront!482",
      "--comments",
      "--json",
    ]);
    expect(JSON.parse(comments.stdout)).toMatchObject({
      ok: true,
      filter: "comments",
      complete: true,
      entries: [{ type: "comment", id: "disc-1", repliesCount: 1 }],
    });
    const history = await harness.behavior.runCli([
      "activity",
      "shop/storefront!482",
      "--history",
    ]);
    expect(history.stdout).not.toContain("Why 3 retries?");
    expect(history.stdout).toContain("approved this merge request");
    const both = await harness.behavior.runCli([
      "activity",
      "shop/storefront!482",
      "--comments",
      "--history",
    ]);
    expect(both.exitCode).toBe(1);
  });

  it("activity кэширует ответ и перечитывает его после действия с MR", async () => {
    const { harness, call } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    const discussionCalls = () =>
      gitlab.state.calls.filter((entry) =>
        entry.path.endsWith("/merge_requests/482/discussions"),
      ).length;
    const before = discussionCalls();
    await harness.behavior.runCli(["activity", "shop/storefront!482"]);
    await harness.behavior.runCli(["activity", "shop/storefront!482"]);
    expect(discussionCalls() - before).toBe(1);
    await call("resolveDiscussion", {
      key: `${(await call<SettingsView>("settings", null)).sources[0]!.id}:shop/storefront!482`,
      discussionId: "disc-1",
      resolved: true,
    });
    const after = await harness.behavior.runCli([
      "activity",
      "shop/storefront!482",
    ]);
    expect(after.stdout).toContain("[resolved]");
  });

  it("CLI показывает HTML ботов читаемым текстом, а прокси отдаёт загрузки проекта", async () => {
    const secret = "0123456789abcdef0123456789abcdef";
    gitlab.state.uploads[`shop/storefront/${secret}/shot.png`] = {
      contentType: "image/png",
      body: new Uint8Array([137, 80, 78, 71]),
    };
    const mergeRequest = gitlab.state.mergeRequests[0]!;
    mergeRequest.description = `<details><summary>Plan</summary>\n\nShip it :rocket: ![shot](/uploads/${secret}/shot.png)\n\n</details>`;
    mergeRequest.discussions[0]!.notes[0]!.body = CHECK_BOT_COMMENT;
    const { harness, call } = await setup();
    const source = await addTokenSource(call);
    await call("sync", null);

    const activity = await harness.behavior.runCli([
      "activity",
      "shop/storefront!482",
    ]);
    const show = await harness.behavior.runCli(["show", "shop/storefront!482"]);

    expect(activity.stdout).toContain(
      "[disc-1]: Fails 🚫 The description has no screenshot",
    );
    expect(activity.stdout).not.toMatch(/<\/?(table|td|p|a)\b|<!--/);
    expect(show.stdout).toContain(
      `Description:\n  Plan\n\n  Ship it 🚀 [image: shot]`,
    );
    expect(show.stdout).not.toContain("<details>");

    const query = new URLSearchParams({
      source: source.id,
      project: "shop/storefront",
      secret,
      file: "shot.png",
    });
    const image = await harness.behavior.fetchHttp(
      "GET",
      `/upload?${query.toString()}`,
    );
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    query.set("project", "shop/unknown");
    const unknown = await harness.behavior.fetchHttp(
      "GET",
      `/upload?${query.toString()}`,
    );
    expect(unknown.status).toBe(404);
  });

  it("сообщает об ошибке для ссылки без приложения", async () => {
    const { harness } = await setup();
    const result = await harness.behavior.runCli(["show", "!482", "--json"]);
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: false });
  });

  it("меняет настройки отображения", async () => {
    const { harness } = await setup();
    const result = await harness.behavior.runCli([
      "display",
      "--refresh",
      "15",
      "--open-comments",
      "source-site",
      "--hidden-stages",
      "Deploy, review ,deploy",
      "--collapse-older",
      "14",
      "--confirm-stages",
      "Deploy,prod",
      "--json",
    ]);
    expect(JSON.parse(result.stdout)).toEqual({
      ok: true,
      display: {
        showOnThreadRows: true,
        openComments: "source-site",
        refreshIntervalMinutes: 15,
        hiddenStages: ["deploy", "review"],
        collapseOlderThanDays: 14,
        hideMerged: false,
        confirmStages: ["deploy", "prod"],
      },
    });
    const bad = await harness.behavior.runCli([
      "display",
      "--collapse-older",
      "-1",
    ]);
    expect(bad.exitCode).not.toBe(0);
    const text = await harness.behavior.runCli([
      "display",
      "--hidden-stages",
      "",
    ]);
    expect(text.stdout).toContain("Hidden pipeline stages: none");
    expect(text.stdout).toContain(
      "Collapse merge requests older than: 14 days",
    );
    expect(text.stdout).toContain("Confirm runs in stages: deploy, prod");
  });
});

describe("MR треда: бейдж, сегмент и CLI", () => {
  it("находит MR по ветке окружения и отдаёт состояние наблюдения", async () => {
    const { call } = await setup();
    const source = await addTokenSource(call);
    await call("sync", null);
    const rows = await call<Record<string, EnvironmentMergeRequest>>(
      "environmentMergeRequests",
      { keys: ["env_payment", "env_main"] },
    );
    expect(rows.env_payment).toMatchObject({
      outcome: "available",
      mergeRequest: {
        iid: 482,
        attention: ["pipeline_failed", "unresolved_discussions"],
      },
    });
    expect(rows.env_main).toEqual({ outcome: "absent" });

    const key = `${source.id}:shop/storefront!482`;
    await call("setWatch", { key, watching: true, threadId: "thr_payment" });
    const found = await call<ThreadMergeRequests>("threadMergeRequests", {
      threadId: "thr_payment",
    });
    expect(found).toMatchObject({
      threadId: "thr_payment",
      environmentId: "env_payment",
      mergeRequests: [
        {
          mergeRequest: { key },
          origins: ["environment"],
          repositoryPath: "/work/env_payment",
          watch: { watching: true, threadId: "thr_payment" },
        },
      ],
    });
  });

  it("не находит MR у треда без окружения и у удалённого треда", async () => {
    const { call } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    for (const threadId of ["thr_bare", "thr_missing"])
      expect(
        await call<ThreadMergeRequests>("threadMergeRequests", { threadId }),
      ).toEqual({ threadId, environmentId: null, mergeRequests: [] });
  });

  it("показывает MR рабочих веток и подтверждённое создание, пропускает посторонние ссылки", async () => {
    const storefrontUrl = `${gitlab.url}/shop/storefront/-/merge_requests/482`;
    const { call } = await setup({
      repositories: {
        thr_personal: [
          {
            path: "/work/storefront",
            branch: "feat/payment-retry",
            remoteUrls: ["git@127.0.0.1:shop/storefront.git"],
          },
          {
            path: "/work/api",
            branch: "perf/category-cache",
            remoteUrls: [`${gitlab.url}/backend/api.git`],
          },
          {
            path: "/work/notes",
            branch: "main",
            remoteUrls: [],
          },
        ],
      },
      events: {
        thr_personal: [
          {
            seq: 3,
            item: {
              type: "commandExecution",
              command: "glab mr create --fill",
              status: "completed",
              exitCode: 0,
              aggregatedOutput: `Creating merge request\n${storefrontUrl}\n`,
            },
          },
          {
            seq: 5,
            item: {
              type: "agentMessage",
              text: `Opened ${gitlab.url}/backend/api/-/merge_requests/300 and earlier shipped shop/ui-kit!466.`,
            },
          },
          {
            seq: 6,
            item: {
              type: "reasoning",
              summary: ["shop/ui-kit!400"],
              content: [],
            },
          },
        ],
      },
    });
    await addTokenSource(call);
    await call("sync", null);
    const found = await call<ThreadMergeRequests>("threadMergeRequests", {
      threadId: "thr_personal",
    });
    expect(found.environmentId).toBe("env_personal");
    expect(
      found.mergeRequests.map((entry) => [
        `${entry.mergeRequest.projectPath}!${entry.mergeRequest.iid}`,
        entry.mergeRequest.state,
        entry.origins,
        entry.repositoryPath,
      ]),
    ).toEqual([
      [
        "shop/storefront!482",
        "open",
        ["repository", "reference"],
        "/work/storefront",
      ],
      ["backend/api!479", "open", ["repository"], "/work/api"],
    ]);
  });

  it("читает события треда только с последнего просмотренного места", async () => {
    const events: Record<string, TestThreadEvent[]> = { thr_personal_scan: [] };
    const { call, harness } = await setup({ events });
    const source = await addTokenSource(call);
    await call("sync", null);
    events.thr_personal_scan!.push({
      seq: 1,
      input: [
        {
          type: "text",
          mentions: [
            {
              resource: {
                kind: "plugin",
                pluginId: "pult--mr-dashboard",
                itemId: `${source.id}:shop/ui-kit!466`,
              },
            },
          ],
        },
      ],
    });
    const first = await call<ThreadMergeRequests>("threadMergeRequests", {
      threadId: "thr_personal_scan",
    });
    expect(first.mergeRequests.map((entry) => entry.mergeRequest.iid)).toEqual([
      466,
    ]);
    events.thr_personal_scan!.push({
      seq: 2,
      item: {
        type: "toolCall",
        tool: "create_merge_request",
        status: "completed",
        result: {
          web_url: `${gitlab.url}/shop/storefront/-/merge_requests/490`,
        },
      },
    });
    const listed: string[] = [];
    harness.sdk.stub(
      "threads.events.list",
      async ({
        threadId,
        afterSeq,
      }: {
        threadId: string;
        afterSeq: string;
      }) => {
        listed.push(afterSeq);
        return (events[threadId] ?? [])
          .filter((row) => row.seq > Number(afterSeq))
          .map(threadEventRow);
      },
    );
    const second = await call<ThreadMergeRequests>("threadMergeRequests", {
      threadId: "thr_personal_scan",
    });
    expect(listed).toEqual(["1"]);
    expect(second.mergeRequests.map((entry) => entry.mergeRequest.iid)).toEqual(
      [490, 466],
    );
  });

  it("бейдж строки треда: неизвестно до сбора, затем первый MR и число остальных", async () => {
    const { call } = await setup({
      repositories: {
        thr_personal: [
          {
            path: "/work/storefront",
            branch: "feat/payment-retry",
            remoteUrls: ["git@127.0.0.1:shop/storefront.git"],
          },
          {
            path: "/work/api",
            branch: "perf/category-cache",
            remoteUrls: [`${gitlab.url}/backend/api.git`],
          },
        ],
      },
    });
    await addTokenSource(call);
    await call("sync", null);
    expect(
      await call<Record<string, ThreadMergeRequestBadge>>(
        "threadMergeRequestBadges",
        { keys: ["thr_personal"] },
      ),
    ).toEqual({ thr_personal: { outcome: "unknown" } });
    await call("threadMergeRequests", { threadId: "thr_personal" });
    await call("threadMergeRequests", { threadId: "thr_bare" });
    const badges = await call<Record<string, ThreadMergeRequestBadge>>(
      "threadMergeRequestBadges",
      { keys: ["thr_personal", "thr_bare"] },
    );
    expect(badges.thr_personal).toMatchObject({
      outcome: "available",
      mergeRequest: { iid: 482 },
      others: 1,
    });
    expect(badges.thr_bare).toEqual({ outcome: "absent" });
  });

  it("находит MR по вставленной ссылке в уже просмотренном треде и сохраняет прежние привязки", async () => {
    const { call, pult } = await setup({
      events: {
        thr_personal: [
          {
            seq: 1,
            input: [
              {
                type: "text",
                text: `${gitlab.url}/shop/storefront/-/merge_requests/482\nпоправь конфликты`,
                mentions: [],
              },
            ],
          },
        ],
      },
    });
    const source = await addTokenSource(call);
    await call("sync", null);
    const kept = `${source.id}:shop/ui-kit!466`;
    pult.storage
      .database()
      .prepare(
        `INSERT INTO thread_merge_requests (thread_id, scanned_seq, refs, found, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        "thr_personal",
        1,
        JSON.stringify({ keys: [kept] }),
        JSON.stringify([
          { key: kept, origins: ["reference"], repositoryPath: null },
        ]),
        NOW.toISOString(),
      );
    const found = await call<ThreadMergeRequests>("threadMergeRequests", {
      threadId: "thr_personal",
    });
    expect(
      found.mergeRequests.map((entry) => [
        entry.mergeRequest.iid,
        entry.origins,
      ]),
    ).toEqual([
      [482, ["reference"]],
      [466, ["reference"]],
    ]);
  });

  it("собирает MR в начале хода, не дожидаясь ответа агента", async () => {
    const { call, harness } = await setup({
      events: {
        thr_personal: [
          {
            seq: 1,
            input: [
              {
                type: "text",
                text: `${gitlab.url}/shop/storefront/-/merge_requests/482`,
              },
            ],
          },
        ],
      },
    });
    await addTokenSource(call);
    await call("sync", null);
    await harness.behavior.emitThreadEvent("thread.active", {
      thread: makeThreadResponse({ id: "thr_personal" }),
    });
    await vi.waitFor(async () => {
      expect(
        await call<Record<string, ThreadMergeRequestBadge>>(
          "threadMergeRequestBadges",
          { keys: ["thr_personal"] },
        ),
      ).toMatchObject({
        thr_personal: { outcome: "available", mergeRequest: { iid: 482 } },
      });
    });
  });

  it("пересобирает старые привязки и убирает бейдж случайно упомянутого MR", async () => {
    const { call, pult } = await setup({
      events: {
        thr_personal: [
          {
            seq: 1,
            item: { type: "agentMessage", text: "См. shop/ui-kit!466." },
          },
        ],
      },
    });
    const source = await addTokenSource(call);
    await call("sync", null);
    const db = pult.storage.database();
    db.prepare(`INSERT INTO thread_merge_requests (thread_id, scanned_seq, refs, found, updated_at)
      VALUES (?, ?, ?, ?, ?)`).run(
      "thr_personal",
      1,
      JSON.stringify([
        {
          kind: "project",
          sourceId: source.id,
          projectPath: "shop/ui-kit",
          iid: 466,
        },
      ]),
      JSON.stringify([
        {
          key: `${source.id}:shop/ui-kit!466`,
          origins: ["reference"],
          repositoryPath: null,
        },
      ]),
      NOW.toISOString(),
    );
    const badges = () =>
      call<Record<string, ThreadMergeRequestBadge>>(
        "threadMergeRequestBadges",
        { keys: ["thr_personal"] },
      );
    expect(await badges()).toEqual({ thr_personal: { outcome: "unknown" } });
    expect(
      await call<ThreadMergeRequests>("threadMergeRequests", {
        threadId: "thr_personal",
      }),
    ).toMatchObject({ mergeRequests: [] });
    expect(await badges()).toEqual({ thr_personal: { outcome: "absent" } });
  });

  it.each(["handoff", "fork"] as const)(
    "подхватывает MR исходного треда для %s без своих изменений и не переносит путь старого worktree",
    async (originKind) => {
      const { call } = await setup({
        origins: { thr_main: { originKind, sourceThreadId: "thr_payment" } },
      });
      const source = await addTokenSource(call);
      await call("sync", null);
      const key = `${source.id}:shop/storefront!482`;
      const input = { threadId: "thr_main" };
      const found = await call<ThreadMergeRequests>(
        "threadMergeRequests",
        input,
      );
      expect(found).toMatchObject({
        environmentId: "env_main",
        mergeRequests: [
          { mergeRequest: { key }, origins: ["source"], repositoryPath: null },
        ],
      });
      expect(
        await call("internal_DO_NOT_USE_threadMergeRequests", input),
      ).toMatchObject({
        mergeRequests: [{ key, isInherited: true, repositoryPath: null }],
      });
    },
  );

  it("сохраняет найденный MR при удалённом worktree исходного треда", async () => {
    const { call, harness } = await setup({
      origins: {
        thr_main: { originKind: "handoff", sourceThreadId: "thr_payment" },
      },
    });
    await addTokenSource(call);
    await call("sync", null);
    await call("threadMergeRequests", { threadId: "thr_payment" });
    harness.sdk.stub("environments.get", async () => {
      throw new experimental_PultHttpError({
        status: 404,
        message: "Environment not found",
        body: null,
        code: null,
      });
    });
    expect(
      await call("threadMergeRequests", { threadId: "thr_payment" }),
    ).toMatchObject({
      mergeRequests: [{ origins: ["environment"], repositoryPath: null }],
    });
    expect(
      await call("threadMergeRequests", { threadId: "thr_main" }),
    ).toMatchObject({
      mergeRequests: [{ origins: ["source"], repositoryPath: null }],
    });
  });

  it("находит MR через несколько продолжений и останавливается на цикле", async () => {
    const { call } = await setup({
      origins: {
        thr_main: { originKind: "handoff", sourceThreadId: "thr_fork" },
        thr_fork: { originKind: "fork", sourceThreadId: "thr_payment" },
        thr_loop: { originKind: "fork", sourceThreadId: "thr_loop" },
      },
    });
    await addTokenSource(call);
    await call("sync", null);
    expect(
      await call("threadMergeRequests", { threadId: "thr_main" }),
    ).toMatchObject({
      mergeRequests: [{ origins: ["source"], repositoryPath: null }],
    });
    expect(
      await call("threadMergeRequests", { threadId: "thr_loop" }),
    ).toMatchObject({
      mergeRequests: [],
    });
  });

  it("в новом треде собственный MR имеет приоритет над исходным", async () => {
    const { call } = await setup({
      origins: {
        thr_main: { originKind: "handoff", sourceThreadId: "thr_payment" },
      },
      repositories: {
        thr_main: [
          {
            path: "/work/api",
            branch: "perf/category-cache",
            remoteUrls: [`${gitlab.url}/backend/api.git`],
          },
        ],
      },
    });
    await addTokenSource(call);
    await call("sync", null);
    await call("threadMergeRequests", { threadId: "thr_payment" });
    expect(
      await call("threadMergeRequests", { threadId: "thr_main" }),
    ).toMatchObject({
      mergeRequests: [{ origins: ["repository"], repositoryPath: "/work/api" }],
    });
  });

  it("отдаёт MR треда, дифф и отметки Viewed по внутреннему контракту для вкладки Diff", async () => {
    const { call } = await setup();
    const source = await addTokenSource(call);
    await call("sync", null);
    const listed = await call<{
      mergeRequests: {
        key: string;
        reference: string;
        needsAttention: boolean;
        pipelineRunning: boolean;
        repositoryPath: string | null;
      }[];
    }>("internal_DO_NOT_USE_threadMergeRequests", { threadId: "thr_payment" });
    const key = `${source.id}:shop/storefront!482`;
    expect(listed.mergeRequests).toEqual([
      expect.objectContaining({
        key,
        reference: "shop/storefront!482",
        needsAttention: true,
        pipelineRunning: false,
        repositoryPath: "/work/env_payment",
      }),
    ]);
    const diff = await call<{ files: { path: string; viewed: boolean }[] }>(
      "internal_DO_NOT_USE_mergeRequestDiff",
      { key },
    );
    expect(diff.files.map((file) => file.path)).toContain(
      "src/payment/retry.ts",
    );
    await call("internal_DO_NOT_USE_setMergeRequestDiffViewed", {
      key,
      paths: ["src/payment/retry.ts"],
      viewed: true,
    });
    const changes = await call<MergeRequestChanges>("changes", { key });
    expect(
      changes.files.find((file) => file.path === "src/payment/retry.ts")
        ?.viewed,
    ).toBe(true);
  });

  it("pult mr thread перечисляет все MR треда", async () => {
    const { call, harness } = await setup({
      repositories: {
        thr_personal: [
          {
            path: "/work/storefront",
            branch: "feat/payment-retry",
            remoteUrls: ["git@127.0.0.1:shop/storefront.git"],
          },
          {
            path: "/work/api",
            branch: "perf/category-cache",
            remoteUrls: [`${gitlab.url}/backend/api.git`],
          },
        ],
      },
    });
    await addTokenSource(call);
    await call("sync", null);
    const result = await harness.behavior.runCli(["thread", "thr_personal"]);
    expect(result.exitCode).toBe(0);
    const lines = result.stdout.split("\n");
    expect(
      lines.filter(
        (line) => line.startsWith("api!") || line.startsWith("storefront!"),
      ),
    ).toEqual([
      expect.stringMatching(/^storefront!482\tPayment: retry failed charges/),
      expect.stringMatching(/^api!479\tCatalog: cache category tree/),
    ]);
    expect(result.stdout).toContain("  Found by: repository in /work/api");
    const empty = await harness.behavior.runCli(["thread", "thr_bare"]);
    expect(empty.stdout).toContain("No merge requests for thread thr_bare.");
  });

  it("сбрасывает кэш строки при смене ветки, но не при смене статуса работы", async () => {
    const { harness, emitEnvironmentChange } = await setup();
    const invalidations = () =>
      harness.inspection.experimental_rpcInvalidations.filter((tags) =>
        tags?.includes(environmentMergeRequestTag("env_payment")),
      ).length;
    emitEnvironmentChange("env_payment", ["work-status-changed"]);
    expect(invalidations()).toBe(0);
    emitEnvironmentChange("env_payment", ["metadata-changed"]);
    emitEnvironmentChange("env_payment", ["git-branches-changed"]);
    expect(invalidations()).toBe(2);
  });

  it("pult mr thread показывает MR треда и наблюдение", async () => {
    const { call, harness } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    const text = await harness.behavior.runCli(["thread"], {
      threadId: "thr_payment",
    });
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain("Payment: retry failed charges");
    expect(text.stdout).toContain("Watch: not watched");
    const none = await harness.behavior.runCli(["thread", "thr_main"]);
    expect(none.stdout).toContain("No merge requests for thread thr_main.");
    const json = await harness.behavior.runCli([
      "thread",
      "thr_payment",
      "--json",
    ]);
    expect(JSON.parse(json.stdout)).toMatchObject({
      ok: true,
      environmentId: "env_payment",
      mergeRequests: [{ mergeRequest: { iid: 482 } }],
    });
  });

  it("pult mr thread без треда объясняет, что передать", async () => {
    const { harness } = await setup();
    const result = await harness.behavior.runCli(["thread", "--json"]);
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
    });
  });
});

const KEY_482 = () => `${sourceIdOf()}:shop/storefront!482`;
let currentSourceId = "";
function sourceIdOf(): string {
  return currentSourceId;
}

async function setupWithSource() {
  const context = await setup();
  const source = await addTokenSource(context.call);
  currentSourceId = source.id;
  await context.call<SyncResult>("sync", null);
  return context;
}

function helperThreads(harness: Awaited<ReturnType<typeof setup>>["harness"]) {
  const spawned: { title: string; prompt: string; visibility: string }[] = [];
  const archived: string[] = [];
  harness.sdk.stub(
    "threads.spawn",
    async (input: { title: string; prompt: string; visibility: string }) => {
      spawned.push(input);
      return makeThreadResponse({
        id: `thr_helper${spawned.length}`,
        providerId: "claude-code",
      });
    },
  );
  harness.sdk.stub(
    "threads.archive",
    async ({ threadId }: { threadId: string }) => {
      archived.push(threadId);
      return {};
    },
  );
  harness.sdk.stub("providers.list", async () => [
    { id: "claude-code", displayName: "Claude Code" },
  ]);
  const answer = (text: string | null) =>
    harness.behavior.emitThreadEvent("thread.idle", {
      thread: makeThreadResponse({ id: `thr_helper${spawned.length}` }),
      lastAssistantText: text,
    });
  return { spawned, archived, answer };
}

async function settle(): Promise<void> {
  for (let index = 0; index < 5; index += 1)
    await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("просмотренные файлы", () => {
  it("хранит отметки до пуша, который меняет файл, и считает прогресс", async () => {
    const { call } = await setupWithSource();
    const key = KEY_482();
    const first = await call<MergeRequestChanges>("changes", { key });
    expect(first.headSha).toBe("aaa111");
    expect(first.files.map((file) => [file.path, file.status])).toEqual([
      ["src/payment/retry.ts", "modified"],
      ["src/payment/backoff.ts", "added"],
      ["src/payment/retry.test.ts", "modified"],
    ]);
    expect(first.files[0]).toMatchObject({ additions: 3, deletions: 2 });
    expect(first.progress).toEqual({ viewed: 0, total: 3 });
    expect(
      await call<Record<string, ViewedProgress | null>>("viewedProgress", {
        keys: [key, `${sourceIdOf()}:shop/storefront!490`],
      }),
    ).toEqual({
      [key]: { viewed: 0, total: 3 },
      [`${sourceIdOf()}:shop/storefront!490`]: null,
    });

    const marked = await call<{ progress: ViewedProgress }>("setViewed", {
      key,
      paths: ["src/payment/retry.ts", "src/payment/backoff.ts"],
      viewed: true,
    });
    expect(marked.progress).toEqual({ viewed: 2, total: 3 });

    const mr = gitlab.state.mergeRequests.find((entry) => entry.iid === 482)!;
    mr.headSha = "bbb222";
    mr.diffs[1]!.diff =
      "@@ -0,0 +1,3 @@\n+export function backoff(limit: number) {\n+  return limit * 250;\n+}\n";
    const after = await call<MergeRequestChanges>("changes", { key });
    expect(
      after.files.map((file) => [
        file.path,
        file.viewed,
        file.changedSinceViewed,
      ]),
    ).toEqual([
      ["src/payment/retry.ts", true, false],
      ["src/payment/backoff.ts", false, true],
      ["src/payment/retry.test.ts", false, false],
    ]);
    expect(after.progress).toEqual({ viewed: 1, total: 3 });

    const again = await call<{ progress: ViewedProgress }>("setViewed", {
      key,
      paths: ["src/payment/backoff.ts"],
      viewed: true,
    });
    expect(again.progress).toEqual({ viewed: 2, total: 3 });
    const cleared = await call<{ progress: ViewedProgress }>("setViewed", {
      key,
      paths: ["src/payment/retry.ts"],
      viewed: false,
    });
    expect(cleared.progress).toEqual({ viewed: 1, total: 3 });
  });

  it("отказывает в отметке файла, которого нет в изменениях", async () => {
    const { call } = await setupWithSource();
    await expect(
      call("setViewed", {
        key: KEY_482(),
        paths: ["src/unknown.ts"],
        viewed: true,
      }),
    ).rejects.toThrow(
      "Not a changed file of this merge request: src/unknown.ts",
    );
  });

  it("читает изменения через старый эндпоинт changes и помечает слишком большие файлы", async () => {
    gitlab.state.diffsEndpoint = "changes";
    gitlab.state.mergeRequests[0]!.diffs.push({
      oldPath: "assets/huge.json",
      newPath: "assets/huge.json",
      diff: "",
      tooLarge: true,
    });
    const { call } = await setupWithSource();
    const changes = await call<MergeRequestChanges>("changes", {
      key: KEY_482(),
    });
    expect(changes.files).toHaveLength(4);
    expect(changes.files[3]).toMatchObject({
      path: "assets/huge.json",
      tooLarge: true,
      patch: "",
    });
  });

  it("pult mr viewed отмечает файлы и печатает список с прогрессом", async () => {
    const { harness } = await setupWithSource();
    const set = await harness.behavior.runCli([
      "viewed",
      "shop/storefront!482",
      "--file",
      "src/payment/retry.ts",
      "--set",
    ]);
    expect(set.stdout).toBe("Marked 1 file. 1 of 3 files viewed.");
    const list = await harness.behavior.runCli([
      "viewed",
      "shop/storefront!482",
    ]);
    expect(list.stdout).toContain("1 of 3 files viewed");
    expect(list.stdout).toContain("[x] src/payment/retry.ts\t+3 -2");
    expect(list.stdout).toContain("[ ] src/payment/backoff.ts\t+3 -0, added");
    const lonely = await harness.behavior.runCli([
      "viewed",
      "shop/storefront!482",
      "--set",
    ]);
    expect(lonely.exitCode).not.toBe(0);
  });
});

describe("запуск джоб", () => {
  beforeEach(() => {
    gitlab.state.jobs[900]!.push(
      {
        id: 7010,
        name: "deploy:review",
        stage: "deploy",
        status: "manual",
        duration: null,
      },
      {
        id: 7011,
        name: "publish:package",
        stage: "publish",
        status: "manual",
        duration: null,
      },
      {
        id: 7012,
        name: "e2e",
        stage: "test",
        status: "running",
        duration: null,
      },
    );
  });

  it("требует подтверждения для deploy-стадии и называет окружение и ветку", async () => {
    const { call, harness } = await setupWithSource();
    const key = KEY_482();
    await expect(
      call("playJob", { key, jobId: 7010, variables: [], confirm: false }),
    ).rejects.toThrow(
      "deploy:review runs in the deploy stage: it deploys feat/payment-retry to review. Confirm the run to start it.",
    );
    const cli = await harness.behavior.runCli([
      "run",
      "shop/storefront!482",
      "deploy:review",
      "--json",
    ]);
    expect(JSON.parse(cli.stdout)).toMatchObject({
      ok: false,
      error: {
        code: "mr_confirmation_required",
        message:
          "deploy:review deploys feat/payment-retry to review. Run again with --yes to start it.",
      },
    });
    const started = await harness.behavior.runCli([
      "run",
      "shop/storefront!482",
      "deploy:review",
      "--var",
      "REVIEW_APP=payment",
      "--yes",
    ]);
    expect(started.stdout).toBe("Started deploy:review: job 7010 is pending.");
    const job = gitlab.state.jobs[900]!.find((entry) => entry.id === 7010)!;
    expect(job.variables).toEqual([{ key: "REVIEW_APP", value: "payment" }]);
  });

  it("запускает ручную джобу вне deploy-стадий без подтверждения и отвергает плохие переменные", async () => {
    const { call, harness } = await setupWithSource();
    const played = await call<{ job: { status: string } }>("playJob", {
      key: KEY_482(),
      jobId: 7011,
      variables: [],
      confirm: false,
    });
    expect(played.job.status).toBe("pending");
    const bad = await harness.behavior.runCli([
      "run",
      "shop/storefront!482",
      "deploy:review",
      "--var",
      "1BAD",
    ]);
    expect(bad.stderr).toContain('"1BAD" is not KEY=value');
  });

  it("берёт окружение из GitLab и стадии из настройки", async () => {
    gitlab.state.jobs[900]!.find((job) => job.id === 7011)!.environment =
      "registry";
    const { call } = await setupWithSource();
    const view = await call<SettingsView>("settings", null);
    await call("setDisplay", { ...view.display, confirmStages: ["publish"] });
    await expect(
      call("playJob", {
        key: KEY_482(),
        jobId: 7011,
        variables: [],
        confirm: false,
      }),
    ).rejects.toThrow("deploys feat/payment-retry to registry");
    const deploy = await call<{ job: { status: string } }>("playJob", {
      key: KEY_482(),
      jobId: 7010,
      variables: [],
      confirm: false,
    });
    expect(deploy.job.status).toBe("pending");
  });

  it("отменяет джобу и действует над пайплайном", async () => {
    const { harness, call } = await setupWithSource();
    const canceled = await harness.behavior.runCli([
      "cancel",
      "shop/storefront!482",
      "e2e",
    ]);
    expect(canceled.stdout).toBe("Canceled e2e: job 7012 is canceled.");
    const notRunning = await harness.behavior.runCli([
      "cancel",
      "shop/storefront!482",
      "build",
    ]);
    expect(notRunning.stderr).toContain("build is success");
    const retried = await harness.behavior.runCli([
      "pipeline",
      "retry",
      "shop/storefront!482",
    ]);
    expect(retried.stdout).toBe("Retrying pipeline #900: running.");
    expect(gitlab.state.jobs[900]!.find((job) => job.id === 7002)!.status).toBe(
      "pending",
    );
    const run = await call<{ pipeline: { id: number; status: string } }>(
      "pipelineAction",
      { key: KEY_482(), action: "run" },
    );
    expect(run.pipeline).toMatchObject({ id: 5000, status: "pending" });
    expect(
      gitlab.state.calls.some(
        (entry) =>
          entry.method === "POST" &&
          entry.path.endsWith("/merge_requests/482/pipelines"),
      ),
    ).toBe(true);
  });

  it("показывает ошибку прав GitLab как есть", async () => {
    gitlab.state.forbidden = ["/jobs/7011/play"];
    const { call } = await setupWithSource();
    await expect(
      call("playJob", {
        key: KEY_482(),
        jobId: 7011,
        variables: [],
        confirm: false,
      }),
    ).rejects.toThrow("403 Forbidden - Protected environment");
  });
});

describe("путеводитель по MR", () => {
  const answer = [
    "Here is the guide:",
    JSON.stringify({
      steps: [
        {
          title: "Start with the backoff helper",
          why: "The retry uses it.",
          hunks: ["h3"],
        },
        {
          title: "Then the retry",
          why: "It calls the helper.",
          hunks: ["h1", "h99", "h3"],
        },
      ],
    }),
  ].join("\n");

  it("генерирует шаги в скрытом треде, кэширует по коммиту и помечает устаревшим", async () => {
    const { call, harness } = await setupWithSource();
    const helper = helperThreads(harness);
    const key = KEY_482();
    expect(await call<GuideState>("guide", { key })).toEqual({
      state: "none",
      headSha: "aaa111",
    });
    const started = await call<GuideState>("generateGuide", {
      key,
      regenerate: false,
    });
    expect(started.state).toBe("generating");
    await settle();
    expect(helper.spawned).toHaveLength(1);
    expect(helper.spawned[0]).toMatchObject({
      visibility: "hidden",
      title: "Review guide · shop/storefront!482",
      projectId: "proj_personal",
      environment: { type: "host", workspace: { type: "personal" } },
    });
    expect(helper.spawned[0]!.prompt).toContain("[h3]");
    expect(helper.spawned[0]!.prompt).toContain(
      "### src/payment/backoff.ts (new file)",
    );
    await helper.answer(answer);
    await settle();
    const ready = await call<GuideState>("guide", { key });
    expect(ready.state).toBe("ready");
    if (ready.state !== "ready") return;
    expect(ready.stale).toBe(false);
    expect(ready.guide).toMatchObject({
      headSha: "aaa111",
      generatedBy: "Claude Code",
    });
    expect(
      ready.guide.steps.map((step) => [
        step.title,
        step.files.map((file) => [file.path, file.hunks.length]),
      ]),
    ).toEqual([
      ["Start with the backoff helper", [["src/payment/backoff.ts", 1]]],
      ["Then the retry", [["src/payment/retry.ts", 1]]],
      [
        "Remaining changes",
        [
          ["src/payment/retry.ts", 1],
          ["src/payment/retry.test.ts", 1],
        ],
      ],
    ]);
    expect(ready.guide.steps[1]!.files[0]!.hunks[0]!.patch).toContain(
      "+  const delay = backoff(limit);",
    );
    expect(helper.archived).toEqual(["thr_helper1"]);

    const cached = await call<GuideState>("generateGuide", {
      key,
      regenerate: false,
    });
    expect(cached.state).toBe("ready");
    expect(helper.spawned).toHaveLength(1);

    gitlab.state.mergeRequests[0]!.headSha = "ccc333";
    const stale = await call<GuideState>("guide", { key });
    expect(stale).toMatchObject({
      state: "ready",
      stale: true,
      headSha: "ccc333",
    });
  });

  it("сообщает об ошибке, если ответ агента не разобрать, и оставляет прежний путеводитель", async () => {
    const { call, harness } = await setupWithSource();
    const helper = helperThreads(harness);
    const key = KEY_482();
    await call("generateGuide", { key, regenerate: false });
    await settle();
    await helper.answer(answer);
    await settle();
    await call("generateGuide", { key, regenerate: true });
    await settle();
    await helper.answer("I could not do it.");
    await settle();
    const failed = await call<GuideState>("guide", { key });
    expect(failed).toMatchObject({
      state: "failed",
      message: "The agent's answer had no JSON guide.",
    });
    if (failed.state === "failed")
      expect(failed.previous?.steps[0]?.title).toBe(
        "Start with the backoff helper",
      );
  });

  it("не генерирует путеводитель для слишком большого диффа", async () => {
    gitlab.state.mergeRequests[0]!.diffs.push({
      oldPath: "src/generated.ts",
      newPath: "src/generated.ts",
      newFile: true,
      diff: `@@ -0,0 +1,1 @@\n+${"x".repeat(160_000)}\n`,
    });
    const { call, harness } = await setupWithSource();
    const helper = helperThreads(harness);
    const state = await call<GuideState>("generateGuide", {
      key: KEY_482(),
      regenerate: false,
    });
    expect(state).toMatchObject({ state: "too_large", limit: 150_000 });
    expect(helper.spawned).toHaveLength(0);
    const cli = await harness.behavior.runCli(["guide", "shop/storefront!482"]);
    expect(cli.stderr).toContain("The diff is too large for a guide");
  });

  it("pult mr guide без --generate не запускает генерацию", async () => {
    const { harness } = await setupWithSource();
    const helper = helperThreads(harness);
    const result = await harness.behavior.runCli([
      "guide",
      "shop/storefront!482",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(
      "No guide yet. Run with --generate to make one.",
    );
    expect(helper.spawned).toHaveLength(0);
  });

  it("pult mr guide --generate ждёт генерацию и печатает шаги", async () => {
    const { harness } = await setupWithSource();
    const helper = helperThreads(harness);
    const pending = harness.behavior.runCli([
      "guide",
      "shop/storefront!482",
      "--generate",
    ]);
    for (
      let attempt = 0;
      attempt < 50 && helper.spawned.length === 0;
      attempt++
    )
      await settle();
    await helper.answer(answer);
    const result = await pending;
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(
      "Review guide · commit aaa111 · by Claude Code",
    );
    expect(result.stdout).toContain("1. Start with the backoff helper");
    expect(result.stdout).toContain(
      "   src/payment/backoff.ts: @@ -0,0 +1,3 @@",
    );
  });

  it("при новом коммите не отправляет комментарий на сместившуюся строку", async () => {
    const { call } = await setupWithSource();
    await expect(
      call("commentOnLine", {
        key: KEY_482(),
        path: "src/payment/retry.ts",
        oldPath: "src/payment/retry.ts",
        side: "old",
        line: 12,
        body: "Проверить",
        headSha: "old-sha",
      }),
    ).rejects.toThrow(/changed/);
    expect(gitlab.state.lineDiscussions).toHaveLength(0);
  });

  it("публикует комментарий к строке в GitLab с коммитами диффа", async () => {
    const { call } = await setupWithSource();
    const created = await call<{ discussionId: string; noteWebUrl: string }>(
      "commentOnLine",
      {
        key: KEY_482(),
        path: "src/payment/retry.ts",
        oldPath: "src/payment/retry.ts",
        side: "new",
        line: 12,
        body: "Why not a constant?",
      },
    );
    expect(created.noteWebUrl).toMatch(/merge_requests\/482#note_\d+$/);
    expect(gitlab.state.lineDiscussions[0]).toEqual({
      body: "Why not a constant?",
      position: {
        position_type: "text",
        base_sha: "base482",
        start_sha: "start482",
        head_sha: "aaa111",
        old_path: "src/payment/retry.ts",
        new_path: "src/payment/retry.ts",
        new_line: 12,
      },
    });
  });

  it("отправляет вопрос о строке агенту треда", async () => {
    const { call, harness } = await setupWithSource();
    const sent: { threadId: string; text: string }[] = [];
    harness.sdk.stub(
      "threads.send",
      async (input: { threadId: string; input: { text: string }[] }) => {
        sent.push({ threadId: input.threadId, text: input.input[0]!.text });
        return {};
      },
    );
    const result = await call<{ threadId: string; sent: boolean }>("askAgent", {
      key: KEY_482(),
      threadId: "thr_payment",
      request: {
        kind: "line",
        path: "src/payment/retry.ts",
        side: "new",
        line: 12,
        excerpt: "+  const delay = backoff(limit);",
        question: "Is the delay capped?",
      },
    });
    expect(result).toMatchObject({ threadId: "thr_payment", sent: true });
    expect(sent[0]!.text).toContain(
      "Question about `src/payment/retry.ts:12` in merge request shop/storefront!482",
    );
    expect(sent[0]!.text).toContain("> Is the delay capped?");
    expect(sent[0]!.text).toContain("+  const delay = backoff(limit);");
  });
});
