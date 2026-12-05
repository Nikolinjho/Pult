import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { experimental_PultHttpError } from "@pult/plugin-sdk";
import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import type {
  Dashboard,
  EnvironmentMergeRequest,
  SettingsView,
  SyncResult,
  ThreadMergeRequest,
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

async function setup(options: { keychainToken?: string | null } = {}) {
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
    async ({ environmentId }: { environmentId: string }) => ({
      id: environmentId,
      projectId: "proj_store",
      branchName:
        environmentId === "env_payment" ? "feat/payment-retry" : "main",
    }),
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
        environmentId:
          threadId === "thr_payment"
            ? "env_payment"
            : threadId === "thr_main"
              ? "env_main"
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
      { id: 7003, name: "e2e 1/2", stage: "test", status: "success", duration: 30 },
      { id: 7004, name: "e2e 2/2", stage: "test", status: "success", duration: 31 },
      { id: 7005, name: "deploy:review", stage: "deploy", status: "manual", duration: null },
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
      (
        await harness.behavior.runCli(["jobs", "shop/storefront!482", "--json"])
      ).stdout,
    ) as { stages: { name: string; hidden: boolean; groups: { name: string; jobs: unknown[] }[] }[] };
    expect(
      json.stages.map((stage) => [
        stage.name,
        stage.hidden,
        stage.groups.map((group) => [group.name, group.jobs.length]),
      ]),
    ).toEqual([
      ["build", false, [["build", 1]]],
      ["test", false, [["unit", 1], ["e2e", 2]]],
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
    const found = await call<ThreadMergeRequest>("mergeRequestForThread", {
      threadId: "thr_payment",
    });
    expect(found).toMatchObject({
      threadId: "thr_payment",
      environmentId: "env_payment",
      mergeRequest: { key },
      watch: { watching: true, threadId: "thr_payment" },
    });
  });

  it("не находит MR у треда без окружения и у удалённого треда", async () => {
    const { call } = await setup();
    await addTokenSource(call);
    await call("sync", null);
    for (const threadId of ["thr_bare", "thr_missing"])
      expect(
        await call<ThreadMergeRequest>("mergeRequestForThread", { threadId }),
      ).toEqual({
        threadId,
        environmentId: null,
        mergeRequest: null,
        watch: null,
      });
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
    expect(none.stdout).toContain("No merge request for the branch");
    const json = await harness.behavior.runCli([
      "thread",
      "thr_payment",
      "--json",
    ]);
    expect(JSON.parse(json.stdout)).toMatchObject({
      ok: true,
      environmentId: "env_payment",
      mergeRequest: { iid: 482 },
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
