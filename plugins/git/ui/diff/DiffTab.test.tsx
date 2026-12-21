// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderSlot,
  type PluginRpcTestHandlers,
} from "@pult/plugin-sdk/testing/app";
import type {
  ExperimentalLiveFileTarget,
  ExperimentalThreadTabProps,
} from "@pult/plugin-sdk/app";
import type { JsonValue } from "@pult/plugin-sdk";
import { makeWorkspaceMergeBase, makeWorkspaceStatus } from "../../testing.js";
import { gitRpcContract } from "../../rpc-contract.js";
import type { GitFilesResult, GitStatusRow } from "../../contract.js";
import { makeDiffFileEntry } from "./diff-file-fixtures.js";
import { DiffTab } from "./DiffTab.js";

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

const PROPS: ExperimentalThreadTabProps = {
  threadId: "thr-1",
  environment: { id: "env-1" },
};

const RPC: Partial<PluginRpcTestHandlers<typeof gitRpcContract>> = {
  status: ({ keys }) =>
    Object.fromEntries(
      keys.map((key) => [
        key,
        { outcome: "available" as const, workspace: makeWorkspaceStatus() },
      ]),
    ),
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

function statusRows(row: GitStatusRow) {
  return ({ keys }: { keys: string[] }) =>
    Object.fromEntries(keys.map((key) => [key, row]));
}

const SDK = {
  environments: { get: async () => ({ path: "/work/env-1" }) },
};

function renderTab(
  rpc: Partial<PluginRpcTestHandlers<typeof gitRpcContract>> = {},
  options: {
    threadId?: string;
    environmentId?: string;
    canOpenFileExternally?: (target: ExperimentalLiveFileTarget) => boolean;
    experimental_fixedTabTarget?: { tabId: string; target: JsonValue };
    tabVisible?: boolean;
    uiPreferences?: { "appearance.language": "en" | "ru" };
  } = {},
) {
  const {
    threadId = PROPS.threadId,
    environmentId = "env-1",
    ...slotOptions
  } = options;
  return renderSlot(
    { component: DiffTab },
    { threadId, environment: { id: environmentId } },
    {
      rpc: { ...RPC, ...rpc } as PluginRpcTestHandlers<typeof gitRpcContract>,
      experimental_rpcContract: gitRpcContract,
      pluginId: "pult--git",
      sdk: SDK as never,
      ...slotOptions,
    },
  );
}

describe("DiffTab", () => {
  it("возвращает коммит, фильтры и раскрытый файл отдельно для каждого треда в общей папке", async () => {
    const commit = {
      sha: "abc123456",
      shortSha: "abc1234",
      subject: "Расчёт суммы",
      authorName: "Example",
      authoredAt: 1,
    };
    const open = (threadId: string, commits = [commit]) =>
      renderTab(
        {
          status: statusRows({
            outcome: "available",
            workspace: makeWorkspaceStatus({
              mergeBase: makeWorkspaceMergeBase({ commits }),
            }),
          }),
          files: () => ({
            outcome: "available",
            files: [
              makeDiffFileEntry({
                path: "src/total.ts",
                changeKind: "deleted",
              }),
              makeDiffFileEntry({ path: "docs/total.md" }),
            ],
            truncated: false,
            shortstat: "",
            mergeBaseRef: "base",
            initialPatches: [],
          }),
        },
        { threadId, environmentId: "env-shared" },
      );
    const path = () =>
      screen.findByRole("searchbox", { name: "Filter changed files by path" });
    const first = "thr-prices";
    open(first);
    const all = await screen.findByRole("button", { name: "All changes" });
    fireEvent.keyDown(all, { key: "ArrowDown" });
    fireEvent.click(await screen.findByText(commit.subject));
    fireEvent.change(await path(), { target: { value: "total" } });
    fireEvent.keyDown(screen.getByRole("button", { name: "Filter files" }), {
      key: "ArrowDown",
    });
    fireEvent.click(await screen.findByText(".ts"));
    fireEvent.keyDown(screen.getByText(".ts"), { key: "Escape" });
    fireEvent.click(
      await screen.findByRole("button", { name: "Expand src/total.ts" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "File list" }));
    expect(screen.queryByRole("region", { name: "docs/total.md" })).toBeNull();
    cleanup();

    open("thr-notes");
    await screen.findByRole("button", { name: "All changes" });
    expect((await path()).getAttribute("value")).toBe("");
    expect(
      screen
        .getByRole("button", { name: "Folder tree" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await screen.findByRole("region", { name: "docs/total.md" });
    await screen.findByRole("button", { name: "Expand src/total.ts" });
    cleanup();

    const restored = open(first);
    await screen.findByRole("button", { name: /Расчёт суммы/ });
    expect((await path()).getAttribute("value")).toBe("total");
    expect(
      screen
        .getByRole("button", { name: "File list" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await screen.findByRole("button", { name: "Collapse src/total.ts" });
    expect(screen.queryByRole("region", { name: "docs/total.md" })).toBeNull();
    expect(
      restored.rpcCalls.find((call) => call.method === "files")?.input,
    ).toMatchObject({ target: { type: "commit", sha: commit.sha } });
    cleanup();

    open(first, []);
    await screen.findByRole("button", { name: "All changes" });
    expect((await path()).getAttribute("value")).toBe("total");
  });

  it.each([
    ["ru", "Все изменения", "Просмотрено", "Загружаем", "Показаны файлы"],
    ["en", "All changes", "Viewed", "Loading", "Showing files"],
  ] as const)(
    "подписывает прежний список и блокирует отметки до загрузки выбранного коммита (%s)",
    async (language, all, viewed, loading, shown) => {
      const commits = ["aaaaaaa", "bbbbbbb"].map((shortSha) => ({
        sha: shortSha + "123",
        shortSha,
        subject: `Правка ${shortSha}`,
        authorName: "Example",
        authoredAt: 1,
      }));
      const path = "total.ts";
      const files = (revision: string) => ({
        outcome: "available" as const,
        files: [makeDiffFileEntry({ path, revision })],
        truncated: false,
        shortstat: "",
        mergeBaseRef: null,
        initialPatches: [{ path, patch: "", truncated: false }],
      });
      let complete = () => {};
      const markViewed = vi.fn(() => ({ ok: true as const }));
      const clearViewed = vi.fn(() => ({ ok: true as const }));
      renderTab(
        {
          status: statusRows({
            outcome: "available",
            workspace: makeWorkspaceStatus({
              mergeBase: makeWorkspaceMergeBase({ commits }),
            }),
          }),
          files: ({ target }) => {
            if (target.type !== "commit") return files("base");
            if (target.sha === commits[0].sha) return files("first");
            return new Promise<GitFilesResult>((resolve) => {
              complete = () => resolve(files("second"));
            });
          },
          viewed: ({ target }) => ({
            files:
              target.type === "commit" && target.sha === commits[0].sha
                ? [{ path, revision: "first" }]
                : [],
          }),
          markViewed,
          clearViewed,
        },
        {
          threadId: `thr-switch-${language}`,
          uiPreferences: { "appearance.language": language },
        },
      );
      const checkbox = () =>
        screen.getByRole("checkbox", { name: `${viewed} ${path}` });
      await screen.findByRole("region", { name: path });
      fireEvent.keyDown(screen.getByRole("button", { name: all }), {
        key: "ArrowDown",
      });
      fireEvent.click(await screen.findByText(commits[0].subject));
      await waitFor(() =>
        expect(checkbox().getAttribute("aria-checked")).toBe("true"),
      );
      fireEvent.keyDown(screen.getByRole("button", { name: /aaaaaaa/ }), {
        key: "ArrowDown",
      });
      fireEvent.click(await screen.findByText(commits[1].subject));
      const status = await screen.findByText(
        new RegExp(`${loading}.*bbbbbbb.*${shown}.*aaaaaaa`),
      );
      expect(status.getAttribute("role")).toBe("status");
      expect(checkbox().closest("[inert]")).not.toBeNull();
      expect(
        screen.getByTestId("git-diff-toolbar-summary").getAttribute("title"),
      ).toBeNull();
      expect(
        screen.getByRole("button", {
          name: language === "ru" ? "Свернуть все файлы" : "Collapse all files",
        }),
      ).toHaveProperty("disabled", true);
      expect(checkbox()).toHaveProperty("disabled", true);
      fireEvent.click(checkbox());
      expect(clearViewed).not.toHaveBeenCalled();
      expect(markViewed).not.toHaveBeenCalled();
      await act(async () => complete());
      await waitFor(() => expect(checkbox()).toHaveProperty("disabled", false));
      expect(status.isConnected).toBe(false);
      expect(checkbox().closest("[inert]")).toBeNull();
      expect(checkbox().getAttribute("aria-checked")).toBe("false");
      fireEvent.click(checkbox());
      await waitFor(() =>
        expect(markViewed).toHaveBeenCalledWith(
          expect.objectContaining({
            target: { type: "commit", sha: commits[1].sha },
            path,
            revision: "second",
          }),
        ),
      );
    },
  );

  it("shows the status failure and retries the status read", async () => {
    const rendered = renderTab(
      {
        status: statusRows({ outcome: "failed", message: "Host is offline." }),
      },
      { environmentId: "env-initial-status-failure" },
    );
    expect(await screen.findByText("Host is offline.")).toBeTruthy();
    const reads = () =>
      rendered.rpcCalls.filter((call) => call.method === "status").length;
    const before = reads();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });

  it("reads no file list while the tab is not showing", async () => {
    const rendered = renderTab({}, { tabVisible: false });
    await waitFor(() =>
      expect(rendered.rpcCalls.some((call) => call.method === "status")).toBe(
        true,
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(rendered.rpcCalls.some((call) => call.method === "files")).toBe(
      false,
    );
  });

  it("requests files with the merge base from its status read", async () => {
    const rendered = renderTab();
    await waitFor(() =>
      expect(
        rendered.rpcCalls.find((call) => call.method === "files")?.input,
      ).toMatchObject({ target: { type: "all" } }),
    );
  });

  it.each([
    [true, 1],
    [false, 0],
  ])(
    "shows Open in editor only where this client can open files (%s)",
    async (canOpenFileExternally, buttons) => {
      renderTab(
        {
          files: () => ({
            outcome: "available",
            files: [makeDiffFileEntry({ path: "a.ts", revision: "rev-a" })],
            truncated: false,
            shortstat: "",
            mergeBaseRef: null,
            initialPatches: [],
          }),
          patches: ({ keys }) =>
            Object.fromEntries(
              keys.map((key) => [
                key,
                {
                  outcome: "available" as const,
                  patch: { path: "a.ts", patch: "", truncated: false },
                },
              ]),
            ),
        },
        {
          canOpenFileExternally: (target) =>
            canOpenFileExternally &&
            target.kind === "workspace" &&
            target.path.length > 0,
        },
      );
      await waitFor(() =>
        expect(
          screen.queryAllByRole("button", { name: "Open a.ts in editor" }),
        ).toHaveLength(buttons),
      );
    },
  );

  describe("opening a file from outside the panel", () => {
    const filesWithA = () => ({
      outcome: "available" as const,
      files: [makeDiffFileEntry({ path: "a.ts", revision: "rev-a" })],
      truncated: false,
      shortstat: "",
      mergeBaseRef: null,
      initialPatches: [],
    });
    const previewCalls = (rendered: ReturnType<typeof renderTab>) =>
      rendered.navigateCalls.filter(
        (call) => call.method === "experimental_openFilePreview",
      );

    it("opens the file preview when the requested file has no diff", async () => {
      const rendered = renderTab(
        { files: filesWithA },
        {
          experimental_fixedTabTarget: {
            tabId: "diff",
            target: { kind: "file", path: "notes/ignored.md" },
          },
        },
      );
      await waitFor(() =>
        expect(previewCalls(rendered)).toEqual([
          {
            method: "experimental_openFilePreview",
            options: {
              target: {
                kind: "workspace",
                environmentId: "env-1",
                path: "notes/ignored.md",
              },
              location: null,
            },
          },
        ]),
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(previewCalls(rendered)).toHaveLength(1);
    });

    it("stays on the diff when the requested file has changes", async () => {
      const rendered = renderTab(
        { files: filesWithA },
        {
          experimental_fixedTabTarget: {
            tabId: "diff",
            target: { kind: "file", path: "a.ts" },
          },
        },
      );
      await waitFor(() =>
        expect(rendered.rpcCalls.some((call) => call.method === "files")).toBe(
          true,
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(previewCalls(rendered)).toEqual([]);
    });
  });
});
