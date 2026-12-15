// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderSlot,
  type PluginRpcTestHandlers,
} from "@pult/plugin-sdk/testing/app";
import {
  internal_DO_NOT_USE_useThreadDiffSelection as useThreadDiffSelection,
  type ExperimentalThreadTabProps,
} from "@pult/plugin-sdk/app";
import { makeWorkspaceStatus } from "../../testing.js";
import { gitRpcContract } from "../../rpc-contract.js";
import type { ThreadRepository } from "../../contract.js";
import { threadRepositoryId } from "../../thread-repository-id.js";
import {
  selectThreadRepository,
  useThreadGitWorkspace,
} from "../thread-workspace.js";
import { compactRepositoryParent, filterRepositories } from "./RepositoryPicker.js";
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
            ? { outcome: "available" as const, workspace: makeWorkspaceStatus() }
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

function renderOptions(handlers: Partial<PluginRpcTestHandlers<typeof gitRpcContract>>) {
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

  it("не спрашивает репозитории треда, если окружение — git-репозиторий", async () => {
    const rendered = renderSlot(
      { component: VisibilityProbe },
      { threadId: "thr-git", environment: { id: "env-git" } },
      renderOptions({
        ...rpc("thr-git", []),
        status: ({ keys }) =>
          Object.fromEntries(
            keys.map((key) => [
              key,
              { outcome: "available" as const, workspace: makeWorkspaceStatus() },
            ]),
          ),
      }),
    );
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("true"));
    expect(
      rendered.rpcCalls.some((call) => call.method === "threadRepositories"),
    ).toBe(false);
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
    expect(selectThreadRepository(repositories, null)?.path).toBe("/work/ledger");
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
    expect(filterRepositories(entries, "acc").map((entry) => entry.path)).toEqual([
      "/work/ledger",
    ]);
    expect(filterRepositories(entries, "SITE").map((entry) => entry.path)).toEqual([
      "/work/site",
    ]);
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
