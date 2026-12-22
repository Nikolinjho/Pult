import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROJECT_GIT_SETTINGS,
  type DefaultBranchCommitPolicy,
} from "@pult/domain";
import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import gitPlugin from "../server.js";
import { COMMIT_GUARD_RENDERER_ID } from "../commit-guard-contract.js";

interface RepositoryOwner {
  id: string;
  name: string;
  policy: DefaultBranchCommitPolicy;
}

const alphaOwner = (policy: DefaultBranchCommitPolicy): RepositoryOwner => ({
  id: "proj_alpha",
  name: "Storefront",
  policy,
});

function setup(
  owner: RepositoryOwner | null,
  options: { environmentId?: string | null } = {},
) {
  const resolveCalls: unknown[] = [];
  const settingsCalls: string[] = [];
  const fake = createFakePluginHost({
    pluginId: "pult--git",
    sdk: {
      subscribe: () => () => {},
      threads: {
        get: async () => ({
          id: "thr_alpha",
          projectId: "proj_personal",
          environmentId:
            options.environmentId === undefined
              ? "env_alpha"
              : options.environmentId,
          title: "Fix cart rounding",
        }),
      },
      environments: {
        get: async () => ({ id: "env_alpha", hostId: "host_alpha" }),
      },
      projects: {
        git: {
          resolveRepository: async (args: unknown) => {
            resolveCalls.push(args);
            return {
              project:
                owner === null ? null : { id: owner.id, name: owner.name },
            };
          },
          settings: async ({ projectId }: { projectId: string }) => {
            settingsCalls.push(projectId);
            if (owner === null || projectId !== owner.id) {
              throw new Error(`HTTP 404: Project not found`);
            }
            return {
              ...DEFAULT_PROJECT_GIT_SETTINGS,
              defaultBranchCommits: owner.policy,
            };
          },
        },
      },
    },
  });
  gitPlugin(fake.pult as unknown as Parameters<typeof gitPlugin>[0]);
  return Object.assign(fake, { resolveCalls, settingsCalls });
}

const request = {
  threadId: "thr_alpha",
  operation: "commit" as const,
  command: 'git commit -m "fix(cart): round totals once"',
  cwd: "/work/storefront",
  currentBranch: "main",
  defaultBranch: "main",
  subject: "fix(cart): round totals once",
  worktreePaths: ["/work/storefront", "/worktrees/storefront-2"],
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
    const fake = setup(alphaOwner("allow"));
    await expect(fake.harness.callRpc("commitGuard", request)).resolves.toEqual(
      { decision: "allow" },
    );
    expect(fake.harness.pendingInteractions).toHaveLength(0);
  });

  it("сразу создаёт ветку по шаблону в режиме Always create a branch", async () => {
    const fake = setup(alphaOwner("branch"));
    await expect(fake.harness.callRpc("commitGuard", request)).resolves.toEqual(
      { decision: "branch", branchName: "fix/round-totals-once" },
    );
  });

  it("пропускает команду во временном репозитории без проекта", async () => {
    const fake = setup(null);
    await expect(
      fake.harness.callRpc("commitGuard", { ...request, temporary: true }),
    ).resolves.toEqual({ decision: "allow" });
    expect(fake.harness.pendingInteractions).toHaveLength(0);
  });

  it.each([
    ["репозиторий принадлежит проекту", alphaOwner("ask"), true],
    ["репозиторий не временный", null, false],
  ])("показывает карточку, если %s", async (_label, owner, temporary) => {
    const fake = setup(owner);
    const decision = fake.harness.callRpc("commitGuard", {
      ...request,
      temporary,
    });
    const pending = await waitForInteraction(fake);
    fake.harness.submitInteraction(pending.id, { choice: "allow" });
    await expect(decision).resolves.toEqual({ decision: "allow" });
  });

  it.each([
    ["branch", { decision: "branch", branchName: "fix/round-totals-once" }],
    ["allow", { decision: "allow" }],
    ["cancel", { decision: "cancel" }],
  ] as const)(
    "в режиме Ask показывает карточку и возвращает выбор %s",
    async (choice, expected) => {
      const fake = setup(alphaOwner("ask"));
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
          repositoryName: "storefront",
          projectName: "Storefront",
        },
      });
      fake.harness.submitInteraction(pending.id, { choice });
      await expect(decision).resolves.toMatchObject(expected);
    },
  );

  it("отменяет команду, если карточку закрыли без ответа", async () => {
    const fake = setup(alphaOwner("ask"));
    const decision = fake.harness.callRpc("commitGuard", request);
    const pending = await waitForInteraction(fake);
    fake.harness.cancelInteraction(pending.id);
    await expect(decision).resolves.toMatchObject({ decision: "cancel" });
  });

  it("берёт настройки проекта, которому принадлежит репозиторий, а не проекта треда", async () => {
    const fake = setup({ id: "proj_beta", name: "Billing", policy: "branch" });
    await expect(fake.harness.callRpc("commitGuard", request)).resolves.toEqual(
      { decision: "branch", branchName: "fix/round-totals-once" },
    );
    expect(fake.resolveCalls).toEqual([
      expect.objectContaining({
        hostId: "host_alpha",
        worktreePaths: ["/work/storefront", "/worktrees/storefront-2"],
      }),
    ]);
    expect(fake.settingsCalls).toEqual(["proj_beta"]);
  });

  it("спрашивает про репозиторий без проекта по умолчанию, а не падает", async () => {
    const fake = setup(null);
    const decision = fake.harness.callRpc("commitGuard", request);
    const pending = await waitForInteraction(fake);
    expect(pending).toMatchObject({
      threadId: "thr_alpha",
      title: "The agent wants to commit to main",
      payload: { repositoryName: "storefront", projectName: null },
    });
    expect(fake.settingsCalls).toEqual([]);
    fake.harness.submitInteraction(pending.id, { choice: "allow" });
    await expect(decision).resolves.toEqual({ decision: "allow" });
  });

  it("спрашивает и для треда без окружения", async () => {
    const fake = setup(alphaOwner("allow"), { environmentId: null });
    const decision = fake.harness.callRpc("commitGuard", request);
    const pending = await waitForInteraction(fake);
    expect(pending).toMatchObject({ payload: { projectName: null } });
    expect(fake.resolveCalls).toEqual([]);
    fake.harness.cancelInteraction(pending.id);
    await expect(decision).resolves.toMatchObject({ decision: "cancel" });
  });
});
