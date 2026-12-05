import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROJECT_GIT_SETTINGS,
  type DefaultBranchCommitPolicy,
} from "@pult/domain";
import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import gitPlugin from "../server.js";
import { COMMIT_GUARD_RENDERER_ID } from "../commit-guard-contract.js";

function setup(policy: DefaultBranchCommitPolicy) {
  const fake = createFakePluginHost({
    pluginId: "pult--git",
    sdk: {
      subscribe: () => () => {},
      threads: {
        get: async () => ({
          id: "thr_alpha",
          projectId: "proj_alpha",
          title: "Fix cart rounding",
        }),
      },
      projects: {
        git: {
          settings: async () => ({
            ...DEFAULT_PROJECT_GIT_SETTINGS,
            defaultBranchCommits: policy,
          }),
        },
      },
    },
  });
  gitPlugin(fake.pult as unknown as Parameters<typeof gitPlugin>[0]);
  return fake;
}

const request = {
  threadId: "thr_alpha",
  operation: "commit" as const,
  command: 'git commit -m "fix(cart): round totals once"',
  cwd: "/work/storefront",
  currentBranch: "main",
  defaultBranch: "main",
  subject: "fix(cart): round totals once",
};

async function waitForInteraction(fake: ReturnType<typeof setup>) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const [pending] = fake.harness.pendingInteractions;
    if (pending !== undefined) return pending;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("no interaction was requested");
}

describe("commitGuard", () => {
  it("пропускает команду, когда проект разрешает коммиты в основную ветку", async () => {
    const fake = setup("allow");
    await expect(fake.harness.callRpc("commitGuard", request)).resolves.toEqual(
      { decision: "allow" },
    );
    expect(fake.harness.pendingInteractions).toHaveLength(0);
  });

  it("сразу создаёт ветку по шаблону в режиме Always create a branch", async () => {
    const fake = setup("branch");
    await expect(fake.harness.callRpc("commitGuard", request)).resolves.toEqual(
      { decision: "branch", branchName: "fix/round-totals-once" },
    );
  });

  it.each([
    ["branch", { decision: "branch", branchName: "fix/round-totals-once" }],
    ["allow", { decision: "allow" }],
    ["cancel", { decision: "cancel" }],
  ] as const)(
    "в режиме Ask показывает карточку и возвращает выбор %s",
    async (choice, expected) => {
      const fake = setup("ask");
      const decision = fake.harness.callRpc("commitGuard", request);
      const pending = await waitForInteraction(fake);
      expect(pending).toMatchObject({
        threadId: "thr_alpha",
        rendererId: COMMIT_GUARD_RENDERER_ID,
        title: "The agent wants to commit to main",
        payload: {
          operation: "commit",
          defaultBranch: "main",
          branchName: "fix/round-totals-once",
        },
      });
      fake.harness.submitInteraction(pending.id, { choice });
      await expect(decision).resolves.toMatchObject(expected);
    },
  );

  it("отменяет команду, если карточку закрыли без ответа", async () => {
    const fake = setup("ask");
    const decision = fake.harness.callRpc("commitGuard", request);
    const pending = await waitForInteraction(fake);
    fake.harness.cancelInteraction(pending.id);
    await expect(decision).resolves.toMatchObject({ decision: "cancel" });
  });
});
