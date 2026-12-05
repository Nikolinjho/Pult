import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import type { SettingsView } from "../contract";
import { createMrDashboardPlugin } from "../server";
import {
  fakeMergeRequest,
  startFakeGitlab,
  type FakeGitlab,
} from "../testing/fake-gitlab";
import { MENTION_RESULTS_MAX } from "./mentions";

const NOW = new Date("2026-12-01T12:00:00.000Z");
const viewer = { id: 7, username: "dev-a", name: "Dev A" };

let gitlab: FakeGitlab;
let dataDir: string;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "mr-dashboard-mentions-"));
  gitlab = await startFakeGitlab({
    tokens: { "token-api": { user: viewer, scope: "api" } },
    mergeRequests: [
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 482,
        title: "Payment: retry failed charges",
        description: "Retries declined charges up to three times.",
        author: "dev-a",
        sourceBranch: "feat/payment-retry",
        pipeline: { id: 900, status: "failed" },
        approvalsRequired: 2,
        approvedBy: ["dev-b"],
        hasConflicts: true,
        updatedAt: "2026-11-30T10:00:00.000Z",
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
          {
            id: "disc-2",
            notes: [
              {
                id: 32,
                author: "dev-c",
                body: "Done already",
                createdAt: "2026-11-30T09:10:00.000Z",
                resolvable: true,
                resolved: true,
              },
            ],
          },
          {
            id: "sys-1",
            notes: [
              {
                id: 40,
                author: "dev-a",
                body: "added 2 commits\n\n<ul><li>a1b2c3d4e5f6 - Retry declined charges</li><li>0f9e8d7c6b5a - Cap retries at three</li></ul>\n\n[Compare with previous version](https://gitlab.example.com/compare)",
                createdAt: "2026-11-30T09:20:00.000Z",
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
        ],
      }),
      fakeMergeRequest({
        projectPath: "backend/api",
        iid: 479,
        title: "Catalog: cache category tree",
        author: "dev-a",
        updatedAt: "2026-11-30T11:00:00.000Z",
      }),
      fakeMergeRequest({
        projectPath: "shop/ui-kit",
        iid: 466,
        title: "Button: loading state",
        author: "dev-a",
        state: "merged",
        updatedAt: "2026-11-30T12:00:00.000Z",
      }),
      fakeMergeRequest({
        projectPath: "backend/partner-dashboard",
        iid: 4800,
        title: "Partner payouts report",
        author: "dev-a",
        updatedAt: "2026-11-29T12:00:00.000Z",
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
  });
});

afterEach(async () => {
  await gitlab.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function setup() {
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
  harness.sdk.stub("subscribe", () => () => undefined);
  harness.sdk.stub("projects.list", async () => [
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
  const provider = harness.registrations.mentionProviders.find(
    (entry) => entry.id === "merge-request",
  );
  if (provider === undefined) throw new Error("mention provider missing");
  const search = (query: string, projectId: string | null = null) =>
    Promise.resolve(
      provider.search({ trigger: "!", query, projectId, threadId: null }),
    );
  return { provider, search, source, call };
}

describe("упоминания merge request через !", () => {
  it("регистрирует провайдер на триггер !", async () => {
    const { provider } = await setup();
    expect(provider.label).toBe("Merge requests");
    expect(provider.triggers).toEqual(["!"]);
  });

  it("ищет по номеру, заголовку и приложению", async () => {
    const { search, source } = await setup();
    expect(await search("482")).toEqual([
      {
        id: `${source.id}:shop/storefront!482`,
        title: "!482 Payment: retry failed charges",
        subtitle: "storefront",
      },
    ]);
    expect((await search("48")).map((item) => item.title)).toEqual([
      "!482 Payment: retry failed charges",
      "!4800 Partner payouts report",
    ]);
    expect((await search("catalog")).map((item) => item.subtitle)).toEqual([
      "api",
    ]);
    expect((await search("api cache")).map((item) => item.title)).toEqual([
      "!479 Catalog: cache category tree",
    ]);
    expect(await search("nothing-like-this")).toEqual([]);
  });

  it("сначала показывает MR текущего проекта и открытые раньше слитых", async () => {
    const { search } = await setup();
    expect((await search("")).map((item) => item.title)).toEqual([
      "!479 Catalog: cache category tree",
      "!482 Payment: retry failed charges",
      "!4800 Partner payouts report",
      "!466 Button: loading state",
    ]);
    expect((await search("", "proj_store")).map((item) => item.title)[0]).toBe(
      "!482 Payment: retry failed charges",
    );
  });

  it("ограничивает число подсказок", async () => {
    for (let iid = 1; iid <= 12; iid += 1)
      gitlab.state.mergeRequests.push(
        fakeMergeRequest({
          projectPath: "shop/storefront",
          iid,
          author: "dev-a",
        }),
      );
    const { search } = await setup();
    expect(await search("")).toHaveLength(MENTION_RESULTS_MAX);
  });

  it("при отправке прикладывает описание, состояние, пайплайн, одобрения и открытые обсуждения", async () => {
    const { provider, source } = await setup();
    const { context } = await provider.resolve(
      `${source.id}:shop/storefront!482`,
    );
    expect(context).toContain(
      "# Merge request shop/storefront!482: Payment: retry failed charges",
    );
    expect(context).toContain(
      "State: open · Author: @dev-a · feat/payment-retry → main",
    );
    expect(context).toContain(
      `URL: ${gitlab.url}/shop/storefront/-/merge_requests/482`,
    );
    expect(context).toContain(
      `Pipeline: failed (#900) ${gitlab.url}/shop/storefront/-/pipelines/900`,
    );
    expect(context).toContain(
      `Failed jobs: unit (${gitlab.url}/shop/storefront/-/jobs/7002)`,
    );
    expect(context).toContain("Approvals: 1/2 by @dev-b");
    expect(context).toContain("Conflicts: yes");
    expect(context).toContain("Retries declined charges up to three times.");
    expect(context).toContain("## Unresolved discussions (1)");
    expect(context).toContain(
      `- @dev-b on src/payment/retry.ts:14: Why 3 retries? (${gitlab.url}/shop/storefront/-/merge_requests/482#note_31)`,
    );
    const unresolved = context.slice(
      context.indexOf("## Unresolved discussions"),
      context.indexOf("## Recent activity"),
    );
    expect(unresolved).not.toContain("Done already");
  });

  it("прикладывает недавнюю активность от новых к старым, с коммитами и одобрениями", async () => {
    const { provider, source } = await setup();
    const { context } = await provider.resolve(
      `${source.id}:shop/storefront!482`,
    );
    const activity = context
      .slice(context.indexOf("## Recent activity"))
      .split("\n");
    expect(activity.slice(0, 5)).toEqual([
      "## Recent activity (most recent first, 4 of 4)",
      "- 2026-11-30 09:30 @dev-b approved this merge request",
      "- 2026-11-30 09:20 @dev-a added 2 commits: a1b2c3d4 Retry declined charges; 0f9e8d7c Cap retries at three",
      `- 2026-11-30 09:10 @dev-c [resolved]: Done already (${gitlab.url}/shop/storefront/-/merge_requests/482#note_32)`,
      `- 2026-11-30 09:00 @dev-b on src/payment/retry.ts:14 [unresolved]: Why 3 retries? (${gitlab.url}/shop/storefront/-/merge_requests/482#note_31)`,
    ]);
    expect(context).toContain(`pult mr activity shop/storefront!482`);
  });

  it("берёт данные из кэша, когда источник недоступен", async () => {
    const { provider, source } = await setup();
    gitlab.state.tokens = {};
    const { context } = await provider.resolve(
      `${source.id}:shop/storefront!482`,
    );
    expect(context).toContain("Approvals: 1/2");
    expect(context).toContain(
      "Unresolved discussions: 1 (cached; the source was not reachable)",
    );
  });

  it("не даёт отправить сообщение с неизвестным MR", async () => {
    const { provider, source } = await setup();
    gitlab.state.tokens = {};
    await expect(
      Promise.resolve(provider.resolve(`${source.id}:shop/storefront!999`)),
    ).rejects.toThrow();
    await expect(
      Promise.resolve(provider.resolve("not-a-key")),
    ).rejects.toThrow('Unknown merge request "not-a-key"');
  });
});
