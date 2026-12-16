// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderSlot,
  type PluginRpcTestHandlers,
} from "@pult/plugin-sdk/testing/app";
import { experimental_makeActionContext } from "@pult/plugin-sdk/testing";
import { commitThreadAction } from "../commit/commit-action.js";
import {
  internal_DO_NOT_USE_selectThreadDiff as select,
  experimental_useAppPanel,
  usePultNavigate,
  useSdk,
  internal_DO_NOT_USE_useThreadDiffSelection as useThreadDiffSelection,
  type ExperimentalThreadTabProps,
} from "@pult/plugin-sdk/app";
import {
  makeWorkspaceStatus,
  makeWorkspaceWorkingTree,
} from "../../testing.js";
import { gitRpcContract } from "../../rpc-contract.js";
import type { ThreadRepository } from "../../contract.js";
import { threadRepositoryId } from "../../thread-repository-id.js";
import {
  selectThreadRepository,
  useThreadGitWorkspace,
} from "../thread-workspace.js";
import {
  compactRepositoryParent,
  filterRepositories,
} from "./RepositoryPicker.js";
import { DiffTab, useDiffTabVisible } from "./DiffTab.js";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    range: { startIndex: 0, endIndex: count - 1 },
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 40,
      })),
    getTotalSize: () => count * 40,
    measureElement: () => {},
    scrollToIndex: () => {},
  }),
}));

afterEach(cleanup);

function repository(
  threadId: string,
  path: string,
  overrides: Partial<ThreadRepository> = {},
): ThreadRepository {
  return {
    id: threadRepositoryId({ threadId, path }),
    path,
    name: path.split("/").at(-1) ?? path,
    projectId: null,
    projectName: null,
    hostId: "host-1",
    environmentId: "env-personal",
    isWorktree: false,
    lastTouchedAt: 10,
    branchName: null,
    origin: { kind: "thread" },
    ...overrides,
  };
}

const NOT_GIT = {
  outcome: "not_applicable" as const,
  reason: "non_git_environment" as const,
  message: "Not a git repository.",
};

function rpc(
  threadId: string,
  repositories: ThreadRepository[],
): Partial<PluginRpcTestHandlers<typeof gitRpcContract>> {
  const repositoryIds = new Set(repositories.map((entry) => entry.id));
  return {
    status: ({ keys }) =>
      Object.fromEntries(
        keys.map((key) => [
          key,
          repositoryIds.has(key)
            ? {
                outcome: "available" as const,
                workspace: makeWorkspaceStatus(),
              }
            : NOT_GIT,
        ]),
      ),
    threadRepositories: (input) => ({
      environmentIsGitRepo: false,
      repositories: input.threadId === threadId ? repositories : [],
    }),
    files: () => ({
      outcome: "available",
      files: [],
      truncated: false,
      shortstat: "",
      mergeBaseRef: null,
      initialPatches: [],
    }),
    viewed: () => ({ files: [] }),
    branches: () => ({
      branches: [],
      branchesTruncated: false,
      remoteBranches: [],
      remoteBranchesTruncated: false,
      selectedBranch: null,
    }),
  };
}

function renderOptions(
  handlers: Partial<PluginRpcTestHandlers<typeof gitRpcContract>>,
) {
  return {
    rpc: handlers as PluginRpcTestHandlers<typeof gitRpcContract>,
    experimental_rpcContract: gitRpcContract,
    pluginId: "pult--git",
    sdk: { environments: { get: async () => ({ path: "/home/me" }) } } as never,
  };
}

function DiffTabWithSelection(props: ExperimentalThreadTabProps) {
  const selection = useThreadDiffSelection(props.threadId);
  return (
    <>
      <span data-testid="selection">{selection.repositoryPath ?? ""}</span>
      <DiffTab {...props} />
    </>
  );
}

function child(
  path: string,
  environmentId: string,
  threads: { id: string; title: string | null }[],
  overrides: Partial<ThreadRepository> = {},
): ThreadRepository {
  return repository("thr-parent", path, {
    id: environmentId,
    environmentId,
    projectName: path.split("/").at(-1) ?? path,
    origin: { kind: "child", threads },
    ...overrides,
  });
}

function gitParentRpc(
  threadId: string,
  repositories: ThreadRepository[],
): Partial<PluginRpcTestHandlers<typeof gitRpcContract>> {
  return {
    ...rpc(threadId, repositories),
    status: ({ keys }) =>
      Object.fromEntries(
        keys.map((key) => [
          key,
          {
            outcome: "available" as const,
            workspace: makeWorkspaceStatus(),
          },
        ]),
      ),
    threadRepositories: () => ({ environmentIsGitRepo: true, repositories }),
  };
}

function WorkspaceKindProbe({
  threadId,
  environment,
}: ExperimentalThreadTabProps) {
  const workspace = useThreadGitWorkspace(threadId, environment);
  return (
    <>
      <output>{workspace.kind}</output>
      <span data-testid="workspace-id">{workspace.workspaceId ?? ""}</span>
    </>
  );
}

function VisibilityProbe(props: ExperimentalThreadTabProps) {
  return <output>{String(useDiffTabVisible(props))}</output>;
}

describe("видимость вкладки Diff для окружения без git", () => {
  it.each([
    ["показана, если тред работает в репозиториях", ["/work/ledger"], "true"],
    ["скрыта, если репозиториев нет", [], "false"],
  ])("%s", async (_label, paths, visible) => {
    const threadId = `thr-visible-${paths.length}`;
    renderSlot(
      { component: VisibilityProbe },
      { threadId, environment: { id: "env-personal" } },
      renderOptions(
        rpc(
          threadId,
          paths.map((path) => repository(threadId, path)),
        ),
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(visible),
    );
  });

  it("остаётся в режиме окружения, если у git-треда нет записей детей", async () => {
    const threadId = "thr-git";
    const parent = repository(threadId, "/work/orbit", {
      id: "env-git",
      environmentId: "env-git",
    });
    const rendered = renderSlot(
      { component: WorkspaceKindProbe },
      { threadId, environment: { id: "env-git" } },
      renderOptions(gitParentRpc(threadId, [parent])),
    );
    await waitFor(() =>
      expect(
        rendered.rpcCalls.some((call) => call.method === "threadRepositories"),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("environment"),
    );
  });
});

describe("selectThreadRepository", () => {
  const repositories = [
    repository("thr-1", "/work/ledger"),
    repository("thr-1", "/work/site"),
  ];

  it("берёт запомненный репозиторий, а без него — самый свежий", () => {
    expect(selectThreadRepository(repositories, "/work/site")?.path).toBe(
      "/work/site",
    );
    expect(selectThreadRepository(repositories, null)?.path).toBe(
      "/work/ledger",
    );
    expect(selectThreadRepository(repositories, "/work/gone")?.path).toBe(
      "/work/ledger",
    );
    expect(selectThreadRepository([], "/work/site")).toBeNull();
  });
});

describe("filterRepositories", () => {
  it("ищет по имени проекта, имени папки и пути", () => {
    const entries = [
      repository("thr-1", "/work/ledger", { projectName: "Accounts" }),
      repository("thr-1", "/work/site"),
    ];
    expect(
      filterRepositories(entries, "acc").map((entry) => entry.path),
    ).toEqual(["/work/ledger"]);
    expect(
      filterRepositories(entries, "SITE").map((entry) => entry.path),
    ).toEqual(["/work/site"]);
    expect(filterRepositories(entries, " ")).toHaveLength(2);
  });
});

describe("переключатель репозитория во вкладке Diff", () => {
  it("читает дифф выбранного репозитория и запоминает выбор для треда", async () => {
    const threadId = "thr-picker";
    const ledger = repository(threadId, "/work/ledger");
    const site = repository(threadId, "/work/site", { lastTouchedAt: 5 });
    const rendered = renderSlot(
      { component: DiffTabWithSelection },
      { threadId, environment: { id: "env-personal" } },
      renderOptions(rpc(threadId, [ledger, site])),
    );
    await waitFor(() =>
      expect(
        rendered.rpcCalls.find((call) => call.method === "files")?.input,
      ).toMatchObject({ environmentId: ledger.id }),
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Repository" }));
    fireEvent.click(await screen.findByTitle("/work/site"));
    await waitFor(() =>
      expect(
        rendered.rpcCalls.filter((call) => call.method === "files").at(-1)
          ?.input,
      ).toMatchObject({ environmentId: site.id }),
    );
    expect(screen.getByTestId("selection").textContent).toBe("/work/site");
  });

  it("показывает единственный репозиторий подписью без выпадающего списка", async () => {
    const threadId = "thr-single";
    renderSlot(
      { component: DiffTab },
      { threadId, environment: { id: "env-personal" } },
      renderOptions(rpc(threadId, [repository(threadId, "/work/ledger")])),
    );
    expect(await screen.findByText("ledger")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Repository" })).toBeNull();
  });
});

describe("compactRepositoryParent", () => {
  it.each([
    ["/work/ledger", "/work"],
    ["/srv/apps/clients/ledger", "…/apps/clients"],
    ["/ledger", "/"],
  ])("сокращает родительский путь %s до %s", (path, expected) => {
    expect(compactRepositoryParent(path)).toBe(expected);
  });
});

function WorkspaceProbe({ threadId }: { threadId: string }) {
  const workspace = useThreadGitWorkspace(threadId, null, {
    withoutEnvironment: true,
  });
  return <output>{workspace.kind}</output>;
}

describe("useThreadGitWorkspace без окружения в пропсах", () => {
  it.each([
    ["берёт репозиторий треда, если окружение не git", false, "repository"],
    ["ничего не показывает, если окружение само git-репозиторий", true, "none"],
  ])("%s", async (_label, environmentIsGitRepo, kind) => {
    const threadId = `thr-without-${String(environmentIsGitRepo)}`;
    const handlers = rpc(threadId, [repository(threadId, "/work/ledger")]);
    renderSlot(
      { component: WorkspaceProbe },
      { threadId },
      renderOptions({
        ...handlers,
        threadRepositories: () => ({
          environmentIsGitRepo,
          repositories: [repository(threadId, "/work/ledger")],
        }),
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(kind),
    );
  });
});

describe("окружения детей в пикере Diff", () => {
  const threadId = "thr-parent";
  const parent = repository(threadId, "/work/notes", {
    id: "env-parent",
    environmentId: "env-parent",
    projectName: "Notes",
    lastTouchedAt: 1,
  });
  const orbit = child(
    "/work/orbit",
    "env-orbit",
    [
      { id: "thr-a", title: "Implement checkout" },
      { id: "thr-b", title: "Second" },
      { id: "thr-c", title: "Third" },
    ],
    { branchName: "feature/checkout-retry", lastTouchedAt: 50 },
  );
  const atlas = child(
    "/work/atlas",
    "env-atlas",
    [{ id: "thr-d", title: null }],
    { branchName: "fix/login-timeout", lastTouchedAt: 40 },
  );
  const entries = [parent, orbit, atlas];

  it("включает пикер у git-родителя, когда есть окружения детей", async () => {
    const rendered = renderSlot(
      { component: DiffTab },
      { threadId: "thr-parent", environment: { id: "env-parent" } },
      renderOptions(gitParentRpc("thr-parent", entries)),
    );
    expect(
      await screen.findByRole("combobox", { name: "Repository" }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        rendered.rpcCalls.find((call) => call.method === "files")?.input,
      ).toBeDefined(),
    );
  });

  it("по умолчанию выбирает самое свежее окружение ребёнка", async () => {
    const rendered = renderSlot(
      { component: DiffTab },
      { threadId: "thr-parent-default", environment: { id: "env-parent" } },
      renderOptions(gitParentRpc("thr-parent-default", entries)),
    );
    await waitFor(() =>
      expect(
        rendered.rpcCalls.find((call) => call.method === "files")?.input,
      ).toMatchObject({ environmentId: "env-orbit" }),
    );
    expect(
      screen.getByRole("combobox", { name: "Repository" }).textContent,
    ).toContain("orbit · feature/checkout-retry");
  });

  it("откатывается на запись по умолчанию, если выбранной больше нет", async () => {
    const staleThreadId = "thr-parent-stale";
    const rendered = renderSlot(
      {
        component: ({
          threadId: id,
          environment,
        }: ExperimentalThreadTabProps) => {
          const workspace = useThreadGitWorkspace(id, environment);
          return <output>{workspace.workspaceId ?? "none"}</output>;
        },
      },
      { threadId: staleThreadId, environment: { id: "env-parent" } },
      renderOptions(gitParentRpc(staleThreadId, entries)),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("env-orbit"),
    );
    expect(
      rendered.rpcCalls.find((call) => call.method === "threadRepositories")
        ?.input,
    ).toMatchObject({ threadId: staleThreadId });
    select(staleThreadId, {
      repositoryPath: "/work/gone",
      mergeRequestKey: null,
      view: "local",
    });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("env-orbit"),
    );
    select(staleThreadId, {
      repositoryPath: "/work/atlas",
      mergeRequestKey: null,
      view: "local",
    });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("env-atlas"),
    );
  });

  it("группирует записи и подписывает треды-владельцев", async () => {
    renderSlot(
      { component: DiffTab },
      { threadId: "thr-parent-groups", environment: { id: "env-parent" } },
      renderOptions(gitParentRpc("thr-parent-groups", entries)),
    );
    fireEvent.click(
      await screen.findByRole("combobox", { name: "Repository" }),
    );
    expect(await screen.findByText("This thread")).toBeTruthy();
    expect(screen.getByText("Child threads")).toBeTruthy();
    expect(screen.getByText("3 threads · Implement checkout")).toBeTruthy();
    expect(screen.getByText("1 thread · thr-d")).toBeTruthy();
  });

  it("ставит группы в порядке This thread → Child threads, даже если родитель в конце листинга", async () => {
    renderSlot(
      { component: DiffTab },
      { threadId: "thr-parent-order", environment: { id: "env-parent" } },
      renderOptions(gitParentRpc("thr-parent-order", [orbit, atlas, parent])),
    );
    fireEvent.click(
      await screen.findByRole("combobox", { name: "Repository" }),
    );
    const thisThread = await screen.findAllByText("This thread");
    const childThreads = screen.getAllByText("Child threads");
    expect(thisThread).toHaveLength(1);
    expect(childThreads).toHaveLength(1);
    expect(
      thisThread[0]!.compareDocumentPosition(childThreads[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("ищет запись ребёнка по названию треда", async () => {
    renderSlot(
      { component: DiffTab },
      { threadId: "thr-parent-search", environment: { id: "env-parent" } },
      renderOptions(gitParentRpc("thr-parent-search", entries)),
    );
    fireEvent.click(
      await screen.findByRole("combobox", { name: "Repository" }),
    );
    fireEvent.change(
      await screen.findByPlaceholderText("Search repositories"),
      {
        target: { value: "checkout" },
      },
    );
    await waitFor(() => expect(screen.queryByTitle("/work/atlas")).toBeNull());
    expect(screen.getAllByTitle("/work/orbit").length).toBeGreaterThan(0);
    expect(filterRepositories(entries, "implement").map((e) => e.path)).toEqual(
      ["/work/orbit"],
    );
  });

  it("не предлагает коммит окружения ребёнка: действие работает только с окружением самого треда", async () => {
    const commitThreadId = "thr-parent-commit";
    const dirty = makeWorkspaceStatus({
      workingTree: makeWorkspaceWorkingTree({
        hasUncommittedChanges: true,
        state: "dirty_uncommitted",
        files: [{ path: "a.ts", status: "M", insertions: 1, deletions: 0 }],
        insertions: 1,
        deletions: 0,
      }),
    });
    const handlers = {
      ...gitParentRpc(commitThreadId, entries),
      status: ({ keys }: { keys: string[] }) =>
        Object.fromEntries(
          keys.map((key) => [
            key,
            { outcome: "available" as const, workspace: dirty },
          ]),
        ),
    };
    const holder: { itemFor: ((environmentId: string) => unknown) | null } = {
      itemFor: null,
    };
    function CommitProbe() {
      const data = commitThreadAction.useData!({ threadIds: [commitThreadId] });
      const sdk = useSdk();
      const navigate = usePultNavigate();
      const panel = experimental_useAppPanel();
      holder.itemFor = (environmentId) =>
        commitThreadAction.item({
          thread: {
            id: commitThreadId,
            projectId: "proj-1",
            parentThreadId: null,
            parentNotifications: "auto",
            archivedAt: null,
            pinnedAt: null,
            snoozedUntil: null,
            sectionId: null,
            isUnread: false,
            isHidden: false,
            status: "idle",
            environment: { id: environmentId, path: "/work" },
          },
          data,
          ...experimental_makeActionContext({ sdk, navigate, panel }),
        });
      return null;
    }
    renderSlot(
      { component: CommitProbe },
      {},
      {
        ...renderOptions(handlers),
        settings: { showCommitButton: true },
        sdk: {
          threads: { get: async () => ({ environmentId: "env-parent" }) },
          subscribe: () => () => {},
        } as never,
      },
    );
    await waitFor(() => expect(holder.itemFor?.("env-parent")).not.toBeNull());
    expect(holder.itemFor?.("env-orbit")).toBeNull();
  });
});
