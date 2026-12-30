import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { experimental_PultHttpError } from "@pult/plugin-sdk";
import {
  createFakePluginHost,
  makeThreadResponse,
} from "@pult/plugin-sdk/testing";
import type { SettingsView, WatchState } from "../contract";
import { createMrDashboardPlugin } from "../server";
import {
  fakeMergeRequest,
  startFakeGitlab,
  type FakeGitlab,
  type FakeMergeRequest,
} from "../testing/fake-gitlab";

const NOW = new Date("2026-12-01T12:00:00.000Z");
const viewer = { id: 7, username: "dev-a", name: "Dev A" };

let gitlab: FakeGitlab;
let dataDir: string;

interface SentMessage {
  threadId: string;
  mode: string;
  text: string;
}

interface SpawnedThread {
  projectId: string;
  environment: unknown;
  title: string;
  prompt: string;
}

interface ThreadRow {
  id: string;
  projectId: string;
  environmentBranchName: string | null;
  parentThreadId: string | null;
  updatedAt: number;
}

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "mr-dashboard-watch-"));
  gitlab = await startFakeGitlab({
    tokens: { "token-api": { user: viewer, scope: "api" } },
    mergeRequests: [
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 482,
        title: "Payment: retry failed charges",
        author: "dev-a",
        sourceBranch: "feat/payment-retry",
        pipeline: { id: 900, status: "success" },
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
        sourceBranch: "feat/search-highlight",
      }),
      fakeMergeRequest({
        projectPath: "backend/api",
        iid: 479,
        title: "Catalog: cache category tree",
        author: "dev-a",
        sourceBranch: "perf/category-cache",
        pipeline: { id: 902, status: "success" },
      }),
    ],
    jobs: {
      905: [
        {
          id: 7101,
          name: "build",
          stage: "build",
          status: "success",
          duration: 60,
        },
        {
          id: 7102,
          name: "unit",
          stage: "test",
          status: "failed",
          duration: 200,
        },
        {
          id: 7103,
          name: "lint",
          stage: "test",
          status: "failed",
          duration: 10,
          allowFailure: true,
        },
        {
          id: 7104,
          name: "deploy:review",
          stage: "Deploy",
          status: "failed",
          duration: 5,
        },
      ],
      907: [
        {
          id: 7201,
          name: "unit",
          stage: "test",
          status: "success",
          duration: 30,
        },
        {
          id: 7202,
          name: "verify:smoke",
          stage: "verify",
          status: "failed",
          duration: 8,
        },
      ],
    },
    traces: {
      7102: `${Array.from({ length: 80 }, (_, index) => `line ${index}`).join("\n")}\n\u001b[31m ✕ times out after 3 attempts\u001b[0m\nERROR: Job failed: exit code 1\n`,
    },
  });
});

afterEach(async () => {
  await gitlab.close();
  rmSync(dataDir, { recursive: true, force: true });
});

function mr(iid: number): FakeMergeRequest {
  const found = gitlab.state.mergeRequests.find((entry) => entry.iid === iid);
  if (found === undefined) throw new Error(`no fake merge request ${iid}`);
  return found;
}

let clock = 0;
function touch(iid: number): void {
  clock += 1;
  mr(iid).updatedAt = new Date(
    Date.parse("2026-12-01T10:00:00.000Z") + clock * 60_000,
  ).toISOString();
}

async function setup(
  options: {
    threads?: ThreadRow[];
    send?: (message: SentMessage) => void;
    spawn?: (thread: SpawnedThread) => void;
  } = {},
) {
  clock = 0;
  const sent: SentMessage[] = [];
  const spawned: SpawnedThread[] = [];
  const archived: string[] = [];
  const busyThreads = new Set<string>();
  const archivedThreads = new Set<string>();
  const deletedThreads = new Set<string>();
  const threads: ThreadRow[] = options.threads ?? [];
  const plugin = createMrDashboardPlugin({
    fetch: (input, init) => fetch(input, init),
    runCommand: async () => ({ stdout: "" }),
    platform: "darwin",
    now: () => NOW,
    requestTimeoutMs: 2_000,
  });
  const { pult, harness } = createFakePluginHost({
    pluginId: "pult--mr-dashboard",
    dataDir,
    sdk: { subscribe: () => () => undefined },
  });
  function stubSdk(target: typeof harness) {
    target.sdk.stub("projects.list", async () => [
      {
        id: "proj_store",
        name: "storefront",
        gitRemoteUrl: `${gitlab.url}/shop/storefront.git`,
      },
      {
        id: "proj_api",
        name: "api",
        gitRemoteUrl: `${gitlab.url}/backend/api.git`,
      },
    ]);
    target.sdk.stub(
      "threads.list",
      async ({ projectId, offset }: { projectId: string; offset?: number }) =>
        (offset ?? 0) > 0
          ? []
          : threads.filter((thread) => thread.projectId === projectId),
    );
    target.sdk.stub(
      "threads.send",
      async (args: {
        threadId: string;
        mode: string;
        input: { type: string; text: string }[];
      }) => {
        const message = {
          threadId: args.threadId,
          mode: args.mode,
          text: args.input.map((part) => part.text).join("\n"),
        };
        options.send?.(message);
        sent.push(message);
        return { ok: true, delivery: "sent", messageSequence: 1 };
      },
    );
    target.sdk.stub("threads.spawn", async (thread: SpawnedThread) => {
      options.spawn?.(thread);
      spawned.push(thread);
      return { id: `thr_started_${spawned.length}` };
    });
    target.sdk.stub(
      "threads.get",
      async ({ threadId }: { threadId: string }) => {
        if (deletedThreads.has(threadId))
          throw new experimental_PultHttpError({
            status: 404,
            code: "thread_not_found",
            message: "Thread not found",
            body: null,
          });
        return makeThreadResponse({
          id: threadId,
          status: busyThreads.has(threadId) ? "active" : "idle",
          archivedAt: archivedThreads.has(threadId) ? NOW.getTime() : null,
        });
      },
    );
    target.sdk.stub(
      "threads.archive",
      async ({ threadId }: { threadId: string }) => {
        archived.push(threadId);
        return {};
      },
    );
  }
  stubSdk(harness);
  plugin(pult);
  const call = <T>(method: string, input: unknown) =>
    harness.behavior.callRpc(method, input) as Promise<T>;
  const { source } = await call<{ source: SettingsView["sources"][number] }>(
    "saveSource",
    {
      sourceId: null,
      kind: "gitlab",
      host: gitlab.url,
      auth: { mode: "token" },
      token: "token-api",
    },
  );
  await call("sync", null);
  const key = (projectPath: string, iid: number) =>
    `${source.id}:${projectPath}!${iid}`;
  return {
    harness,
    call,
    sent,
    spawned,
    archived,
    busyThreads,
    archivedThreads,
    deletedThreads,
    threads,
    source,
    key,
    plugin,
    stubSdk,
    sync: () => call("sync", null),
    watch: (mrKey: string, threadId: string | null) =>
      call<WatchState>("setWatch", { key: mrKey, watching: true, threadId }),
    startThreads: (projectPath: string) =>
      call("setApplication", {
        applicationId: `${source.id}:${projectPath}`,
        showInDashboard: true,
        watchByDefault: true,
        startThreadOnWatch: true,
      }),
  };
}

async function settle(): Promise<void> {
  for (let index = 0; index < 5; index += 1)
    await new Promise((resolve) => setTimeout(resolve, 0));
}

function failPipeline(iid: number, id = 905): void {
  mr(iid).pipeline = { id, status: "failed" };
  touch(iid);
}

describe("наблюдение за merge request", () => {
  it("при новом упавшем пайплайне пишет одно сообщение с фрагментом лога и ссылками", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    failPipeline(482);
    await env.sync();

    expect(env.sent).toHaveLength(1);
    const [message] = env.sent;
    expect(message!.threadId).toBe("thr_payment");
    expect(message!.mode).toBe("queue-if-active");
    expect(message!.text).toContain(
      "MR dashboard: shop/storefront!482 · pipeline failed",
    );
    expect(message!.text).toContain(
      `${gitlab.url}/shop/storefront/-/merge_requests/482`,
    );
    expect(message!.text).toContain("### Pipeline #905 failed");
    expect(message!.text).toContain(
      `- unit (test): ${gitlab.url}/shop/storefront/-/jobs/7102`,
    );
    expect(message!.text).not.toContain("- lint");
    expect(message!.text).not.toContain("deploy:review");
    expect(message!.text).toContain("ERROR: Job failed: exit code 1");
    expect(message!.text).not.toContain("\u001b[");
    expect(message!.text).not.toContain("line 10\n");
    expect(message!.text).toContain("pult mr show shop/storefront!482");

    await env.sync();
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(1);
  });

  it("новый упавший пайплайн после повторного запуска снова будит агента", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    failPipeline(482, 905);
    await env.sync();
    mr(482).pipeline = { id: 906, status: "running" };
    touch(482);
    await env.sync();
    failPipeline(482, 906);
    await env.sync();
    expect(env.sent.map((message) => message.text.split("\n")[0])).toEqual([
      "MR dashboard: shop/storefront!482 · pipeline failed",
      "MR dashboard: shop/storefront!482 · pipeline failed",
    ]);
    expect(env.sent[1]!.text).toContain("### Pipeline #906 failed");
  });

  it("называет упавшие задачи скрытых стадий, когда пайплайн упал только из-за них", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    failPipeline(482, 907);
    await env.sync();
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]!.text).toContain(
      "Only jobs in stages hidden from the dashboard failed",
    );
    expect(env.sent[0]!.text).toContain(
      `- verify:smoke (verify): ${gitlab.url}/shop/storefront/-/jobs/7202`,
    );
  });

  it("сообщает о новом комментарии другого человека, но не о своём", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    mr(482).discussions[0]!.notes.push({
      id: 40,
      author: "dev-a",
      body: "Because the provider asks for it.",
      createdAt: "2026-12-01T10:30:00.000Z",
      resolvable: true,
    });
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);

    mr(482).discussions.push({
      id: "disc-2",
      notes: [
        {
          id: 41,
          author: "dev-b",
          body: "Please cover the timeout path with a test.",
          createdAt: "2026-12-01T10:40:00.000Z",
          resolvable: true,
          position: { path: "src/payment/retry.ts", line: 30 },
        },
      ],
    });
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(1);
    const text = env.sent[0]!.text;
    expect(text).toContain("shop/storefront!482 · new comment");
    expect(text).toContain(
      `- @dev-b started an unresolved thread on src/payment/retry.ts:30: ${gitlab.url}/shop/storefront/-/merge_requests/482#note_41`,
    );
    expect(text).toContain("  > Please cover the timeout path with a test.");
    expect(text).not.toContain("Because the provider");
    expect(text).not.toContain("Why 3 retries?");

    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(1);
  });

  it("сообщает о появлении конфликтов один раз и снова после их повторного появления", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]!.text).toContain("shop/storefront!482 · conflicts");
    expect(env.sent[0]!.text).toContain("The branch now conflicts with main.");

    mr(482).hasConflicts = false;
    touch(482);
    await env.sync();
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(2);
  });

  it("сообщает о готовности к мержу один раз и снова после её потери", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    mr(482).discussions[0]!.notes[0]!.resolved = true;
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);

    mr(482).approvedBy.push("dev-b");
    await env.sync();
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]!.threadId).toBe("thr_payment");
    expect(env.sent[0]!.text).toContain("shop/storefront!482 · ready to merge");
    expect(env.sent[0]!.text).toContain(
      "Current state: the pipeline succeeded, 1 approval, no conflicts, no unresolved threads.",
    );
    expect(env.sent[0]!.text).toContain("Do not merge it yourself.");
    expect(env.sent[0]!.text).not.toContain("address them on this branch");

    mr(482).pipeline = { id: 906, status: "running" };
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(1);
    mr(482).pipeline = { id: 906, status: "success" };
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(2);
    expect(env.sent[1]!.text).toContain("ready to merge");
  });

  it.each<[string, (target: FakeMergeRequest) => void]>([
    ["draft", (target) => (target.draft = true)],
    ["с конфликтами", (target) => (target.hasConflicts = true)],
    [
      "без всех обязательных апрувов",
      (target) => (target.approvalsRequired = 2),
    ],
    ["без апрувов", (target) => (target.approvedBy = [])],
    [
      "с незавершённым пайплайном",
      (target) => (target.pipeline = { id: 906, status: "running" }),
    ],
    [
      "с отменённым пайплайном",
      (target) => (target.pipeline = { id: 906, status: "canceled" }),
    ],
    [
      "с открытым обсуждением",
      (target) => (target.discussions[0]!.notes[0]!.resolved = false),
    ],
  ])("не считает готовым MR %s", async (_name, block) => {
    const target = mr(482);
    target.discussions[0]!.notes[0]!.resolved = true;
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    target.approvedBy.push("dev-b");
    block(target);
    touch(482);
    await env.sync();
    expect(
      env.sent.filter((message) => message.text.includes("ready to merge")),
    ).toEqual([]);
  });

  it("не будит агента, если MR был готов до начала наблюдения", async () => {
    mr(479).approvedBy.push("dev-b");
    const env = await setup();
    await env.watch(env.key("backend/api", 479), "thr_api");
    touch(479);
    await env.sync();
    expect(env.sent).toHaveLength(0);
  });

  it("не сообщает о готовности чужого MR на ревью и не запускает ради неё тред", async () => {
    const env = await setup();
    await env.startThreads("backend/api");
    await env.watch(env.key("shop/storefront", 490), "thr_review");
    mr(490).approvedBy.push("dev-b");
    mr(479).approvedBy.push("dev-b");
    touch(490);
    touch(479);
    await env.sync();
    expect(env.sent).toHaveLength(0);
    expect(env.spawned).toHaveLength(0);
  });

  it("сообщает о слиянии один раз", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    mr(482).state = "merged";
    touch(482);
    await env.sync();
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]!.text).toContain("shop/storefront!482 · merged");
    expect(env.sent[0]!.text).toContain(
      "The merge request was merged into main.",
    );
    expect(env.sent[0]!.text).toContain("Wrap up the work on this branch");
  });

  it("узнаёт о слиянии MR на ревью, который пропал из списков", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 490), "thr_review");
    mr(490).state = "merged";
    touch(490);
    await env.sync();
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]!.threadId).toBe("thr_review");
    expect(env.sent[0]!.text).toContain("shop/storefront!490 · merged");
  });

  it("собирает одновременные события в одно сообщение", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    mr(482).pipeline = { id: 905, status: "failed" };
    mr(482).hasConflicts = true;
    mr(482).discussions.push({
      id: "disc-3",
      notes: [
        {
          id: 50,
          author: "dev-c",
          body: "Rename this flag.",
          createdAt: "2026-12-01T10:40:00.000Z",
        },
      ],
    });
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]!.text.split("\n")[0]).toBe(
      "MR dashboard: shop/storefront!482 · pipeline failed, new comment, conflicts",
    );
    expect(env.sent[0]!.text).toContain("- @dev-c commented: ");
  });

  it("не повторяет сообщение после перезапуска плагина", async () => {
    const env = await setup();
    const key = env.key("shop/storefront", 482);
    await env.watch(key, "thr_payment");
    failPipeline(482);
    mr(482).discussions[0]!.notes.push({
      id: 60,
      author: "dev-b",
      body: "Still flaky.",
      createdAt: "2026-12-01T10:50:00.000Z",
      resolvable: true,
    });
    await env.sync();
    expect(env.sent).toHaveLength(1);

    const reloaded = await env.harness.lifecycle.reload(env.plugin);
    env.stubSdk(reloaded.harness);
    mr(482).title = "Payment: retry failed charges (v2)";
    touch(482);
    await reloaded.harness.behavior.callRpc("sync", null);
    expect(env.sent).toHaveLength(1);

    mr(482).discussions[0]!.notes.push({
      id: 61,
      author: "dev-b",
      body: "Fixed now?",
      createdAt: "2026-12-01T11:00:00.000Z",
      resolvable: true,
    });
    touch(482);
    await reloaded.harness.behavior.callRpc("sync", null);
    expect(env.sent).toHaveLength(2);
    expect(env.sent[1]!.text).toContain("Fixed now?");
    expect(env.sent[1]!.text).not.toContain("Still flaky.");
    expect(env.sent[1]!.text).not.toContain("Pipeline #905");
  });

  it("не будит агента событиями, которые были до начала наблюдения", async () => {
    mr(482).pipeline = { id: 904, status: "failed" };
    mr(482).hasConflicts = true;
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
  });

  it("после снятия наблюдения ничего не пишет", async () => {
    const env = await setup();
    const key = env.key("shop/storefront", 482);
    await env.watch(key, "thr_payment");
    await env.call("setWatch", { key, watching: false, threadId: null });
    failPipeline(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
  });

  it("при повторном включении наблюдения не догоняет пропущенные события", async () => {
    const env = await setup();
    const key = env.key("shop/storefront", 482);
    await env.watch(key, "thr_payment");
    await env.call("setWatch", { key, watching: false, threadId: null });
    failPipeline(482);
    await env.sync();
    await env.watch(key, "thr_payment");
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
  });

  it("по умолчанию приложения наблюдает за MR, у которого есть тред на ветке", async () => {
    const env = await setup({
      threads: [
        {
          id: "thr_old",
          projectId: "proj_store",
          environmentBranchName: "feat/payment-retry",
          parentThreadId: null,
          updatedAt: 100,
        },
        {
          id: "thr_child",
          projectId: "proj_store",
          environmentBranchName: "feat/payment-retry",
          parentThreadId: "thr_old",
          updatedAt: 300,
        },
        {
          id: "thr_new",
          projectId: "proj_store",
          environmentBranchName: "feat/payment-retry",
          parentThreadId: null,
          updatedAt: 200,
        },
      ],
    });
    const payment = env.key("shop/storefront", 482);
    const catalog = env.key("backend/api", 479);
    const before = await env.call<Record<string, WatchState>>("watchStates", {
      keys: [payment],
    });
    expect(before[payment]).toEqual({
      watching: false,
      threadId: null,
      updatedAt: null,
    });

    await env.call("setApplication", {
      applicationId: `${env.source.id}:shop/storefront`,
      showInDashboard: true,
      watchByDefault: true,
      startThreadOnWatch: false,
    });
    await env.call("setApplication", {
      applicationId: `${env.source.id}:backend/api`,
      showInDashboard: true,
      watchByDefault: true,
      startThreadOnWatch: false,
    });
    const states = await env.call<Record<string, WatchState>>("watchStates", {
      keys: [payment, catalog],
    });
    expect(states[payment]).toEqual({
      watching: true,
      threadId: "thr_new",
      updatedAt: null,
    });
    expect(states[catalog]!.watching).toBe(false);

    failPipeline(482);
    mr(479).pipeline = { id: 905, status: "failed" };
    touch(479);
    await env.sync();
    expect(env.sent.map((message) => message.threadId)).toEqual(["thr_new"]);
  });

  it("явное снятие наблюдения сильнее значения по умолчанию", async () => {
    const env = await setup({
      threads: [
        {
          id: "thr_payment",
          projectId: "proj_store",
          environmentBranchName: "feat/payment-retry",
          parentThreadId: null,
          updatedAt: 1,
        },
      ],
    });
    const key = env.key("shop/storefront", 482);
    await env.call("setApplication", {
      applicationId: `${env.source.id}:shop/storefront`,
      showInDashboard: true,
      watchByDefault: true,
      startThreadOnWatch: false,
    });
    const off = await env.call<WatchState>("setWatch", {
      key,
      watching: false,
      threadId: null,
    });
    expect(off.watching).toBe(false);
    failPipeline(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
  });

  it("без указанного треда отправляет в тред на ветке MR", async () => {
    const env = await setup({
      threads: [
        {
          id: "thr_branch",
          projectId: "proj_store",
          environmentBranchName: "feat/payment-retry",
          parentThreadId: null,
          updatedAt: 1,
        },
      ],
    });
    const state = await env.watch(env.key("shop/storefront", 482), null);
    expect(state.threadId).toBe("thr_branch");
    failPipeline(482);
    await env.sync();
    expect(env.sent.map((message) => message.threadId)).toEqual(["thr_branch"]);
  });

  it("CLI включает наблюдение и показывает, куда уходят обновления", async () => {
    const env = await setup({
      threads: [
        {
          id: "thr_branch",
          projectId: "proj_store",
          environmentBranchName: "feat/payment-retry",
          parentThreadId: null,
          updatedAt: 1,
        },
      ],
    });
    const before = await env.harness.behavior.runCli([
      "show",
      "shop/storefront!482",
    ]);
    expect(before.stdout).toContain("Watch: off");
    const watched = await env.harness.behavior.runCli([
      "watch",
      "shop/storefront!482",
    ]);
    expect(watched.exitCode).toBe(0);
    expect(watched.stdout).toContain(
      `Watching ${env.key("shop/storefront", 482)}. Updates go to thread thr_branch.`,
    );
    const after = await env.harness.behavior.runCli([
      "show",
      "shop/storefront!482",
    ]);
    expect(after.stdout).toContain(
      "Watch: on, updates go to thread thr_branch",
    );
    failPipeline(482);
    await env.harness.behavior.runCli(["sync"]);
    expect(env.sent.map((message) => message.threadId)).toEqual(["thr_branch"]);
    await env.harness.behavior.runCli(["unwatch", "shop/storefront!482"]);
    failPipeline(482, 907);
    await env.harness.behavior.runCli(["sync"]);
    expect(env.sent).toHaveLength(1);
  });

  it("без треда запоминает события, но ничего не отправляет", async () => {
    const env = await setup();
    const key = env.key("shop/storefront", 482);
    const state = await env.watch(key, null);
    expect(state).toMatchObject({ watching: true, threadId: null });
    failPipeline(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
    env.threads.push({
      id: "thr_late",
      projectId: "proj_store",
      environmentBranchName: "feat/payment-retry",
      parentThreadId: null,
      updatedAt: 1,
    });
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
  });

  it("удалённый тред не ломает синхронизацию и не получает повторов", async () => {
    let attempts = 0;
    const env = await setup({
      send() {
        attempts += 1;
        throw new experimental_PultHttpError({
          status: 404,
          message: "Thread not found",
          body: null,
          code: null,
        });
      },
    });
    await env.watch(env.key("shop/storefront", 482), "thr_gone");
    failPipeline(482);
    await env.sync();
    touch(482);
    await env.sync();
    expect(attempts).toBe(1);
  });

  it("повторяет отправку после временной ошибки", async () => {
    let fail = true;
    const env = await setup({
      send() {
        if (fail) throw new Error("server is busy");
      },
    });
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    failPipeline(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
    fail = false;
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(1);
    expect(env.sent[0]!.text).toContain("Pipeline #905 failed");
  });

  it("запускает тред в новом worktree, когда у своего MR без треда упал пайплайн, и шлёт туда следующие обновления", async () => {
    const env = await setup();
    const key = env.key("shop/storefront", 482);
    await env.startThreads("shop/storefront");
    const before = await env.call<Record<string, WatchState>>("watchStates", {
      keys: [key],
    });
    expect(before[key]).toEqual({
      watching: true,
      threadId: null,
      updatedAt: null,
    });

    failPipeline(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
    expect(env.spawned).toHaveLength(1);
    const [thread] = env.spawned;
    expect(thread).toMatchObject({
      projectId: "proj_store",
      environment: {
        type: "provider",
        environmentProviderId: "git-worktree",
        inputs: { branch: { kind: "named", name: "feat/payment-retry" } },
      },
      title: "Fix pipeline · !482 Payment: retry failed charges",
    });
    expect(thread!.prompt).toContain(
      "MR dashboard: shop/storefront!482 · pipeline failed",
    );
    expect(thread!.prompt).toContain("### Pipeline #905 failed");
    expect(thread!.prompt).toContain("origin/feat/payment-retry");
    expect(thread!.prompt).toContain("git push origin HEAD:feat/payment-retry");

    const after = await env.call<Record<string, WatchState>>("watchStates", {
      keys: [key],
    });
    expect(after[key]).toEqual({
      watching: true,
      threadId: "thr_started_1",
      updatedAt: NOW.toISOString(),
    });

    mr(482).pipeline = { id: 906, status: "running" };
    touch(482);
    await env.sync();
    failPipeline(482, 906);
    await env.sync();
    expect(env.spawned).toHaveLength(1);
    expect(env.sent.map((message) => message.threadId)).toEqual([
      "thr_started_1",
    ]);
  });

  it("запускает тред, когда у своего MR без треда появились конфликты", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);
    expect(env.spawned[0]!.title).toBe(
      "Fix conflicts · !482 Payment: retry failed charges",
    );
    expect(env.spawned[0]!.prompt).toContain("shop/storefront!482 · conflicts");
  });

  it("архивирует запущенный тред после слияния MR и не будит агента", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    failPipeline(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);

    mr(482).state = "merged";
    touch(482);
    await env.sync();
    expect(env.archived).toEqual(["thr_started_1"]);
    expect(env.sent).toHaveLength(0);

    touch(482);
    await env.sync();
    expect(env.archived).toEqual(["thr_started_1"]);
  });

  it("архивирует запущенный тред, когда MR закрыт", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    failPipeline(482);
    await env.sync();

    mr(482).state = "closed";
    touch(482);
    await env.sync();
    expect(env.archived).toEqual(["thr_started_1"]);
  });

  it("ждёт конца хода агента и только потом архивирует тред влитого MR", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    failPipeline(482);
    await env.sync();

    env.busyThreads.add("thr_started_1");
    mr(482).state = "merged";
    touch(482);
    await env.sync();
    expect(env.archived).toEqual([]);
    expect(env.sent).toHaveLength(0);

    env.busyThreads.delete("thr_started_1");
    await env.harness.behavior.emitThreadEvent("thread.idle", {
      thread: makeThreadResponse({ id: "thr_other" }),
      lastAssistantText: null,
    });
    await settle();
    expect(env.archived).toEqual([]);
    await env.harness.behavior.emitThreadEvent("thread.idle", {
      thread: makeThreadResponse({ id: "thr_started_1" }),
      lastAssistantText: null,
    });
    await settle();
    expect(env.archived).toEqual(["thr_started_1"]);
  });

  it("запускает новый тред, когда прежний запущенный тред в архиве", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    failPipeline(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);

    env.archivedThreads.add("thr_started_1");
    mr(482).pipeline = { id: 906, status: "running" };
    touch(482);
    await env.sync();
    failPipeline(482, 906);
    await env.sync();
    expect(env.sent).toHaveLength(0);
    expect(env.spawned).toHaveLength(2);
    expect(env.spawned[1]!.prompt).toContain("### Pipeline #906 failed");
    const key = env.key("shop/storefront", 482);
    const states = await env.call<Record<string, WatchState>>("watchStates", {
      keys: [key],
    });
    expect(states[key]!.threadId).toBe("thr_started_2");
  });

  it("запускает новый тред, когда прежний запущенный тред удалён", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    failPipeline(482);
    await env.sync();

    env.deletedThreads.add("thr_started_1");
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
    expect(env.spawned).toHaveLength(2);
    expect(env.spawned[1]!.title).toBe(
      "Fix conflicts · !482 Payment: retry failed charges",
    );
  });

  it("запускает тред, когда тред, который выбрал пользователь, в архиве", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    env.archivedThreads.add("thr_payment");
    failPipeline(482);
    await env.sync();
    expect(env.sent).toHaveLength(0);
    expect(env.spawned).toHaveLength(1);
  });

  it("пишет в живой тред на ветке MR, когда прежний тред в архиве", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    failPipeline(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);

    env.archivedThreads.add("thr_started_1");
    env.threads.push({
      id: "thr_branch",
      projectId: "proj_store",
      environmentBranchName: "feat/payment-retry",
      parentThreadId: null,
      updatedAt: 1,
    });
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);
    expect(env.sent.map((message) => message.threadId)).toEqual(["thr_branch"]);
  });

  it("не трогает прежний тред в архиве, пока в приложении выключен запуск тредов", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    env.archivedThreads.add("thr_payment");
    failPipeline(482);
    await env.sync();
    expect(env.spawned).toHaveLength(0);
    expect(env.sent.map((message) => message.threadId)).toEqual([
      "thr_payment",
    ]);
  });

  it("просит агента решать самому, спрашивать только в трёх случаях и заархивировать тред после починки без вопросов", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    failPipeline(482);
    await env.sync();
    const prompt = env.spawned[0]!.prompt;
    expect(prompt).toContain("choose the fix that you recommend");
    expect(prompt).toContain(
      "If the review has no blockers and no critical findings, publish its result in the merge request without a question.",
    );
    expect(prompt).toContain(
      "Ask the user in this thread only in these cases:",
    );
    expect(prompt).toContain("The user archives a thread that had a question.");
    expect(prompt).toContain("pult thread archive --self");
  });

  it("с третьего треда подряд просит агента не менять ветку и ждать пользователя", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    for (const [index, pipelineId] of [905, 906, 907].entries()) {
      if (index > 0) env.archivedThreads.add(`thr_started_${index}`);
      failPipeline(482, pipelineId);
      await env.sync();
    }
    expect(env.spawned).toHaveLength(3);
    expect(env.spawned[1]!.prompt).toContain("pult thread archive --self");
    const third = env.spawned[2]!.prompt;
    expect(third).toContain(
      "Pult already started 2 threads for this merge request, and the problem came back.",
    );
    expect(third).toContain("Do not change the branch.");
    expect(third).not.toContain("pult thread archive --self");
    expect(third).not.toContain("git push");
  });

  it("считает попытки заново после успешного пайплайна", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    for (const [index, pipelineId] of [905, 906].entries()) {
      if (index > 0) env.archivedThreads.add(`thr_started_${index}`);
      failPipeline(482, pipelineId);
      await env.sync();
    }
    env.archivedThreads.add("thr_started_2");
    mr(482).pipeline = { id: 907, status: "success" };
    touch(482);
    await env.sync();
    failPipeline(482, 908);
    await env.sync();
    expect(env.spawned).toHaveLength(3);
    expect(env.spawned[2]!.prompt).toContain("pult thread archive --self");
  });

  it("не архивирует тред, который выбрал пользователь, после слияния MR", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    mr(482).state = "merged";
    touch(482);
    await env.sync();
    expect(env.archived).toEqual([]);
    expect(env.sent).toHaveLength(1);
  });

  it("не запускает тред для чужого MR на ревью и для нового комментария", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    const review = await env.call<Record<string, WatchState>>("watchStates", {
      keys: [env.key("shop/storefront", 490)],
    });
    expect(review[env.key("shop/storefront", 490)]!.watching).toBe(false);

    mr(490).pipeline = { id: 905, status: "failed" };
    touch(490);
    mr(482).discussions.push({
      id: "disc-2",
      notes: [
        {
          id: 41,
          author: "dev-b",
          body: "Please add a test.",
          createdAt: "2026-12-01T10:30:00.000Z",
          resolvable: true,
        },
      ],
    });
    touch(482);
    await env.sync();
    expect(env.spawned).toHaveLength(0);
    expect(env.sent).toHaveLength(0);
  });

  it("не запускает тред, пока в приложении включено только наблюдение", async () => {
    const env = await setup();
    await env.call("setApplication", {
      applicationId: `${env.source.id}:shop/storefront`,
      showInDashboard: true,
      watchByDefault: true,
      startThreadOnWatch: false,
    });
    failPipeline(482);
    await env.sync();
    expect(env.spawned).toHaveLength(0);
  });

  it("не запускает тред для MR, который ушёл в Older", async () => {
    const env = await setup();
    await env.startThreads("shop/storefront");
    mr(482).pipeline = { id: 905, status: "failed" };
    mr(482).updatedAt = "2026-10-01T10:00:00.000Z";
    await env.sync();
    expect(env.spawned).toHaveLength(0);
  });

  it("не запускает второй тред, когда на ветке MR уже есть тред", async () => {
    const env = await setup({
      threads: [
        {
          id: "thr_branch",
          projectId: "proj_store",
          environmentBranchName: "feat/payment-retry",
          parentThreadId: null,
          updatedAt: 1,
        },
      ],
    });
    await env.startThreads("shop/storefront");
    failPipeline(482);
    await env.sync();
    expect(env.spawned).toHaveLength(0);
    expect(env.sent.map((message) => message.threadId)).toEqual(["thr_branch"]);
  });

  it("повторяет запуск треда на следующей синхронизации после ошибки", async () => {
    let fail = true;
    const env = await setup({
      spawn() {
        if (fail) throw new Error("server is busy");
      },
    });
    await env.startThreads("shop/storefront");
    failPipeline(482);
    await env.sync();
    expect(env.spawned).toHaveLength(0);
    fail = false;
    touch(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);
    touch(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);
  });

  it("сразу запускает тред, когда Watch включили у MR с конфликтами и без треда", async () => {
    const env = await setup();
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    expect(env.spawned).toHaveLength(0);

    const state = await env.watch(env.key("shop/storefront", 482), null);
    expect(env.spawned).toHaveLength(1);
    expect(env.spawned[0]!.title).toBe(
      "Fix conflicts · !482 Payment: retry failed charges",
    );
    expect(state).toMatchObject({ watching: true, threadId: "thr_started_1" });

    touch(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);
    expect(env.sent).toHaveLength(0);
  });

  it("называет обе причины, когда Watch включили у MR с конфликтами и упавшим пайплайном", async () => {
    const env = await setup();
    mr(482).hasConflicts = true;
    failPipeline(482);
    await env.sync();
    await env.watch(env.key("shop/storefront", 482), null);
    expect(env.spawned).toHaveLength(1);
    expect(env.spawned[0]!.title).toBe(
      "Fix pipeline and conflicts · !482 Payment: retry failed charges",
    );
    expect(env.spawned[0]!.prompt).toContain("### Pipeline #905 failed");
  });

  it("запускает тред на новые конфликты после явного Watch, даже если в приложении запуск выключен", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), null);
    expect(env.spawned).toHaveLength(0);
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);

    env.archivedThreads.add("thr_started_1");
    failPipeline(482);
    await env.sync();
    expect(env.spawned).toHaveLength(2);
    expect(env.sent).toHaveLength(0);
  });

  it("запускает тред после явного Watch у MR из Older", async () => {
    const env = await setup();
    mr(482).hasConflicts = true;
    mr(482).updatedAt = "2026-10-01T10:00:00.000Z";
    await env.sync();
    await env.watch(env.key("shop/storefront", 482), null);
    expect(env.spawned).toHaveLength(1);
  });

  it("не запускает второй тред, когда Watch выключили и включили снова", async () => {
    const env = await setup();
    const key = env.key("shop/storefront", 482);
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    await env.watch(key, null);
    await env.call("setWatch", { key, watching: false, threadId: null });
    const state = await env.watch(key, null);
    expect(env.spawned).toHaveLength(1);
    expect(state.threadId).toBe("thr_started_1");
  });

  it("заменяет удалённый тред, который передал переключатель Watch", async () => {
    const env = await setup();
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    env.deletedThreads.add("thr_deleted");
    const state = await env.watch(
      env.key("shop/storefront", 482),
      "thr_deleted",
    );
    expect(env.spawned).toHaveLength(1);
    expect(state.threadId).toBe("thr_started_1");
  });

  it("не запускает тред при явном Watch, когда на ветке есть живой тред или MR чужой", async () => {
    const env = await setup({
      threads: [
        {
          id: "thr_branch",
          projectId: "proj_store",
          environmentBranchName: "feat/payment-retry",
          parentThreadId: null,
          updatedAt: 1,
        },
      ],
    });
    mr(482).hasConflicts = true;
    touch(482);
    mr(490).hasConflicts = true;
    touch(490);
    await env.sync();
    await env.watch(env.key("shop/storefront", 482), null);
    await env.watch(env.key("shop/storefront", 490), null);
    expect(env.spawned).toHaveLength(0);
  });

  it("повторяет запуск на следующей синхронизации, когда при включении Watch запуск не удался", async () => {
    let fail = true;
    const env = await setup({
      spawn() {
        if (fail) throw new Error("server is busy");
      },
    });
    mr(482).hasConflicts = true;
    touch(482);
    await env.sync();
    const state = await env.watch(env.key("shop/storefront", 482), null);
    expect(state).toMatchObject({ watching: true, threadId: null });
    expect(env.spawned).toHaveLength(0);
    fail = false;
    touch(482);
    await env.sync();
    expect(env.spawned).toHaveLength(1);
  });

  it("не даёт включить запуск тредов без наблюдения и без проекта Pult", async () => {
    const env = await setup();
    await expect(
      env.call("setApplication", {
        applicationId: `${env.source.id}:shop/storefront`,
        showInDashboard: true,
        watchByDefault: false,
        startThreadOnWatch: true,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    await env.call("addApplicationPath", {
      sourceId: env.source.id,
      projectPath: "shop/ui-kit",
    });
    await expect(
      env.call("setApplication", {
        applicationId: `${env.source.id}:shop/ui-kit`,
        showInDashboard: true,
        watchByDefault: true,
        startThreadOnWatch: true,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("CLI включает запуск тредов и выключает его вместе с наблюдением", async () => {
    const env = await setup();
    const refused = await env.harness.behavior.runCli([
      "app",
      "set",
      "shop/storefront",
      "--watch-start-thread",
      "on",
    ]);
    expect(refused.exitCode).not.toBe(0);

    const enabled = await env.harness.behavior.runCli([
      "app",
      "set",
      "shop/storefront",
      "--watch-default",
      "on",
      "--watch-start-thread",
      "on",
    ]);
    expect(enabled.exitCode).toBe(0);
    const listed = await env.harness.behavior.runCli(["apps"]);
    expect(listed.stdout).toMatch(
      /shop\/storefront.*watch-default=on\twatch-start-thread=on/,
    );

    const disabled = await env.harness.behavior.runCli([
      "app",
      "set",
      "shop/storefront",
      "--watch-default",
      "off",
    ]);
    expect(disabled.exitCode).toBe(0);
    const after = await env.harness.behavior.runCli(["apps"]);
    expect(after.stdout).toMatch(
      /shop\/storefront.*watch-default=off\twatch-start-thread=off/,
    );
  });

  it("недоступный источник не теряет событие", async () => {
    const env = await setup();
    await env.watch(env.key("shop/storefront", 482), "thr_payment");
    failPipeline(482);
    gitlab.state.tokens = {};
    await env.sync();
    expect(env.sent).toHaveLength(0);
    gitlab.state.tokens = { "token-api": { user: viewer, scope: "api" } };
    await env.sync();
    expect(env.sent).toHaveLength(1);
  });
});
