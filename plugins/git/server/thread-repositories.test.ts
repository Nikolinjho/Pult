import {
  experimental_PultHttpError,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import {
  createFakePluginHost,
  type ExperimentalFakeHostRpcCall,
} from "@pult/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import { makeWorkspaceMergeBase, makeWorkspaceStatus } from "../testing.js";
import plugin from "../server.js";
import {
  parseThreadRepositoryId,
  threadRepositoryId,
} from "../thread-repository-id.js";
import {
  DESCENDANT_LOAD_CONCURRENCY,
  groupRepositoryRoots,
  MAX_DESCENDANT_THREADS,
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
      expect(parseThreadRepositoryId(id)).toEqual({
        threadId: "thr_one",
        path,
      });
    },
  );

  it.each([
    "env_one",
    "thread-repo:",
    "thread-repo:thr_one:",
    "thread-repo::L3c",
    "thread-repo:thr_one:%%%",
  ])("не принимает %s за репозиторий треда", (id) => {
    expect(parseThreadRepositoryId(id)).toBeNull();
  });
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
          {
            candidate: { path: "/work/ledger/src", lastTouchedAt: 5 },
            root: root("/work/ledger"),
          },
          {
            candidate: { path: "/work/ledger", lastTouchedAt: 9 },
            root: root("/work/ledger"),
          },
          { candidate: { path: "/work/notes", lastTouchedAt: 20 }, root: null },
          {
            candidate: { path: "/home/me/env", lastTouchedAt: 30 },
            root: root("/home/me/env"),
          },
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
      {
        path: "/work/ledger",
        isWorktree: false,
        worktreePaths: ["/work/ledger"],
        lastTouchedAt: 9,
      },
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
  "/work/orbit-wt/src": root("/work/orbit-wt"),
  "/work/atlas/src": root("/work/atlas"),
};

function environment(
  id: string,
  overrides: Partial<Record<keyof Environment, unknown>>,
): Environment {
  return { ...PERSONAL, id, ...overrides } as Environment;
}

const ORBIT = environment("env-orbit", {
  projectId: "project-orbit",
  path: "/work/orbit-wt",
  isGitRepo: true,
  isWorktree: true,
  branchName: "feature/checkout-retry",
});

const PROJECT_NAMES: Record<string, string> = {
  "project-personal": "Personal",
  "project-orbit": "Orbit",
  "project-atlas": "Atlas",
};

interface FakeThread {
  id: string;
  parentThreadId: string;
  title: string | null;
  titleFallback: string | null;
  environmentId: string | null;
  originKind: string | null;
  visibility: "visible" | "hidden";
  archivedAt: number | null;
  updatedAt: number;
}

function child(overrides: Partial<FakeThread> & { id: string }): FakeThread {
  return {
    parentThreadId: "thr_one",
    title: null,
    titleFallback: null,
    environmentId: "env-orbit",
    originKind: null,
    visibility: "visible",
    archivedAt: null,
    updatedAt: 100,
    ...overrides,
  };
}

interface Scenario {
  parentEnvironment?: Environment;
  parentTouched?: { path: string; lastTouchedAt: number }[];
  descendants?: FakeThread[];
  environments?: Environment[];
  touched?: Record<string, { path: string; lastTouchedAt: number }[]>;
  failingEnvironmentIds?: string[];
  failingRootPaths?: string[];
  slowDescendantReads?: boolean;
  failingThreadList?: boolean;
  parentWithoutRepositories?: boolean;
  status?: (mergeBaseBranch: string | undefined) => unknown;
}

interface ListCall {
  parentThreadId?: string;
  includeHidden?: boolean;
  archived?: boolean;
  limit: number;
  offset?: number;
}

function notFound(message: string): experimental_PultHttpError {
  return new experimental_PultHttpError({
    status: 404,
    code: null,
    message,
    body: null,
  });
}

function setup(scenario: Scenario = {}) {
  const parentEnvironment = scenario.parentEnvironment ?? PERSONAL;
  const descendants = scenario.descendants ?? [];
  const environments = new Map<string, Environment>(
    [parentEnvironment, ...(scenario.environments ?? [])].map((entry) => [
      entry.id,
      entry,
    ]),
  );
  const listCalls: ListCall[] = [];
  const environmentReads: string[] = [];
  const concurrency = { active: 0, peak: 0 };
  async function descendantRead(): Promise<void> {
    if (scenario.slowDescendantReads !== true) return;
    concurrency.active += 1;
    concurrency.peak = Math.max(concurrency.peak, concurrency.active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    concurrency.active -= 1;
  }
  const fake = createFakePluginHost({
    pluginId: "pult--git",
    sdk: {
      subscribe: () => () => {},
      threads: {
        get: async ({ threadId }: { threadId: string }) => {
          if (threadId === "thr_one") {
            return {
              id: "thr_one",
              projectId: "project-personal",
              environmentId: parentEnvironment.id,
              updatedAt: 70,
            };
          }
          const found = descendants.find((entry) => entry.id === threadId);
          if (found === undefined) throw notFound("Thread not found");
          return { ...found, projectId: "project-personal" };
        },
        list: async (args: ListCall) => {
          listCalls.push(args);
          if (scenario.failingThreadList === true) {
            throw new Error("Thread index unavailable");
          }
          const offset = args.offset ?? 0;
          return descendants
            .filter(
              (entry) =>
                entry.parentThreadId === args.parentThreadId &&
                (args.includeHidden === true ||
                  entry.visibility === "visible") &&
                (args.archived === undefined ||
                  (entry.archivedAt !== null) === args.archived),
            )
            .slice(offset, offset + args.limit);
        },
        workspaceFolders: async ({ threadId }: { threadId: string }) =>
          threadId === "thr_one" && scenario.parentWithoutRepositories !== true
            ? [{ path: "/work/site" }]
            : [],
        touchedPaths: async ({
          threadId,
          activity,
        }: {
          threadId: string;
          activity: string;
        }) => {
          if (threadId !== "thr_one") await descendantRead();
          return {
            paths:
              threadId === "thr_one" &&
              scenario.parentWithoutRepositories === true
                ? []
                : threadId === "thr_one"
                  ? [
                      { path: "/home/me/notes", lastTouchedAt: 50 },
                      { path: "/work/ledger/src", lastTouchedAt: 40 },
                      ...(scenario.parentTouched ?? []),
                      ...(activity === "changed"
                        ? []
                        : [{ path: "/work/site", lastTouchedAt: 60 }]),
                    ]
                  : (scenario.touched?.[threadId] ?? []),
          };
        },
      },
      projects: {
        get: async ({ projectId }: { projectId: string }) => {
          const name = PROJECT_NAMES[projectId];
          if (name === undefined) throw notFound("Project not found");
          return { id: projectId, name };
        },
        git: {
          resolveRepository: async ({
            worktreePaths,
          }: {
            worktreePaths: string[];
          }) => ({
            project:
              worktreePaths[0] === "/work/site"
                ? { id: "project-site", name: "Site" }
                : null,
          }),
        },
      },
      environments: {
        get: async ({ environmentId }: { environmentId: string }) => {
          environmentReads.push(environmentId);
          if (environmentId !== parentEnvironment.id) await descendantRead();
          if (scenario.failingEnvironmentIds?.includes(environmentId)) {
            throw new Error("Host timed out");
          }
          const found = environments.get(environmentId);
          if (found === undefined) throw notFound("Environment not found");
          return found;
        },
      },
    },
    experimental_callHostRpc: (call: ExperimentalFakeHostRpcCall) => {
      if (call.method === "repositoryRoots") {
        const input = call.input as { paths: string[] };
        if (
          input.paths.some((path) => scenario.failingRootPaths?.includes(path))
        ) {
          throw new Error("Host RPC timed out");
        }
        return {
          roots: input.paths.map((path) => ({
            path,
            root: ROOTS[path] ?? null,
          })),
        };
      }
      if (call.method === "status") {
        const input = call.input as { mergeBaseBranch?: string };
        return (
          scenario.status?.(input.mergeBaseBranch) ?? {
            outcome: "available",
            value: makeWorkspaceStatus(),
          }
        );
      }
      if (call.method === "diff") {
        return {
          outcome: "available",
          value: {
            files: "M\tsrc/a.ts\n",
            shortstat: "1 file changed",
            diff: "+x\n",
            truncated: false,
            mergeBaseRef: "abc123",
          },
        };
      }
      if (call.method === "repositoryHeads") {
        expect(call.input).toEqual({ paths: ["/work/ledger"] });
        return {
          heads: [
            { path: "/work/ledger", branch: "feat/import", remoteUrls: [] },
          ],
        };
      }
      throw new Error(`unexpected host call ${call.method}`);
    },
  });
  plugin(fake.pult);
  const kv = fake.pult.storage.kv;
  return { fake, kv, listCalls, environmentReads, concurrency };
}

interface Listing {
  environmentIsGitRepo: boolean;
  repositories: ThreadRepository[];
}

async function listRepositories(scenario: Scenario): Promise<Listing> {
  const { fake } = setup(scenario);
  return (await fake.harness.callRpc("threadRepositories", {
    threadId: "thr_one",
  })) as Listing;
}

describe("threadRepositories", () => {
  it("подбирает ветки для MR только в репозиториях с правками", async () => {
    const { fake } = setup();
    expect(
      await fake.harness.callRpc("threadRepositoryHeads", {
        threadId: "thr_one",
      }),
    ).toMatchObject({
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
        branchName: null,
        origin: { kind: "thread" },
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
        branchName: null,
        origin: { kind: "thread" },
      },
    ]);
  });

  it("читает статус репозитория треда на машине окружения", async () => {
    const { fake } = setup();
    const id = threadRepositoryId({
      threadId: "thr_one",
      path: "/work/ledger",
    });
    const rows = (await fake.harness.callRpc("status", {
      keys: [id],
    })) as Record<string, { outcome: string }>;
    expect(rows[id]?.outcome).toBe("available");
    expect(
      fake.harness.experimental_hostRpcCalls.filter(
        (call) => call.method === "status",
      ),
    ).toMatchObject([
      { hostId: "host-1", input: { path: "/work/ledger" } },
      {
        hostId: "host-1",
        input: { path: "/work/ledger", mergeBaseBranch: "main" },
      },
    ]);
  });

  it("сравнивает репозиторий треда с веткой по умолчанию и отдаёт коммиты ветки", async () => {
    const commit = {
      sha: "abc123",
      shortSha: "abc123",
      subject: "Round totals",
      authorName: "Author",
      authoredAt: 1,
    };
    const { fake } = setup({
      status: (mergeBaseBranch) => ({
        outcome: "available",
        value: makeWorkspaceStatus({
          mergeBase:
            mergeBaseBranch === undefined
              ? null
              : makeWorkspaceMergeBase({ mergeBaseBranch, commits: [commit] }),
        }),
      }),
    });
    const id = threadRepositoryId({
      threadId: "thr_one",
      path: "/work/ledger",
    });
    const rows = await fake.harness.callRpc("status", { keys: [id] });
    expect(rows).toMatchObject({
      [id]: {
        outcome: "available",
        workspace: {
          mergeBase: { mergeBaseBranch: "main", commits: [commit] },
        },
      },
    });
  });

  it("оставляет статус без сравнения, если ветку по умолчанию прочитать нельзя", async () => {
    const { fake } = setup({
      status: (mergeBaseBranch) =>
        mergeBaseBranch === undefined
          ? { outcome: "available", value: makeWorkspaceStatus() }
          : {
              outcome: "unavailable",
              failure: {
                code: "unknown",
                workspacePath: "/work/ledger",
                message: "unknown revision main",
              },
            },
    });
    const id = threadRepositoryId({
      threadId: "thr_one",
      path: "/work/ledger",
    });
    const rows = await fake.harness.callRpc("status", { keys: [id] });
    expect(rows).toMatchObject({
      [id]: { outcome: "available", workspace: { mergeBase: null } },
    });
  });

  it("отказывает в чтении пути, который тред не трогал", async () => {
    const { fake } = setup();
    const forged = threadRepositoryId({ threadId: "thr_one", path: "/etc" });
    const rows = (await fake.harness.callRpc("status", {
      keys: [forged],
    })) as Record<string, { outcome: string; message?: string }>;
    expect(rows[forged]).toEqual({
      outcome: "failed",
      message: "Repository is not part of thread thr_one: /etc",
    });
    expect(
      fake.harness.experimental_hostRpcCalls.some(
        (call) => call.method === "status",
      ),
    ).toBe(false);
  });

  it("помнит выбранную базу сравнения репозитория и сбрасывает её к ветке по умолчанию", async () => {
    const { fake, kv } = setup();
    const id = threadRepositoryId({
      threadId: "thr_one",
      path: "/work/ledger",
    });
    await fake.harness.callRpc("setMergeBase", {
      environmentId: id,
      mergeBaseBranch: "release",
    });
    const keys = await kv.list();
    expect(keys).toHaveLength(1);
    expect(await kv.get(keys[0]!)).toBe("release");
    await fake.harness.callRpc("status", { keys: [id] });
    expect(
      fake.harness.experimental_hostRpcCalls
        .filter((call) => call.method === "status")
        .at(-1),
    ).toMatchObject({
      input: { path: "/work/ledger", mergeBaseBranch: "release" },
    });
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
      [
        "ledger",
        "/work/ledger",
        "checkout",
        threadRepositoryId({ threadId: "thr_one", path: "/work/ledger" }),
      ].join("\t"),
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
      fake.harness.experimental_hostRpcCalls
        .filter((call) => call.method === "status")
        .at(-1),
    ).toMatchObject({ input: { path: "/work/site" } });
    const missing = await fake.harness.runCli([
      "status",
      "--thread",
      "thr_one",
      "--repo",
      "/elsewhere",
    ]);
    expect(missing.exitCode).not.toBe(0);
    expect(missing.stderr).toContain(
      "does not work in a repository at /elsewhere",
    );
    const both = await fake.harness.runCli([
      "status",
      "env-1",
      "--thread",
      "thr_one",
    ]);
    expect(both.stderr).toContain("not both");
  });
});

describe("threadRepositories: потомки", () => {
  it("печатает окружение ребёнка с тредами-владельцами в repos", async () => {
    const { fake } = setup({
      environments: [ORBIT],
      descendants: [child({ id: "thr_child", title: "Implement checkout" })],
    });
    const repos = await fake.harness.runCli(["repos", "thr_one"]);
    const line = repos.stdout
      ?.split("\n")
      .find((row) => row.includes("env-orbit"));
    expect(line).toContain("Orbit");
    expect(line).toContain("feature/checkout-retry");
    expect(line).toContain("child");
    expect(line).toContain("Implement checkout");
    const json = await fake.harness.runCli(["repos", "thr_one", "--json"]);
    const parsed = JSON.parse(json.stdout ?? "") as {
      repositories: ThreadRepository[];
    };
    expect(parsed.repositories.at(-1)).toMatchObject({
      id: "env-orbit",
      branchName: "feature/checkout-retry",
      origin: {
        kind: "child",
        threads: [{ id: "thr_child", title: "Implement checkout" }],
      },
    });
  });

  it("берёт самый свежий из вложенных репозиториев на одном хосте", async () => {
    const nested = environment("env-orbit-nested", {
      projectId: "project-orbit",
      path: "/work/orbit-wt/nested",
      isGitRepo: true,
      isWorktree: true,
      branchName: "feature/nested",
    });
    const { fake } = setup({
      environments: [ORBIT, nested],
      descendants: [
        child({ id: "thr_child", updatedAt: 100 }),
        child({
          id: "thr_nested",
          environmentId: "env-orbit-nested",
          updatedAt: 300,
        }),
      ],
    });
    const result = await fake.harness.runCli([
      "status",
      "--thread",
      "thr_one",
      "--repo",
      "/work/orbit-wt/nested/src",
    ]);
    expect(result.exitCode).toBe(0);
    expect(
      fake.harness.experimental_hostRpcCalls
        .filter((call) => call.method === "status")
        .at(-1),
    ).toMatchObject({ input: { path: "/work/orbit-wt/nested" } });
  });

  it("читает дифф окружения ребёнка по --thread и --repo", async () => {
    const { fake } = setup({
      environments: [ORBIT],
      descendants: [child({ id: "thr_child", title: "Implement checkout" })],
    });
    const diff = await fake.harness.runCli([
      "diff",
      "--thread",
      "thr_one",
      "--repo",
      "/work/orbit-wt",
      "--target",
      "branch_committed",
      "--merge-base-branch",
      "main",
    ]);
    expect(diff.exitCode).toBe(0);
    expect(
      fake.harness.experimental_hostRpcCalls
        .filter((call) => call.method === "diff")
        .at(-1),
    ).toMatchObject({ hostId: "host-1", input: { path: "/work/orbit-wt" } });
  });

  it("отказывает с repository_ambiguous, если путь есть на двух хостах", async () => {
    const remote = environment("env-orbit-remote", {
      projectId: "project-orbit",
      hostId: "host-2",
      path: "/work/orbit-wt",
      isGitRepo: true,
      isWorktree: true,
      branchName: "feature/other",
    });
    const { fake } = setup({
      environments: [ORBIT, remote],
      descendants: [
        child({ id: "thr_child", title: "Implement checkout" }),
        child({
          id: "thr_remote",
          title: "Remote work",
          environmentId: "env-orbit-remote",
        }),
      ],
    });
    const result = await fake.harness.runCli([
      "status",
      "--thread",
      "thr_one",
      "--repo",
      "/work/orbit-wt",
    ]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(
      "Run pult git repos thr_one to see the ids.",
    );
    const envelope = await fake.harness.runCli([
      "status",
      "--thread",
      "thr_one",
      "--repo",
      "/work/orbit-wt",
      "--json",
    ]);
    expect(JSON.parse(envelope.stdout ?? "")).toMatchObject({
      ok: false,
      error: {
        code: "repository_ambiguous",
        hint: "Run pult git repos thr_one to see the ids.",
      },
    });
    expect(result.stderr).toContain("matches 2 repositories on several hosts");
    expect(result.stderr).toContain("env-orbit (host host-1)");
    expect(result.stderr).toContain("env-orbit-remote (host host-2)");
    expect(result.stderr).toContain(
      "repository ids in place of an environment id",
    );
    const byId = await fake.harness.runCli(["status", "env-orbit-remote"]);
    expect(byId.exitCode).toBe(0);
  });

  it("добавляет git-окружение ребёнка из другого проекта записью детей", async () => {
    const listing = await listRepositories({
      environments: [ORBIT],
      descendants: [child({ id: "thr_child", title: "Implement checkout" })],
    });
    expect(listing.environmentIsGitRepo).toBe(false);
    expect(listing.repositories.map((entry) => entry.origin.kind)).toEqual([
      "thread",
      "thread",
      "child",
    ]);
    expect(listing.repositories.at(-1)).toEqual({
      id: "env-orbit",
      path: "/work/orbit-wt",
      name: "orbit-wt",
      projectId: "project-orbit",
      projectName: "Orbit",
      hostId: "host-1",
      environmentId: "env-orbit",
      isWorktree: true,
      lastTouchedAt: 100,
      branchName: "feature/checkout-retry",
      origin: {
        kind: "child",
        threads: [{ id: "thr_child", title: "Implement checkout" }],
      },
    });
  });

  it("сливает потомков в одном окружении в одну запись, учитывая скрытого внука", async () => {
    const listing = await listRepositories({
      environments: [ORBIT],
      descendants: [
        child({ id: "thr_child", title: "Implement checkout", updatedAt: 100 }),
        child({
          id: "thr_grand",
          parentThreadId: "thr_child",
          titleFallback: "Retry payments",
          visibility: "hidden",
          updatedAt: 300,
        }),
      ],
    });
    const children = listing.repositories.filter(
      (entry) => entry.origin.kind === "child",
    );
    expect(children).toHaveLength(1);
    expect(children[0]).toMatchObject({
      id: "env-orbit",
      lastTouchedAt: 300,
      origin: {
        kind: "child",
        threads: [
          { id: "thr_child", title: "Implement checkout" },
          { id: "thr_grand", title: "Retry payments" },
        ],
      },
    });
  });

  it("ребёнок в окружении родителя не даёт записи", async () => {
    const listing = await listRepositories({
      descendants: [child({ id: "thr_child", environmentId: "env-personal" })],
    });
    expect(listing.repositories.map((entry) => entry.origin.kind)).toEqual([
      "thread",
      "thread",
    ]);
  });

  it("ставит окружение родителя первым, если оно git и есть дети", async () => {
    const parentEnvironment = environment("env-parent", {
      path: "/work/parent",
      isGitRepo: true,
      branchName: "main",
    });
    const withChildren = await listRepositories({
      parentEnvironment,
      environments: [ORBIT],
      descendants: [child({ id: "thr_child" })],
    });
    expect(withChildren.environmentIsGitRepo).toBe(true);
    expect(withChildren.repositories[0]).toEqual({
      id: "env-parent",
      path: "/work/parent",
      name: "parent",
      projectId: "project-personal",
      projectName: "Personal",
      hostId: "host-1",
      environmentId: "env-parent",
      isWorktree: false,
      lastTouchedAt: 70,
      branchName: "main",
      origin: { kind: "thread" },
    });
    expect(withChildren.repositories.map((entry) => entry.id)).toEqual([
      "env-parent",
      threadRepositoryId({ threadId: "thr_one", path: "/work/ledger" }),
      threadRepositoryId({ threadId: "thr_one", path: "/work/site" }),
      "env-orbit",
    ]);
    const withoutChildren = await listRepositories({ parentEnvironment });
    expect(withoutChildren.repositories.map((entry) => entry.id)).not.toContain(
      "env-parent",
    );
  });

  it("отдаёт окружению ребёнка путь, который родитель трогал напрямую", async () => {
    const listing = await listRepositories({
      environments: [ORBIT],
      parentTouched: [{ path: "/work/orbit-wt/src", lastTouchedAt: 500 }],
      descendants: [child({ id: "thr_child", updatedAt: 100 })],
    });
    const matching = listing.repositories.filter(
      (entry) => entry.path === "/work/orbit-wt",
    );
    expect(matching).toHaveLength(1);
    expect(matching[0]).toMatchObject({
      id: "env-orbit",
      lastTouchedAt: 500,
      origin: { kind: "child" },
    });
  });

  it("берёт репозитории по пути у ребёнка в не-git окружении и читает их статус", async () => {
    const home = environment("env-home", {
      projectId: "project-atlas",
      path: "/home/other",
    });
    const scenario: Scenario = {
      environments: [home],
      descendants: [
        child({
          id: "thr_child",
          title: "Fix login",
          environmentId: "env-home",
        }),
      ],
      touched: {
        thr_child: [
          { path: "/work/atlas/src", lastTouchedAt: 80 },
          { path: "/work/ledger/src", lastTouchedAt: 90 },
        ],
      },
    };
    const listing = await listRepositories(scenario);
    const atlasId = threadRepositoryId({
      threadId: "thr_child",
      path: "/work/atlas",
    });
    expect(listing.repositories.map((entry) => entry.id)).toEqual([
      threadRepositoryId({ threadId: "thr_one", path: "/work/ledger" }),
      threadRepositoryId({ threadId: "thr_one", path: "/work/site" }),
      atlasId,
    ]);
    expect(listing.repositories.at(-1)).toMatchObject({
      path: "/work/atlas",
      environmentId: "env-home",
      lastTouchedAt: 80,
      branchName: null,
      origin: {
        kind: "child",
        threads: [{ id: "thr_child", title: "Fix login" }],
      },
    });
    const { fake } = setup(scenario);
    const rows = (await fake.harness.callRpc("status", {
      keys: [atlasId],
    })) as Record<string, { outcome: string }>;
    expect(rows[atlasId]?.outcome).toBe("available");
    expect(
      fake.harness.experimental_hostRpcCalls.filter(
        (call) => call.method === "status",
      ),
    ).toMatchObject([
      { hostId: "host-1", input: { path: "/work/atlas" } },
      {
        hostId: "host-1",
        input: { path: "/work/atlas", mergeBaseBranch: "main" },
      },
    ]);
  });

  it("пропускает удалённые окружения, форки и повторно встреченные треды, но берёт архивных", async () => {
    const atlas = environment("env-atlas", {
      projectId: "project-atlas",
      path: "/work/atlas-wt",
      isGitRepo: true,
      branchName: "fix/login-timeout",
    });
    const listing = await listRepositories({
      environments: [ORBIT, atlas],
      descendants: [
        child({ id: "thr_child", title: "Implement checkout" }),
        child({ id: "thr_gone", environmentId: "env-deleted" }),
        child({ id: "thr_none", environmentId: null }),
        child({
          id: "thr_fork",
          environmentId: "env-atlas",
          originKind: "fork",
        }),
        child({
          id: "thr_fork_child",
          parentThreadId: "thr_fork",
          environmentId: "env-atlas",
        }),
        child({
          id: "thr_child",
          parentThreadId: "thr_child",
          title: "Implement checkout",
        }),
        child({
          id: "thr_one",
          parentThreadId: "thr_child",
          environmentId: "env-orbit",
        }),
        child({
          id: "thr_done",
          title: "Fix timeout",
          environmentId: "env-atlas",
          archivedAt: 5,
          updatedAt: 40,
        }),
      ],
    });
    const children = listing.repositories.filter(
      (entry) => entry.origin.kind === "child",
    );
    expect(children.map((entry) => [entry.id, entry.origin])).toEqual([
      [
        "env-orbit",
        {
          kind: "child",
          threads: [{ id: "thr_child", title: "Implement checkout" }],
        },
      ],
      [
        "env-atlas",
        { kind: "child", threads: [{ id: "thr_done", title: "Fix timeout" }] },
      ],
    ]);
  });

  it("обходит не больше MAX_DESCENDANT_THREADS потомков", async () => {
    const descendants = Array.from(
      { length: MAX_DESCENDANT_THREADS + 50 },
      (_, index) => child({ id: `thr_child_${index}` }),
    );
    const { fake, listCalls } = setup({ environments: [ORBIT], descendants });
    const listing = (await fake.harness.callRpc("threadRepositories", {
      threadId: "thr_one",
    })) as Listing;
    const entry = listing.repositories.find(
      (repository) => repository.id === "env-orbit",
    );
    expect(
      entry?.origin.kind === "child" ? entry.origin.threads : [],
    ).toHaveLength(MAX_DESCENDANT_THREADS);
    expect(listCalls.every((call) => call.includeHidden === true)).toBe(true);
    expect(listCalls.length).toBeLessThanOrEqual(MAX_DESCENDANT_THREADS + 2);
  });
});

describe("threadRepositories: нагрузка и сбои потомков", () => {
  it("читает окружения и репозитории потомков не больше чем DESCENDANT_LOAD_CONCURRENCY за раз", async () => {
    const count = DESCENDANT_LOAD_CONCURRENCY * 3;
    const gitEnvironments = Array.from({ length: count }, (_, index) =>
      environment(`env-git-${index}`, {
        projectId: "project-orbit",
        path: `/work/orbit-${index}`,
        isGitRepo: true,
      }),
    );
    const plainEnvironments = Array.from({ length: count }, (_, index) =>
      environment(`env-plain-${index}`, { path: `/home/plain-${index}` }),
    );
    const descendants = [
      ...gitEnvironments.map((entry, index) =>
        child({ id: `thr_git_${index}`, environmentId: entry.id }),
      ),
      ...plainEnvironments.map((entry, index) =>
        child({ id: `thr_plain_${index}`, environmentId: entry.id }),
      ),
    ];
    const { fake, concurrency } = setup({
      environments: [...gitEnvironments, ...plainEnvironments],
      descendants,
      slowDescendantReads: true,
    });
    const listing = (await fake.harness.callRpc("threadRepositories", {
      threadId: "thr_one",
    })) as Listing;
    expect(
      listing.repositories.filter((entry) => entry.origin.kind === "child"),
    ).toHaveLength(count);
    expect(concurrency.peak).toBeGreaterThan(1);
    expect(concurrency.peak).toBeLessThanOrEqual(DESCENDANT_LOAD_CONCURRENCY);
  });

  it("пропускает сбойного потомка и отдаёт остальных, не перечитывая окружение ребёнка", async () => {
    const home = environment("env-home", {
      projectId: "project-atlas",
      path: "/home/other",
    });
    const broken = environment("env-broken", { path: "/home/broken" });
    const { fake, environmentReads } = setup({
      environments: [ORBIT, home, broken],
      failingEnvironmentIds: ["env-flaky"],
      failingRootPaths: ["/work/broken/src"],
      descendants: [
        child({ id: "thr_child", title: "Implement checkout" }),
        child({ id: "thr_atlas", environmentId: "env-home" }),
        child({ id: "thr_broken", environmentId: "env-broken" }),
        child({ id: "thr_flaky", environmentId: "env-flaky" }),
      ],
      touched: {
        thr_atlas: [{ path: "/work/atlas/src", lastTouchedAt: 80 }],
        thr_broken: [{ path: "/work/broken/src", lastTouchedAt: 90 }],
      },
    });
    const listing = (await fake.harness.callRpc("threadRepositories", {
      threadId: "thr_one",
    })) as Listing;
    expect(
      listing.repositories
        .filter((entry) => entry.origin.kind === "child")
        .map((entry) => entry.id),
    ).toEqual([
      "env-orbit",
      threadRepositoryId({ threadId: "thr_atlas", path: "/work/atlas" }),
    ]);
    expect(environmentReads.filter((id) => id === "env-home")).toHaveLength(1);
    const warnings = fake.harness.logEntries
      .filter((entry) => entry.level === "warn")
      .map((entry) => entry.message);
    expect(warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining("env-flaky"),
        expect.stringContaining("thr_broken"),
      ]),
    );
  });

  it("без --repo не читает окружение ребёнка, если у треда нет своих репозиториев", async () => {
    const { fake } = setup({
      parentWithoutRepositories: true,
      environments: [ORBIT],
      descendants: [child({ id: "thr_child", title: "Implement checkout" })],
    });
    const result = await fake.harness.runCli([
      "status",
      "--thread",
      "thr_one",
      "--json",
    ]);
    expect(JSON.parse(result.stdout ?? "")).toMatchObject({
      ok: false,
      error: { code: "repository_not_found" },
    });
  });

  it("при сбое обхода потомков отдаёт собственные репозитории родителя и пишет предупреждение", async () => {
    const { fake } = setup({ environments: [ORBIT], failingThreadList: true });
    const listing = (await fake.harness.callRpc("threadRepositories", {
      threadId: "thr_one",
    })) as Listing;
    expect(listing.repositories.map((entry) => entry.id)).toEqual([
      threadRepositoryId({ threadId: "thr_one", path: "/work/ledger" }),
      threadRepositoryId({ threadId: "thr_one", path: "/work/site" }),
    ]);
    expect(fake.harness.logEntries).toContainEqual({
      level: "warn",
      message: expect.stringContaining("Thread index unavailable"),
    });
  });
});

describe("threadRepositories: git-окружение без потомков", () => {
  const parentEnvironment = environment("env-parent", {
    path: "/work/parent",
    isGitRepo: true,
    branchName: "main",
  });

  it("отдаёт пустой листинг без чтения репозиториев на хосте", async () => {
    const { fake } = setup({ parentEnvironment });
    const listing = (await fake.harness.callRpc("threadRepositories", {
      threadId: "thr_one",
    })) as Listing;
    expect(listing).toEqual({ environmentIsGitRepo: true, repositories: [] });
    expect(
      fake.harness.experimental_hostRpcCalls.filter(
        (call) => call.method === "repositoryRoots",
      ),
    ).toEqual([]);
  });

  it("сохраняет собственные репозитории треда в CLI repos", async () => {
    const { fake } = setup({ parentEnvironment });
    const json = await fake.harness.runCli(["repos", "thr_one", "--json"]);
    const parsed = JSON.parse(json.stdout ?? "") as {
      repositories: ThreadRepository[];
    };
    expect(parsed.repositories.map((entry) => entry.id)).toEqual([
      threadRepositoryId({ threadId: "thr_one", path: "/work/ledger" }),
      threadRepositoryId({ threadId: "thr_one", path: "/work/site" }),
    ]);
  });
});
