import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import type {
  AgentResult,
  Dashboard,
  DiscussionDiff,
  MergeRequestThreadLink,
} from "../contract";
import { createMrDashboardPlugin } from "../server";
import {
  fakeMergeRequest,
  startFakeGitlab,
  type FakeGitlab,
} from "../testing/fake-gitlab";
import { failureExcerpt } from "./agent-prompts";
import { splitDiffByFile } from "./agent-links";
import { failedLineIndices } from "./job-log";

const NOW = new Date("2026-12-01T12:00:00.000Z");
const viewer = { id: 7, username: "dev-a", name: "Dev A" };

const RETRY_PATCH = [
  "diff --git a/src/payment/retry.ts b/src/payment/retry.ts",
  "index 1111111..2222222 100644",
  "--- a/src/payment/retry.ts",
  "+++ b/src/payment/retry.ts",
  "@@ -12,3 +12,4 @@ export async function retryPayment(charge) {",
  "   const attempts = 3",
  "+  const delay = 200",
  "   for (let i = 0; i < attempts; i++) {",
  "",
].join("\n");

const OTHER_PATCH = [
  "diff --git a/src/cart/total.ts b/src/cart/total.ts",
  "deleted file mode 100644",
  "--- a/src/cart/total.ts",
  "+++ /dev/null",
  "@@ -1 +0,0 @@",
  "-export const total = 0",
  "",
].join("\n");

let gitlab: FakeGitlab;
let dataDir: string;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "mr-dashboard-links-"));
  gitlab = await startFakeGitlab({
    tokens: { "token-api": { user: viewer, scope: "api" } },
    mergeRequests: [
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 482,
        title: "Payment: retry failed charges",
        description: "Retries a declined charge.",
        sourceBranch: "feat/payment-retry",
        pipeline: { id: 900, status: "failed" },
        discussions: [
          {
            id: "disc-1",
            notes: [
              {
                id: 31,
                author: "dev-b",
                body: "Why 3 retries? Make it configurable.",
                createdAt: "2026-11-30T09:00:00.000Z",
                resolvable: true,
                position: { path: "src/payment/retry.ts", line: 14 },
              },
            ],
          },
        ],
      }),
      fakeMergeRequest({
        projectPath: "shop/partner-dashboard",
        iid: 470,
        title: "Bump analytics SDK",
        author: "dev-d",
        assignees: ["dev-a"],
      }),
    ],
    jobs: {
      900: [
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
      7002: "$ npm test\n ok 1 charges once\n ok 2 refunds\n ✕ times out after 3 attempts\n   expected 2 calls\nERROR: Job failed: exit code 1\n",
    },
  });
});

afterEach(async () => {
  await gitlab.close();
  rmSync(dataDir, { recursive: true, force: true });
});

interface SetupOptions {
  environments?: {
    id: string;
    branchName: string | null;
    phase?: string;
  }[];
  threads?: {
    id: string;
    title: string | null;
    environmentId: string | null;
    parentThreadId?: string | null;
    updatedAt: number;
  }[];
  diff?: unknown;
}

async function setup(options: SetupOptions = {}) {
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
  });
  harness.sdk.stub("projects.list", async () => [
    {
      id: "proj_store",
      name: "storefront",
      gitRemoteUrl: "git@127.0.0.1:shop/storefront.git",
    },
  ]);
  harness.sdk.stub("environments.list", async () =>
    (options.environments ?? []).map((environment) => ({
      id: environment.id,
      branchName: environment.branchName,
      lifecycle: { phase: environment.phase ?? "active" },
    })),
  );
  harness.sdk.stub("threads.list", async () =>
    (options.threads ?? []).map((thread) => ({
      parentThreadId: null,
      ...thread,
      titleFallback: "Fallback title",
    })),
  );
  harness.sdk.stub("threads.send", async () => ({
    ok: true,
    delivery: "sent",
  }));
  harness.sdk.stub("threads.spawn", async () => ({ id: "thr_new" }));
  harness.sdk.stub("subscribe", () => () => {});
  harness.sdk.stub(
    "plugins.callRpc",
    async (args: { outputSchema: { parse: (value: unknown) => unknown } }) =>
      args.outputSchema.parse(
        options.diff ?? {
          outcome: "available",
          diff: { diff: RETRY_PATCH + OTHER_PATCH, truncated: false },
        },
      ),
  );
  plugin(pult);
  const call = <T>(method: string, input: unknown) =>
    harness.behavior.callRpc(method, input) as Promise<T>;
  const source = await call<{ source: { id: string } }>("saveSource", {
    sourceId: null,
    kind: "gitlab",
    host: gitlab.url,
    auth: { mode: "token" },
    token: "token-api",
  });
  await call("sync", null);
  const dashboard = await call<Dashboard>("dashboard", {
    relation: "all",
    applicationIds: null,
    sort: "updated",
  });
  const keyOf = (iid: number) =>
    dashboard.mergeRequests.find((mr) => mr.iid === iid)!.key;
  return { harness, call, sourceId: source.source.id, keyOf };
}

const onBranch = {
  environments: [
    { id: "env_payment", branchName: "feat/payment-retry" },
    { id: "env_main", branchName: "main" },
    { id: "env_gone", branchName: "feat/payment-retry", phase: "teardown" },
  ],
  threads: [
    {
      id: "thr_old",
      title: "Payment retry (old)",
      environmentId: "env_payment",
      updatedAt: 100,
    },
    {
      id: "thr_payment",
      title: "Payment retry",
      environmentId: "env_payment",
      updatedAt: 300,
    },
    {
      id: "thr_child",
      title: "Payment retry review",
      environmentId: "env_payment",
      parentThreadId: "thr_payment",
      updatedAt: 500,
    },
    {
      id: "thr_main",
      title: "Main work",
      environmentId: "env_main",
      updatedAt: 900,
    },
    {
      id: "thr_gone",
      title: "Torn down",
      environmentId: "env_gone",
      updatedAt: 1000,
    },
  ],
};

describe("связь merge request с тредами", () => {
  it("находит самый свежий корневой тред на исходной ветке в активном окружении", async () => {
    const { call, keyOf } = await setup(onBranch);
    const links = await call<Record<string, MergeRequestThreadLink>>(
      "mergeRequestThreads",
      { keys: [keyOf(482), keyOf(470), "src_x:none/none!1"] },
    );
    expect(links[keyOf(482)]).toEqual({
      projectId: "proj_store",
      thread: {
        threadId: "thr_payment",
        title: "Payment retry",
        environmentId: "env_payment",
      },
    });
    expect(links[keyOf(470)]).toEqual({ projectId: null, thread: null });
    expect(links["src_x:none/none!1"]).toEqual({
      projectId: null,
      thread: null,
    });
  });

  it("без окружения на ветке тред не находится, но проект известен", async () => {
    const { call, keyOf } = await setup({
      environments: [{ id: "env_main", branchName: "main" }],
      threads: onBranch.threads,
    });
    const links = await call<Record<string, MergeRequestThreadLink>>(
      "mergeRequestThreads",
      { keys: [keyOf(482)] },
    );
    expect(links[keyOf(482)]).toEqual({
      projectId: "proj_store",
      thread: null,
    });
  });
});

describe("askAgent", () => {
  it("отправляет комментарий с файлом и строкой в найденный тред", async () => {
    const { call, keyOf, harness } = await setup(onBranch);
    const result = await call<AgentResult>("askAgent", {
      key: keyOf(482),
      threadId: null,
      request: { kind: "discussion", discussionId: "disc-1" },
    });
    expect(result).toEqual({
      threadId: "thr_payment",
      started: false,
      sent: true,
    });
    const [args] = harness.sdk.callsTo("threads.send")[0] as [
      { threadId: string; input: { text: string }[]; mode: string },
    ];
    expect(args.threadId).toBe("thr_payment");
    expect(args.mode).toBe("queue-if-active");
    const text = args.input[0]!.text;
    expect(text).toContain("`src/payment/retry.ts:14`");
    expect(text).toContain("> Why 3 retries? Make it configurable.");
    expect(text).toContain("#note_31");
    expect(harness.sdk.callsTo("threads.spawn")).toHaveLength(0);
  });

  it("без треда запускает новый в проекте приложения с выдержкой из лога", async () => {
    const { call, keyOf, harness } = await setup({ environments: [] });
    const result = await call<AgentResult>("askAgent", {
      key: keyOf(482),
      threadId: null,
      request: { kind: "job", jobId: 7002 },
    });
    expect(result).toEqual({ threadId: "thr_new", started: true, sent: true });
    const [args] = harness.sdk.callsTo("threads.spawn")[0] as [
      { projectId: string; title: string; prompt: string },
    ];
    expect(args.projectId).toBe("proj_store");
    expect(args.title).toBe(
      "shop/storefront!482: Payment: retry failed charges",
    );
    expect(args.prompt).toContain("Job `unit` (stage test) failed");
    expect(args.prompt).toContain("✕ times out after 3 attempts");
    expect(args.prompt).toContain("git switch feat/payment-retry");
  });

  it("открывает отдельный тред по выбранным строкам, даже когда на ветке есть тред", async () => {
    const { call, keyOf, harness } = await setup(onBranch);
    const result = await call<AgentResult>("askAgent", {
      key: keyOf(482),
      threadId: null,
      request: {
        kind: "line",
        newThread: true,
        path: "before.ts",
        side: "old",
        startLine: 11,
        line: 12,
        excerpt: "-abc\\n-def",
        question: "Что поменялось?",
      },
    });
    expect(result).toEqual({ threadId: "thr_new", started: true, sent: true });
    expect(harness.sdk.callsTo("threads.send")).toHaveLength(0);
    expect(harness.sdk.callsTo("threads.spawn")[0]).toMatchObject([
      { prompt: expect.stringContaining("before.ts:11-12") },
    ]);
  });

  it("старт при существующем треде ничего не отправляет", async () => {
    const { call, keyOf, harness } = await setup(onBranch);
    const result = await call<AgentResult>("askAgent", {
      key: keyOf(482),
      threadId: null,
      request: { kind: "start" },
    });
    expect(result).toEqual({
      threadId: "thr_payment",
      started: false,
      sent: false,
    });
    expect(harness.sdk.callsTo("threads.send")).toHaveLength(0);
  });

  it("явный тред важнее найденного", async () => {
    const { call, keyOf, harness } = await setup(onBranch);
    await call<AgentResult>("askAgent", {
      key: keyOf(482),
      threadId: "thr_chosen",
      request: { kind: "job", jobId: 7002 },
    });
    const [args] = harness.sdk.callsTo("threads.send")[0] as [
      { threadId: string },
    ];
    expect(args.threadId).toBe("thr_chosen");
  });

  it("отказывает, когда у приложения нет проекта Pult", async () => {
    const { call, keyOf } = await setup();
    await expect(
      call("askAgent", {
        key: keyOf(470),
        threadId: null,
        request: { kind: "start" },
      }),
    ).rejects.toThrow(/not a Pult project/);
  });

  it("отказывает для неизвестного обсуждения", async () => {
    const { call, keyOf } = await setup(onBranch);
    await expect(
      call("askAgent", {
        key: keyOf(482),
        threadId: null,
        request: { kind: "discussion", discussionId: "disc-missing" },
      }),
    ).rejects.toThrow(/No unresolved discussion disc-missing/);
  });
});

describe("discussionDiff", () => {
  it("читает патч файла через плагин Git относительно целевой ветки", async () => {
    const { call, keyOf, harness } = await setup(onBranch);
    const diff = await call<DiscussionDiff>("discussionDiff", {
      key: keyOf(482),
      environmentId: "env_payment",
      path: "src/payment/retry.ts",
    });
    expect(diff).toEqual({
      outcome: "available",
      path: "src/payment/retry.ts",
      patch: RETRY_PATCH,
    });
    const [args] = harness.sdk.callsTo("plugins.callRpc")[0] as [
      { pluginId: string; method: string; input: unknown },
    ];
    expect(args).toMatchObject({
      pluginId: "pult--git",
      method: "diff",
      input: {
        environmentId: "env_payment",
        target: { type: "all", mergeBaseBranch: "main" },
      },
    });
  });

  it("сообщает, что файл в окружении не менялся", async () => {
    const { call, keyOf } = await setup(onBranch);
    const diff = await call<DiscussionDiff>("discussionDiff", {
      key: keyOf(482),
      environmentId: "env_payment",
      path: "src/payment/other.ts",
    });
    expect(diff).toEqual({ outcome: "not_changed" });
  });

  it("при обрезанном диффе не утверждает, что файл не менялся", async () => {
    const { call, keyOf } = await setup({
      ...onBranch,
      diff: {
        outcome: "available",
        diff: { diff: OTHER_PATCH, truncated: true },
      },
    });
    const diff = await call<DiscussionDiff>("discussionDiff", {
      key: keyOf(482),
      environmentId: "env_payment",
      path: "src/payment/retry.ts",
    });
    expect(diff.outcome).toBe("unavailable");
  });

  it("передаёт ошибку плагина Git", async () => {
    const { call, keyOf } = await setup({
      ...onBranch,
      diff: {
        outcome: "unavailable",
        failure: {
          code: "missing",
          workspacePath: "/w",
          message: "Machine is offline",
        },
      },
    });
    const diff = await call<DiscussionDiff>("discussionDiff", {
      key: keyOf(482),
      environmentId: "env_payment",
      path: "src/payment/retry.ts",
    });
    expect(diff).toEqual({
      outcome: "unavailable",
      message: "Machine is offline",
    });
  });
});

describe("CLI действий", () => {
  it("linked-thread и ask работают через ту же связь", async () => {
    const { harness } = await setup(onBranch);
    const thread = await harness.behavior.runCli([
      "linked-thread",
      "shop/storefront!482",
    ]);
    expect(thread.stdout).toContain("thr_payment\tPayment retry");
    const ask = await harness.behavior.runCli([
      "ask",
      "shop/storefront!482",
      "--job",
      "unit",
      "--json",
    ]);
    expect(JSON.parse(ask.stdout)).toMatchObject({
      ok: true,
      threadId: "thr_payment",
      sent: true,
    });
  });

  it("reply отказывает на пустой текст, а ask не принимает два вида сразу", async () => {
    const { harness } = await setup(onBranch);
    const reply = await harness.behavior.runCli([
      "reply",
      "shop/storefront!482",
      "disc-1",
      "--body",
      "  ",
    ]);
    expect(reply.exitCode).not.toBe(0);
    const ask = await harness.behavior.runCli([
      "ask",
      "shop/storefront!482",
      "--job",
      "unit",
      "--discussion",
      "disc-1",
    ]);
    expect(ask.exitCode).not.toBe(0);
  });

  it("resolve и approve вызывают GitLab", async () => {
    const { harness } = await setup(onBranch);
    const resolve = await harness.behavior.runCli([
      "resolve",
      "shop/storefront!482",
      "disc-1",
    ]);
    expect(resolve.stdout).toBe("Resolved discussion disc-1.");
    const retry = await harness.behavior.runCli([
      "retry",
      "shop/storefront!482",
      "unit",
      "--json",
    ]);
    expect(JSON.parse(retry.stdout)).toMatchObject({ ok: true });
  });
});

describe("разбор диффа и выдержки", () => {
  it("делит дифф по файлам, включая удалённые", () => {
    const files = splitDiffByFile(RETRY_PATCH + OTHER_PATCH);
    expect([...files.keys()]).toEqual([
      "src/payment/retry.ts",
      "src/cart/total.ts",
    ]);
    expect(files.get("src/cart/total.ts")).toBe(OTHER_PATCH);
  });

  it("выдержка берёт строки ошибок с контекстом и отмечает пропуски", () => {
    const tail = Array.from({ length: 30 }, (_, index) => `line ${index}`);
    tail[5] = "FAIL first";
    tail[25] = "FAIL second";
    const excerpt = failureExcerpt(tail.join("\n"), [5, 25]);
    expect(excerpt.split("\n")).toEqual([
      "line 2",
      "line 3",
      "line 4",
      "FAIL first",
      "line 6",
      "line 7",
      "line 8",
      "…",
      "line 22",
      "line 23",
      "line 24",
      "FAIL second",
      "line 26",
      "line 27",
      "line 28",
    ]);
  });

  it("строки FAIL и маркеры упавших тестов считаются ошибками", () => {
    expect(
      failedLineIndices([
        "PASS src/cart/total.spec.ts",
        "FAIL src/payment/retry.spec.ts",
        "  ● times out after 3 attempts",
        "Tests: 1 failed, 86 passed",
        "failover configured",
      ]),
    ).toEqual([1, 2, 3]);
  });

  it("без строк ошибок выдержка — хвост лога", () => {
    const tail = Array.from({ length: 100 }, (_, index) => `line ${index}`);
    const excerpt = failureExcerpt(`${tail.join("\n")}\n`, []).split("\n");
    expect(excerpt).toHaveLength(40);
    expect(excerpt.at(-1)).toBe("line 99");
  });
});
