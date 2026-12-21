// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderSlot,
  type PluginRpcTestHandlers,
} from "@pult/plugin-sdk/testing/app";
import {
  internal_DO_NOT_USE_selectThreadDiff as selectThreadDiff,
  internal_DO_NOT_USE_useThreadDiffSelection as useThreadDiffSelection,
  type DiffProps,
  type ExperimentalThreadTabProps,
} from "@pult/plugin-sdk/app";
import type {
  InternalDoNotUseMergeRequestDiff as MergeRequestDiff,
  InternalDoNotUseThreadMergeRequest as ThreadMergeRequest,
} from "@pult/plugin-sdk";
import {
  createDiffFilesContractPreferences,
  diffFilesContractCases,
  type DiffFilesContractFile,
  type DiffFilesContractRenderOptions,
} from "@pult/shared-ui/git-diff/files-view-contract";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { CommitsInfoSection } from "../info/CommitsInfoSection.js";
import { makeDiffFileEntry } from "./diff-file-fixtures.js";
import { makeWorkspaceMergeBase, makeWorkspaceStatus } from "../../testing.js";
import { gitRpcContract } from "../../rpc-contract.js";
import type { ThreadRepository } from "../../contract.js";
import { threadRepositoryId } from "../../thread-repository-id.js";
import {
  resolveSelectedMergeRequest,
  selectionForMergeRequest,
} from "../merge-requests.js";
import { groupPickerEntries } from "./RepositoryPicker.js";
import { DiffTab } from "./DiffTab.js";
import { MergeRequestDiffFiles } from "./MergeRequestDiffPanel.js";
import {
  getReviewComments,
  resetReviewCommentsStoreForTests,
} from "./review/review-comments-store.js";

vi.mock("@pult/plugin-sdk/app", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pult/plugin-sdk/app")>();
  const Diff = actual.experimental_Diff;
  return {
    ...actual,
    experimental_Diff: (props: DiffProps) => (
      <>
        <Diff {...props} />
        {props.experimental_lineComments === undefined ? null : (
          <button
            type="button"
            onClick={() =>
              props.experimental_lineComments?.onRequest({
                side: "new",
                startLine: 1,
                endLine: 1,
                lines: [{ prefix: "+", text: "new" }],
              })
            }
          >
            Comment on line 1
          </button>
        )}
        {props.experimental_lineComments?.anchors.map((anchor) => (
          <div key={anchor.id}>
            {props.experimental_lineComments?.render(anchor)}
          </div>
        ))}
      </>
    ),
  };
});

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

function openSelector(trigger: HTMLElement) {
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
}

const THREAD = "thr-reviews";

function repository(path: string, lastTouchedAt: number): ThreadRepository {
  return {
    id: threadRepositoryId({ threadId: THREAD, path }),
    path,
    name: path.split("/").at(-1) ?? path,
    projectId: null,
    projectName: null,
    hostId: "host-1",
    environmentId: "env-personal",
    isWorktree: false,
    lastTouchedAt,
    branchName: null,
    origin: { kind: "thread" },
  };
}

function mergeRequest(
  iid: number,
  project: string,
  repositoryPath: string | null,
  overrides: Partial<ThreadMergeRequest> = {},
): ThreadMergeRequest {
  return {
    key: `src:team/${project}!${iid}`,
    reference: `team/${project}!${iid}`,
    iid,
    title: `Change ${project} ${iid}`,
    state: "open",
    needsAttention: false,
    pipelineRunning: false,
    isInherited: false,
    webUrl: `https://git.example.test/team/${project}/-/merge_requests/${iid}`,
    sourceBranch: "feat/totals",
    targetBranch: "main",
    repositoryPath,
    ...overrides,
  };
}

const LEDGER = repository("/work/ledger", 20);
const SITE = repository("/work/site", 10);
const LEDGER_MR = mergeRequest(12, "ledger", "/work/ledger", {
  pipelineRunning: true,
});
const SITE_MR = mergeRequest(4, "site", "/work/site", { needsAttention: true });
const OLD_SITE_MR = mergeRequest(2, "site", "/work/site", { state: "merged" });

function diffOf(path: string): MergeRequestDiff {
  return {
    headSha: "c0ffee",
    complete: true,
    files: [
      {
        path,
        oldPath: path,
        status: "modified",
        additions: 1,
        deletions: 1,
        patch: "@@ -1 +1 @@\n-old\n+new\n",
        tooLarge: false,
        fingerprint: `fp:${path}`,
        viewed: false,
        changedSinceViewed: false,
      },
    ],
  };
}

function handlers(options: {
  repositories?: ThreadRepository[];
  environmentFiles?: number;
  mergeBase?: ReturnType<typeof makeWorkspaceMergeBase>;
  mergeRequests?: ThreadMergeRequest[];
  viewed?: { key: string; paths: string[]; viewed: boolean }[];
}) {
  const repositories = options.repositories ?? [LEDGER, SITE];
  const ids = new Set(repositories.map((entry) => entry.id));
  return {
    status: ({ keys }: { keys: string[] }) =>
      Object.fromEntries(
        keys.map((key) => [
          key,
          ids.has(key) || options.environmentFiles !== undefined
            ? {
                outcome: "available" as const,
                workspace: makeWorkspaceStatus({
                  mergeBase: options.mergeBase ?? null,
                  allChanges: {
                    ...makeWorkspaceStatus().allChanges,
                    fileCount: options.environmentFiles ?? 0,
                  },
                }),
              }
            : {
                outcome: "not_applicable" as const,
                reason: "non_git_environment" as const,
                message: "Not a git repository.",
              },
        ]),
      ),
    threadRepositories: () => ({ environmentIsGitRepo: false, repositories }),
    files: () => ({
      outcome: "available",
      files: (options.mergeBase?.files ?? []).map(({ path }) =>
        makeDiffFileEntry({ path }),
      ),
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
    mergeRequestDiffProviders: () => ({ pluginIds: ["mr-provider"] }),
    internal_DO_NOT_USE_threadMergeRequests: () => ({
      mergeRequests: options.mergeRequests ?? [LEDGER_MR, SITE_MR, OLD_SITE_MR],
    }),
    internal_DO_NOT_USE_mergeRequestDiff: ({ key }: { key: string }) =>
      diffOf(key.includes("ledger") ? "src/totals.ts" : "web/page.tsx"),
    internal_DO_NOT_USE_setMergeRequestDiffViewed: (input: {
      key: string;
      paths: string[];
      viewed: boolean;
    }) => {
      options.viewed?.push(input);
      return { ok: true as const };
    },
  };
}

function renderOptions(rpc: ReturnType<typeof handlers>) {
  return {
    rpc: rpc as unknown as PluginRpcTestHandlers<typeof gitRpcContract>,
    pluginId: "pult--git",
    sdk: { environments: { get: async () => ({ path: "/home/me" }) } } as never,
  };
}

function Selection({ threadId }: { threadId: string }) {
  const selection = useThreadDiffSelection(threadId);
  return (
    <span data-testid="selection">
      {[
        selection.repositoryPath,
        selection.mergeRequestKey,
        selection.view,
      ].join(" | ")}
    </span>
  );
}

function ComposerChip({
  threadId,
  entry,
}: {
  threadId: string;
  entry: ThreadMergeRequest;
}) {
  return (
    <button
      type="button"
      onClick={() =>
        selectThreadDiff(threadId, {
          repositoryPath: entry.repositoryPath,
          mergeRequestKey: entry.key,
          view: "merge_request",
        })
      }
    >
      chip {entry.reference}
    </button>
  );
}

function Surfaces(props: ExperimentalThreadTabProps) {
  return (
    <>
      <Selection threadId={props.threadId} />
      <ComposerChip threadId={props.threadId} entry={SITE_MR} />
      <DiffTab {...props} />
    </>
  );
}

describe("выбор MR в треде", () => {
  it("репозиторий с одним MR выбирает его, выбранный MR чужого репозитория игнорируется", () => {
    const all = [LEDGER_MR, SITE_MR, OLD_SITE_MR];
    expect(resolveSelectedMergeRequest(all, "/work/ledger", null)?.key).toBe(
      LEDGER_MR.key,
    );
    expect(
      resolveSelectedMergeRequest(all, "/work/ledger", SITE_MR.key)?.key,
    ).toBe(LEDGER_MR.key);
    expect(
      resolveSelectedMergeRequest(all, "/work/site", OLD_SITE_MR.key)?.key,
    ).toBe(OLD_SITE_MR.key);
    expect(resolveSelectedMergeRequest(all, "/work/other", null)).toBeNull();
  });

  it("MR без репозитория остаётся выбранным при любом репозитории", () => {
    const linked = mergeRequest(30, "docs", null);
    expect(
      resolveSelectedMergeRequest(
        [LEDGER_MR, linked],
        "/work/ledger",
        linked.key,
      )?.key,
    ).toBe(linked.key);
    expect(
      selectionForMergeRequest(
        linked,
        {
          repositoryPath: "/work/ledger",
          mergeRequestKey: null,
          view: "local",
        },
        "merge_request",
      ),
    ).toEqual({
      repositoryPath: "/work/ledger",
      mergeRequestKey: linked.key,
      view: "merge_request",
    });
  });

  it("в списке выбора MR стоят под своими репозиториями, остальные отдельно", () => {
    const linked = mergeRequest(30, "docs", null);
    const groups = groupPickerEntries(
      [LEDGER, SITE],
      [LEDGER_MR, SITE_MR, OLD_SITE_MR, linked],
      "",
    );
    expect(
      groups.map((group) => [
        group.repository?.path ?? null,
        group.mergeRequests.map((entry) => entry.iid),
      ]),
    ).toEqual([
      ["/work/ledger", [12]],
      ["/work/site", [4, 2]],
      [null, [30]],
    ]);
    expect(
      groupPickerEntries([LEDGER, SITE], [LEDGER_MR, SITE_MR], "!4").map(
        (group) => group.repository?.path,
      ),
    ).toEqual(["/work/site"]);
  });
});

describe("режим MR во вкладке Diff", () => {
  it.each([
    ["file", "ru"],
    ["file", "en"],
    ["commit", "ru"],
    ["commit", "en"],
  ] as const)(
    "выходит из выбранного MR при переходе из сведений о треде к цели %s (%s)",
    async (kind, language) => {
      const commit = {
        sha: "abc123456",
        shortSha: "abc1234",
        subject: "Расчёт цены",
        authorName: "Example",
        authoredAt: 1,
      };
      const path = "price.ts";
      const rpc = handlers({
        mergeBase: makeWorkspaceMergeBase({
          commits: [commit],
          files: [{ path, status: "M", insertions: 1, deletions: 0 }],
        }),
      });
      function Review(props: ExperimentalThreadTabProps) {
        return (
          <TooltipProvider>
            <CommitsInfoSection
              threadId={props.threadId}
              environment={props.environment}
              projectId="project"
            />
            <Surfaces {...props} />
          </TooltipProvider>
        );
      }
      const rendered = renderSlot(
        { component: Review },
        {
          threadId: `thr-local-${kind}-${language}`,
          environment: { id: "env-personal" },
        },
        {
          ...renderOptions(rpc),
          experimental_panel: { openTab: () => true },
          uiPreferences: { "appearance.language": language },
        },
      );
      fireEvent.click(
        screen.getByRole("button", { name: `chip ${SITE_MR.reference}` }),
      );
      await screen.findByRole("region", { name: "web/page.tsx" });
      expect(screen.getByTestId("selection").textContent).toBe(
        `/work/site | ${SITE_MR.key} | merge_request`,
      );
      fireEvent.click(
        screen.getByText(kind === "file" ? path : commit.subject),
      );
      await screen.findByRole("region", { name: path });
      expect(screen.getByTestId("selection").textContent).toBe(
        `/work/site | ${SITE_MR.key} | local`,
      );
      expect(screen.queryByRole("region", { name: "web/page.tsx" })).toBeNull();
      expect(
        rendered.rpcCalls.filter(({ method }) => method === "files").at(-1)
          ?.input,
      ).toMatchObject({
        environmentId: SITE.id,
        target:
          kind === "file"
            ? { type: "all" }
            : { type: "commit", sha: commit.sha },
      });
      expect(rendered.navigateCalls).toEqual([]);
    },
  );

  it("открывает выбранный MR из локального диффа и обновляет ссылку при смене репозитория", async () => {
    const rendered = renderSlot(
      { component: Surfaces },
      { threadId: "thr-open-mr", environment: { id: "env-personal" } },
      { ...renderOptions(handlers({})), openUrl: () => true },
    );
    const link = await screen.findByRole("link", {
      name: "Open MR !12 in GitLab",
    });
    expect(link.getAttribute("href")).toBe(LEDGER_MR.webUrl);
    expect(fireEvent.click(link)).toBe(false);
    expect(rendered.navigateCalls).toEqual([
      { method: "openUrl", url: LEDGER_MR.webUrl },
    ]);
    screen.getByRole("button", { name: /All changes/ });

    fireEvent.click(
      screen.getByRole("button", { name: `chip ${SITE_MR.reference}` }),
    );
    const next = await screen.findByRole("link", {
      name: "Open MR !4 in GitLab",
    });
    expect(next.getAttribute("href")).toBe(SITE_MR.webUrl);
    expect(
      screen.queryByRole("link", { name: "Open MR !12 in GitLab" }),
    ).toBeNull();
    fireEvent.click(next);
    expect(rendered.navigateCalls.at(-1)).toEqual({
      method: "openUrl",
      url: SITE_MR.webUrl,
    });
  });

  it("сохраняет ссылку без локального репозитория и при пустом диффе", async () => {
    const entry = mergeRequest(30, "docs", null);
    const rendered = renderSlot(
      { component: DiffTab },
      { threadId: "thr-linked-mr", environment: { id: "env-personal" } },
      renderOptions({
        ...handlers({ repositories: [], mergeRequests: [entry] }),
        internal_DO_NOT_USE_mergeRequestDiff: () => ({
          ...diffOf("doc.md"),
          files: [],
        }),
      }),
    );
    await screen.findByText("No changed files.");
    const link = screen.getByRole("link", { name: "Open MR !30 in GitLab" });
    expect(link.getAttribute("href")).toBe(entry.webUrl);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(rendered.navigateCalls).toEqual([]);
  });

  it("скрывает ссылку, если провайдер вернул локальный путь вместо веб-адреса", async () => {
    renderSlot(
      { component: DiffTab },
      { threadId: "thr-invalid-url", environment: { id: "env-personal" } },
      renderOptions(
        handlers({
          repositories: [],
          mergeRequests: [
            mergeRequest(12, "docs", null, { webUrl: "file:///example" }),
          ],
        }),
      ),
    );
    await screen.findByRole("region", { name: "web/page.tsx" });
    expect(screen.queryByRole("link", { name: /Open MR/ })).toBeNull();
  });

  it("при пустой ветке показывает исходный MR и позволяет вернуться к локальному диффу", async () => {
    const inherited = { ...LEDGER_MR, repositoryPath: null, isInherited: true };
    renderSlot(
      { component: Surfaces },
      { threadId: THREAD, environment: { id: "env-new" } },
      renderOptions(
        handlers({ environmentFiles: 0, mergeRequests: [inherited] }),
      ),
    );
    await screen.findByRole("region", { name: "src/totals.ts" });
    expect(
      screen
        .getByRole("link", { name: "Open MR !12 in GitLab" })
        .getAttribute("href"),
    ).toBe(inherited.webUrl);
    openSelector(screen.getByRole("button", { name: /Merge request:/ }));
    fireEvent.click(await screen.findByText("All changes"));
    await screen.findByRole("button", { name: /All changes/ });
    expect(screen.queryByRole("region", { name: "src/totals.ts" })).toBeNull();
    expect(screen.getByTestId("selection").textContent).toBe(
      ` | ${inherited.key} | local`,
    );
  });

  it("собственные изменения нового треда не перекрываются исходным MR", async () => {
    const inherited = { ...LEDGER_MR, repositoryPath: null, isInherited: true };
    const rendered = renderSlot(
      { component: Surfaces },
      { threadId: THREAD, environment: { id: "env-new" } },
      renderOptions(
        handlers({ environmentFiles: 1, mergeRequests: [inherited] }),
      ),
    );
    const trigger = await screen.findByRole("button", { name: /All changes/ });
    await waitFor(() => expect(trigger.hasAttribute("disabled")).toBe(false));
    openSelector(trigger);
    await screen.findByText(`Merge request: ${inherited.title}`);
    expect(
      rendered.rpcCalls.some(
        (call) => call.method === "internal_DO_NOT_USE_mergeRequestDiff",
      ),
    ).toBe(false);
  });

  it("восстанавливает поиск и дерево файлов MR только в исходном треде", async () => {
    const open = (threadId: string) =>
      renderSlot(
        { component: Surfaces },
        { threadId, environment: { id: "env-mr-filter" } },
        renderOptions(
          handlers({
            environmentFiles: 0,
            mergeRequests: [
              { ...LEDGER_MR, repositoryPath: null, isInherited: true },
            ],
          }),
        ),
      );
    const search = () =>
      screen.findByRole("searchbox", { name: "Filter changed files by path" });
    open("thr-invoice");
    fireEvent.change(await search(), { target: { value: "totals" } });
    fireEvent.click(screen.getByRole("button", { name: "src" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse src/totals.ts" }),
    );
    cleanup();
    open("thr-fees");
    expect((await search()).getAttribute("value")).toBe("");
    await screen.findByRole("button", { name: "Collapse src/totals.ts" });
    await screen.findByRole("button", {
      name: "Show changes in src/totals.ts",
    });
    cleanup();
    open("thr-invoice");
    expect((await search()).getAttribute("value")).toBe("totals");
    expect(
      screen.getByRole("button", { name: "src" }).getAttribute("aria-expanded"),
    ).toBe("false");
    await screen.findByRole("button", { name: "Expand src/totals.ts" });
  });

  it("показывает дифф выбранного MR из провайдера и пишет Viewed туда же", async () => {
    const viewed: { key: string; paths: string[]; viewed: boolean }[] = [];
    const rendered = renderSlot(
      { component: Surfaces },
      { threadId: "thr-mark-viewed", environment: { id: "env-personal" } },
      renderOptions(handlers({ viewed })),
    );
    const trigger = await screen.findByRole("button", { name: /All changes/ });
    await waitFor(() => expect(trigger.hasAttribute("disabled")).toBe(false));
    openSelector(trigger);
    fireEvent.click(
      await screen.findByText(`Merge request: ${LEDGER_MR.title}`),
    );
    await screen.findByRole("region", { name: "src/totals.ts" });
    expect(screen.getByTestId("selection").textContent).toBe(
      ` | ${LEDGER_MR.key} | merge_request`,
    );
    fireEvent.click(
      within(screen.getByRole("region", { name: "src/totals.ts" })).getByRole(
        "checkbox",
        { name: "Viewed src/totals.ts" },
      ),
    );
    await waitFor(() =>
      expect(viewed).toEqual([
        { key: LEDGER_MR.key, paths: ["src/totals.ts"], viewed: true },
      ]),
    );
    expect(
      rendered.rpcCalls.some(
        (call) =>
          call.method === "internal_DO_NOT_USE_mergeRequestDiff" &&
          JSON.stringify(call.input) === JSON.stringify({ key: LEDGER_MR.key }),
      ),
    ).toBe(true);
  });

  it("выбор MR на плашке переключает репозиторий и MR во вкладке Diff", async () => {
    const rendered = renderSlot(
      { component: Surfaces },
      { threadId: THREAD, environment: { id: "env-personal" } },
      renderOptions(handlers({})),
    );
    await waitFor(() =>
      expect(
        rendered.rpcCalls.find((call) => call.method === "files")?.input,
      ).toMatchObject({ environmentId: LEDGER.id }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: `chip ${SITE_MR.reference}` }),
    );
    await screen.findByRole("region", { name: "web/page.tsx" });
    expect(screen.getByTestId("selection").textContent).toBe(
      `/work/site | ${SITE_MR.key} | merge_request`,
    );
    const picker = screen.getByRole("combobox", {
      name: "Repository and merge request",
    });
    expect(picker.textContent).toContain("site");
    expect(picker.textContent).toContain("!4");
  });

  it("выбор MR в списке вкладки Diff выбирает и его репозиторий", async () => {
    renderSlot(
      { component: Surfaces },
      { threadId: THREAD, environment: { id: "env-personal" } },
      renderOptions(handlers({})),
    );
    fireEvent.click(
      await screen.findByRole("combobox", {
        name: "Repository and merge request",
      }),
    );
    fireEvent.click(
      await screen.findByTitle(`${OLD_SITE_MR.reference} ${OLD_SITE_MR.title}`),
    );
    await waitFor(() =>
      expect(screen.getByTestId("selection").textContent).toBe(
        `/work/site | ${OLD_SITE_MR.key} | local`,
      ),
    );
  });

  it.each([
    [
      "ru",
      "Изменения из GitLab",
      "Просмотрено",
      "Отметить все как просмотренные",
    ],
    ["en", "Changes from GitLab", "Viewed", "Mark all viewed"],
  ] as const)(
    "переводит карточку MR и сохраняет исходный путь при отметке о просмотре (%s)",
    async (language, heading, viewedLabel, markAll) => {
      const viewed: { key: string; paths: string[]; viewed: boolean }[] = [];
      const entry = mergeRequest(31, "docs", null);
      renderSlot(
        { component: DiffTab },
        { threadId: THREAD, environment: { id: "env-personal" } },
        {
          ...renderOptions(
            handlers({ repositories: [], mergeRequests: [entry], viewed }),
          ),
          uiPreferences: { "appearance.language": language },
        },
      );
      await screen.findByText(heading);
      screen.getByRole("button", { name: markAll });
      fireEvent.click(
        await screen.findByRole("checkbox", {
          name: `${viewedLabel} web/page.tsx`,
        }),
      );
      await waitFor(() =>
        expect(viewed).toEqual([
          { key: entry.key, paths: ["web/page.tsx"], viewed: true },
        ]),
      );
    },
  );

  it("показывает переход к MR на русском без локального репозитория", async () => {
    renderSlot(
      { component: DiffTab },
      { threadId: THREAD, environment: { id: "env-personal" } },
      {
        ...renderOptions(
          handlers({
            repositories: [],
            mergeRequests: [mergeRequest(30, "docs", null)],
          }),
        ),
        uiPreferences: { "appearance.language": "ru" },
      },
    );
    expect(
      await screen.findByRole("link", { name: "Открыть MR !30 в GitLab" }),
    ).toBeTruthy();
  });

  it.each([true, false])(
    "отправляет комментарий со строкой MR в текущий тред при наличии checkout=%s",
    async (withCheckout) => {
      const entry = withCheckout
        ? LEDGER_MR
        : { ...LEDGER_MR, repositoryPath: null };
      const options = renderOptions(
        handlers({
          repositories: withCheckout ? [LEDGER] : [],
          mergeRequests: [entry],
        }),
      );
      const send = vi.fn(async () => ({ delivery: "sent" }));
      renderSlot(
        { component: DiffTab },
        { threadId: THREAD, environment: { id: "env-personal" } },
        {
          ...options,
          sdk: {
            environments: { get: async () => ({ path: "/work/ledger" }) },
            threads: { send },
          } as never,
        },
      );
      if (withCheckout) {
        const trigger = await screen.findByRole("button", {
          name: /All changes/,
        });
        await waitFor(() =>
          expect(trigger.hasAttribute("disabled")).toBe(false),
        );
        openSelector(trigger);
        fireEvent.click(
          await screen.findByText(`Merge request: ${entry.title}`),
        );
      }

      fireEvent.click(
        await screen.findByRole("button", { name: "Comment on line 1" }),
      );
      const comment = await screen.findByRole("textbox", {
        name: "Comment on src/totals.ts:1",
      });
      expect(document.activeElement).toBe(comment);
      fireEvent.change(comment, {
        target: { value: "Please describe the new behavior." },
      });
      fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));

      await waitFor(() => expect(getReviewComments(THREAD)).toEqual([]));
      expect(send).toHaveBeenCalledWith({
        threadId: THREAD,
        mode: "queue-if-active",
        input: [
          {
            type: "text",
            text: expect.stringContaining(
              [
                "Merge request: " + entry.webUrl,
                "```diff",
                "+new",
                "```",
                "Please describe the new behavior.",
              ].join("\n"),
            ),
            mentions: [],
          },
        ],
      });
      resetReviewCommentsStoreForTests();
    },
  );

  it("без MR режим MR не предлагается", async () => {
    renderSlot(
      { component: Surfaces },
      { threadId: THREAD, environment: { id: "env-personal" } },
      renderOptions(handlers({ mergeRequests: [] })),
    );
    openSelector(await screen.findByRole("button", { name: /All changes/ }));
    expect(screen.queryByText(/Merge request:/)).toBeNull();
    expect(screen.queryByRole("link", { name: /Open MR/ })).toBeNull();
  });
});

function mergeRequestModeSurface() {
  const changes: { path: string; viewed: boolean }[] = [];
  let preferences: ReturnType<
    typeof createDiffFilesContractPreferences
  > | null = null;
  return {
    viewedChanges: () => changes,
    navigatorSizeWrites: () => preferences?.writes ?? [],
    render(
      files: readonly DiffFilesContractFile[],
      options?: DiffFilesContractRenderOptions,
    ) {
      preferences = createDiffFilesContractPreferences(options);
      const initial: MergeRequestDiff = {
        headSha: "c0ffee",
        complete: true,
        files: files.map((file) => ({
          path: file.path,
          oldPath: file.path,
          status: "modified" as const,
          additions: 1,
          deletions: 1,
          patch: "@@ -1 +1 @@\n-old\n+new\n",
          tooLarge: false,
          fingerprint: `fp:${file.path}`,
          viewed: file.viewed,
          changedSinceViewed: false,
        })),
      };
      function Files() {
        const [diff, setDiff] = useState(initial);
        return (
          <MergeRequestDiffFiles
            diffIdentity="src:team/ledger!12"
            diff={diff}
            presentation={{
              view: "unified",
              overflow: "scroll",
              showLineNumbers: true,
            }}
            pending={false}
            onMark={(paths, viewed) => {
              for (const path of paths) changes.push({ path, viewed });
              setDiff((current) => ({
                ...current,
                files: current.files.map((file) =>
                  paths.includes(file.path) ? { ...file, viewed } : file,
                ),
              }));
            }}
          />
        );
      }
      renderSlot({ component: Files }, {}, preferences.slotOptions);
    },
  };
}

describe("контракт общего вида диффа: режим MR во вкладке Diff", () => {
  for (const contractCase of diffFilesContractCases) {
    it(contractCase.name, () => contractCase.run(mergeRequestModeSurface()));
  }
});
