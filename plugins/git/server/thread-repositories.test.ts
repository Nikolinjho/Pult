import { experimental_PultHttpError, type PultPluginApi } from "@pult/plugin-sdk";
import {
  createFakePluginHost,
  type ExperimentalFakeHostRpcCall,
} from "@pult/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { makeWorkspaceStatus } from "../testing.js";
import plugin from "../server.js";
import {
  parseThreadRepositoryId,
  threadRepositoryId,
} from "../thread-repository-id.js";
import {
  groupRepositoryRoots,
  mergeRepositoryCandidates,
  sortThreadRepositories,
} from "./thread-repositories.js";
import type { GitRepositoryRoot, ThreadRepository } from "../contract.js";

type Environment = Awaited<
  ReturnType<PultPluginApi["sdk"]["environments"]["get"]>
>;

function root(
  toplevel: string,
  overrides: Partial<GitRepositoryRoot> = {},
): GitRepositoryRoot {
  return {
    toplevel,
    commonDir: `${toplevel}/.git`,
    isLinkedWorktree: false,
    worktreePaths: [toplevel],
    ...overrides,
  };
}

describe("threadRepositoryId", () => {
  it.each(["/work/ledger", "/work/с пробелом/ветка", "C:\\work\\site"])(
    "кодирует и разбирает путь %s без потерь",
    (path) => {
      const id = threadRepositoryId({ threadId: "thr_one", path });
      expect(id).toMatch(/^thread-repo:thr_one:[A-Za-z0-9_-]+$/u);
      expect(parseThreadRepositoryId(id)).toEqual({ threadId: "thr_one", path });
    },
  );

  it.each(["env_one", "thread-repo:", "thread-repo:thr_one:", "thread-repo::L3c", "thread-repo:thr_one:%%%"])(
    "не принимает %s за репозиторий треда",
    (id) => {
      expect(parseThreadRepositoryId(id)).toBeNull();
    },
  );
});

describe("mergeRepositoryCandidates", () => {
  it("оставляет самое свежее касание и добавляет папки проекта без времени", () => {
    expect(
      mergeRepositoryCandidates(
        ["/work/site", "/work/ledger"],
        [
          { path: "/work/ledger", lastTouchedAt: 10 },
          { path: "/work/ledger", lastTouchedAt: 30 },
        ],
      ),
    ).toEqual([
      { path: "/work/ledger", lastTouchedAt: 30 },
      { path: "/work/site", lastTouchedAt: null },
    ]);
  });
});

describe("groupRepositoryRoots", () => {
  it("сводит каталоги к корням, пропускает не-репозитории и само окружение", () => {
    expect(
      groupRepositoryRoots(
        [
          { candidate: { path: "/work/ledger/src", lastTouchedAt: 5 }, root: root("/work/ledger") },
          { candidate: { path: "/work/ledger", lastTouchedAt: 9 }, root: root("/work/ledger") },
          { candidate: { path: "/work/notes", lastTouchedAt: 20 }, root: null },
          { candidate: { path: "/home/me/env", lastTouchedAt: 30 }, root: root("/home/me/env") },
          {
            candidate: { path: "/work/ledger-feature", lastTouchedAt: 7 },
            root: root("/work/ledger-feature", {
              commonDir: "/work/ledger/.git",
              isLinkedWorktree: true,
              worktreePaths: ["/work/ledger", "/work/ledger-feature"],
            }),
          },
        ],
        "/home/me/env",
      ),
    ).toEqual([
      { path: "/work/ledger", isWorktree: false, worktreePaths: ["/work/ledger"], lastTouchedAt: 9 },
      {
        path: "/work/ledger-feature",
        isWorktree: true,
        worktreePaths: ["/work/ledger", "/work/ledger-feature"],
        lastTouchedAt: 7,
      },
    ]);
  });
});

describe("sortThreadRepositories", () => {
  it("ставит свежие касания первыми, а упомянутые без касаний — по имени в конец", () => {
    const entries = [
      { name: "beta", path: "/b", lastTouchedAt: null },
      { name: "alpha", path: "/a", lastTouchedAt: null },
      { name: "gamma", path: "/g", lastTouchedAt: 3 },
      { name: "delta", path: "/d", lastTouchedAt: 8 },
    ];
    expect(sortThreadRepositories(entries).map((entry) => entry.name)).toEqual([
      "delta",
      "gamma",
      "alpha",
      "beta",
    ]);
  });
});

const PERSONAL = {
  id: "env-personal",
  name: null,
  projectId: "project-personal",
  hostId: "host-1",
  path: "/home/me",
  isGitRepo: false,
  isWorktree: false,
  branchName: null,
  baseBranch: null,
  defaultBranch: null,
  mergeBaseBranch: null,
  status: "ready",
  environmentProviderId: "local",
  lifecycle: { phase: "active", retireAt: null, teardown: null },
  hostLifecycle: "active",
  environmentProviderSelection: null,
  environmentProviderInstanceKey: null,
  managed: false,
  heldBy: null,
  statusMessage: null,
  workspaceProvisionType: "existing",
} as unknown as Environment;

const ROOTS: Record<string, GitRepositoryRoot | null> = {
  "/work/ledger/src": root("/work/ledger"),
  "/work/site": root("/work/site"),
  "/home/me/notes": null,
};

function setup() {
  const fake = createFakePluginHost({
    pluginId: "pult--git",
    sdk: {
      subscribe: () => () => {},
      threads: {
        get: async ({ threadId }: { threadId: string }) => {
          if (threadId !== "thr_one") {
            throw new experimental_PultHttpError({
              status: 404,
              code: null,
              message: "Thread not found",
              body: null,
            });
          }
          return { id: "thr_one", projectId: "project-personal", environmentId: "env-personal" };
        },
        workspaceFolders: async () => [{ path: "/work/site" }],
        touchedPaths: async ({ activity }: { activity: string }) => ({
          paths: [
            { path: "/home/me/notes", lastTouchedAt: 50 },
            { path: "/work/ledger/src", lastTouchedAt: 40 },
            ...(activity === "changed" ? [] : [{ path: "/work/site", lastTouchedAt: 60 }]),
          ],
        }),
      },
      projects: {
        git: {
          resolveRepository: async ({ worktreePaths }: { worktreePaths: string[] }) => ({
            project:
              worktreePaths[0] === "/work/site"
                ? { id: "project-site", name: "Site" }
                : null,
          }),
        },
      },
      environments: {
        get: async () => PERSONAL,
      },
    },
    experimental_callHostRpc: (call: ExperimentalFakeHostRpcCall) => {
      if (call.method === "repositoryRoots") {
        const input = call.input as { paths: string[] };
        return {
          roots: input.paths.map((path) => ({ path, root: ROOTS[path] ?? null })),
        };
      }
      if (call.method === "status") {
        return { outcome: "available", value: makeWorkspaceStatus() };
      }
      if (call.method === "repositoryHeads") {
        expect(call.input).toEqual({ paths: ["/work/ledger"] });
        return {
          heads: [{ path: "/work/ledger", branch: "feat/import", remoteUrls: [] }],
        };
      }
      throw new Error(`unexpected host call ${call.method}`);
    },
  });
  plugin(fake.pult);
  const kv = fake.pult.storage.kv;
  return { fake, kv };
}

describe("threadRepositories", () => {
  it("подбирает ветки для MR только в репозиториях с правками", async () => {
    const { fake } = setup();
    expect(await fake.harness.callRpc("threadRepositoryHeads", {
      threadId: "thr_one",
    })).toMatchObject({
      repositories: [{ path: "/work/ledger", branch: "feat/import" }],
    });
  });

  it("находит репозитории треда вне окружения, свежие первыми, с именем проекта", async () => {
    const { fake } = setup();
    const result = (await fake.harness.callRpc("threadRepositories", {
      threadId: "thr_one",
    })) as { environmentIsGitRepo: boolean; repositories: ThreadRepository[] };
    expect(result.environmentIsGitRepo).toBe(false);
    expect(result.repositories).toEqual([
      {
        id: threadRepositoryId({ threadId: "thr_one", path: "/work/ledger" }),
        path: "/work/ledger",
        name: "ledger",
        projectId: null,
        projectName: null,
        hostId: "host-1",
        environmentId: "env-personal",
        isWorktree: false,
        lastTouchedAt: 40,
      },
      {
        id: threadRepositoryId({ threadId: "thr_one", path: "/work/site" }),
        path: "/work/site",
        name: "site",
        projectId: "project-site",
        projectName: "Site",
        hostId: "host-1",
        environmentId: "env-personal",
        isWorktree: false,
        lastTouchedAt: null,
      },
    ]);
  });

  it("читает статус репозитория треда на машине окружения", async () => {
    const { fake } = setup();
    const id = threadRepositoryId({ threadId: "thr_one", path: "/work/ledger" });
    const rows = (await fake.harness.callRpc("status", { keys: [id] })) as Record<
      string,
      { outcome: string }
    >;
    expect(rows[id]?.outcome).toBe("available");
    expect(
      fake.harness.experimental_hostRpcCalls.filter(
        (call) => call.method === "status",
      ),
    ).toMatchObject([{ hostId: "host-1", input: { path: "/work/ledger" } }]);
  });

  it("отказывает в чтении пути, который тред не трогал", async () => {
    const { fake } = setup();
    const forged = threadRepositoryId({ threadId: "thr_one", path: "/etc" });
    const rows = (await fake.harness.callRpc("status", { keys: [forged] })) as Record<
      string,
      { outcome: string; message?: string }
    >;
    expect(rows[forged]).toEqual({
      outcome: "failed",
      message: "Repository is not part of thread thr_one: /etc",
    });
    expect(
      fake.harness.experimental_hostRpcCalls.some((call) => call.method === "status"),
    ).toBe(false);
  });

  it("помнит выбранную базу сравнения репозитория и сбрасывает её к ветке по умолчанию", async () => {
    const { fake, kv } = setup();
    const id = threadRepositoryId({ threadId: "thr_one", path: "/work/ledger" });
    await fake.harness.callRpc("setMergeBase", {
      environmentId: id,
      mergeBaseBranch: "release",
    });
    const keys = await kv.list();
    expect(keys).toHaveLength(1);
    expect(await kv.get(keys[0]!)).toBe("release");
    await fake.harness.callRpc("status", { keys: [id] });
    expect(
      fake.harness.experimental_hostRpcCalls.filter((call) => call.method === "status").at(-1),
    ).toMatchObject({ input: { path: "/work/ledger", mergeBaseBranch: "release" } });
    await fake.harness.callRpc("setMergeBase", {
      environmentId: id,
      mergeBaseBranch: null,
    });
    expect(await kv.list()).toEqual([]);
  });

  it("печатает репозитории и читает дифф по --thread и --repo в CLI", async () => {
    const { fake } = setup();
    const repos = await fake.harness.runCli(["repos", "thr_one"]);
    expect(repos.stdout?.split("\n")[0]).toBe(
      ["ledger", "/work/ledger", "checkout", threadRepositoryId({ threadId: "thr_one", path: "/work/ledger" })].join("\t"),
    );
    const status = await fake.harness.runCli([
      "status",
      "--thread",
      "thr_one",
      "--repo",
      "/work/site/docs",
    ]);
    expect(status.exitCode).toBe(0);
    expect(
      fake.harness.experimental_hostRpcCalls.filter((call) => call.method === "status").at(-1),
    ).toMatchObject({ input: { path: "/work/site" } });
    const missing = await fake.harness.runCli([
      "status",
      "--thread",
      "thr_one",
      "--repo",
      "/elsewhere",
    ]);
    expect(missing.exitCode).not.toBe(0);
    expect(missing.stderr).toContain("does not work in a repository at /elsewhere");
    const both = await fake.harness.runCli(["status", "env-1", "--thread", "thr_one"]);
    expect(both.stderr).toContain("not both");
  });
});
