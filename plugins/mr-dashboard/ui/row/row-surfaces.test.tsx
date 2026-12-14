// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import type { ExperimentalThreadContextSegmentReference } from "@pult/plugin-sdk/app";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  EnvironmentMergeRequest,
  MergeRequest,
  ThreadMergeRequestBadge,
  ThreadMergeRequestEntry,
  WatchState,
} from "../../contract";
import { mergeRequestFixture } from "./fixtures";
import {
  MergeRequestSegmentAction,
  MergeRequestSegmentSummary,
  useMergeRequestSegmentVisible,
} from "./MergeRequestContextSegment";
import { MergeRequestInfoRow } from "./MergeRequestInfoRow";
import {
  MergeRequestRowMetadata,
  useMergeRequestRows,
} from "./MergeRequestRowMetadata";

interface TestSelection {
  repositoryPath: string | null;
  mergeRequestKey: string | null;
  view: "local" | "merge_request";
}

const sdk = vi.hoisted(() => ({
  rows: {} as Record<string, EnvironmentMergeRequest>,
  badges: {} as Record<string, ThreadMergeRequestBadge>,
  entries: {} as Record<string, ThreadMergeRequestEntry[]>,
  selections: {} as Record<string, TestSelection>,
  selectionListeners: new Set<() => void>(),
  selectTab: vi.fn(() => true),
  watches: {} as Record<string, WatchState>,
  showOnThreadRows: true as boolean | undefined,
  keyedCalls: [] as { method: string; keys: readonly string[] }[],
  setWatch: vi.fn(async (input: unknown) => input),
  toPluginPanel: vi.fn(),
  contextKind: "banner" as "banner" | "card",
}));

const EMPTY_SELECTION: TestSelection = {
  repositoryPath: null,
  mergeRequestKey: null,
  view: "local",
};

vi.mock("@pult/plugin-sdk/app", async () => {
  const React = await import("react");
  function useThreadDiffSelection(threadId: string): TestSelection {
    return React.useSyncExternalStore(
      (listener: () => void) => {
        sdk.selectionListeners.add(listener);
        return () => sdk.selectionListeners.delete(listener);
      },
      () => sdk.selections[threadId] ?? EMPTY_SELECTION,
    );
  }
  return {
  internal_DO_NOT_USE_useThreadDiffSelection: useThreadDiffSelection,
  internal_DO_NOT_USE_selectThreadDiff: (
    threadId: string,
    selection: TestSelection,
  ) => {
    sdk.selections = { ...sdk.selections, [threadId]: selection };
    for (const listener of sdk.selectionListeners) listener();
  },
  experimental_useAppPanel: () => ({
    getTabs: () => ({
      open: true,
      selectedKey: null,
      tabs: [
        {
          key: "tab-diff",
          title: "Diff",
          status: null,
          closable: false,
          detail: {
            kind: "plugin",
            pluginId: "pult--git",
            tab: { id: "diff" },
            params: null,
          },
        },
      ],
    }),
    selectTab: sdk.selectTab,
  }),
  experimental_useRpcKeyedQuery: ({
    method,
    keys,
  }: {
    method: string;
    keys: readonly string[];
  }) => {
    sdk.keyedCalls.push({ method, keys });
    const source: Record<string, unknown> =
      method === "watchStates"
        ? sdk.watches
        : method === "threadMergeRequestBadges"
          ? sdk.badges
          : sdk.rows;
    return {
      data: Object.fromEntries(
        keys.flatMap((key) => (key in source ? [[key, source[key]]] : [])),
      ),
      error: null,
      refetch: async () => {},
    };
  },
  experimental_useRpcQuery: ({
    method,
    input,
    enabled,
  }: {
    method: string;
    input: { threadId?: string } | null;
    enabled?: boolean;
  }) =>
    method === "threadMergeRequests"
      ? {
          data:
            enabled === false
              ? undefined
              : {
                  threadId: input?.threadId,
                  environmentId: null,
                  mergeRequests: sdk.entries[input?.threadId ?? ""] ?? [],
                },
          error: null,
          refetch: async () => {},
        }
      : {
          data:
            sdk.showOnThreadRows === undefined
              ? undefined
              : { display: { showOnThreadRows: sdk.showOnThreadRows } },
        },
  experimental_useRpcMutation: () => ({
    mutate: sdk.setWatch,
    isPending: false,
  }),
  usePultNavigate: () => ({ toPluginPanel: sdk.toPluginPanel }),
  experimental_useThreadContextKind: () => sdk.contextKind,
  experimental_Icon: ({ name }: { name: string }) => <svg data-icon={name} />,
  experimental_DetailRow: ({
    label,
    children,
  }: {
    label: string;
    children: React.ReactNode;
  }) => (
    <div>
      <span>{label}</span>
      {children}
    </div>
  ),
  };
});

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const FAILED = mergeRequestFixture({
  pipeline: {
    id: 900,
    status: "failed",
    webUrl: "https://gitlab.example.com/shop/storefront/-/pipelines/900",
  },
  attention: ["pipeline_failed"],
});

function entry(
  mergeRequest: MergeRequest,
  repositoryPath: string | null = null,
): ThreadMergeRequestEntry {
  return {
    mergeRequest,
    origins: ["repository"],
    repositoryPath,
    watch: null,
  };
}

const SELF = {
  key: "pult--mr-dashboard/merge-request",
  pluginId: "pult--mr-dashboard",
};

function thread(id: string, environmentId: string | null) {
  return {
    id,
    environment: environmentId === null ? null : { id: environmentId },
  } as Parameters<typeof MergeRequestRowMetadata>[0]["thread"];
}

function segmentProps(
  segments: readonly ExperimentalThreadContextSegmentReference[] = [SELF],
) {
  return {
    threadId: "thr_1",
    projectId: "proj_1",
    environment: { id: "env_1" },
    segments,
    isExpanded: false,
    onToggle: () => {},
  };
}

afterEach(() => {
  cleanup();
  sdk.rows = {};
  sdk.badges = {};
  sdk.entries = {};
  sdk.selections = {};
  sdk.selectTab.mockClear();
  sdk.watches = {};
  sdk.showOnThreadRows = true;
  sdk.keyedCalls = [];
  sdk.contextKind = "banner";
  sdk.setWatch.mockClear();
  sdk.toPluginPanel.mockClear();
});

describe("бейдж MR на строке треда", () => {
  it("показывает !iid в цвете состояния и крест при упавшем pipeline", () => {
    sdk.rows = { env_1: { outcome: "available", mergeRequest: FAILED } };
    const { container } = render(
      <MergeRequestRowMetadata
        thread={thread("thr_1", "env_1")}
        data={{ environments: sdk.rows, threads: {} }}
      />,
    );
    const badge = screen.getByRole("img", {
      name: "Merge request !482, open, pipeline failed",
    });
    expect(badge.textContent).toBe("!482");
    expect(badge.querySelector(".text-success-foreground")).not.toBeNull();
    expect(
      container.querySelector('[data-merge-request-glyph="blocked"]'),
    ).not.toBeNull();
  });

  it("ничего не рисует у треда без MR или без окружения", () => {
    sdk.rows = { env_2: { outcome: "absent" } };
    const { container } = render(
      <>
        <MergeRequestRowMetadata
          thread={thread("thr_2", "env_2")}
          data={{ environments: sdk.rows, threads: {} }}
        />
        <MergeRequestRowMetadata
          thread={thread("thr_3", null)}
          data={{ environments: sdk.rows, threads: {} }}
        />
      </>,
    );
    expect(container.innerHTML).toBe("");
  });

  it("читает все окружения одним запросом без дублей", () => {
    renderHook(() =>
      useMergeRequestRows({
        threads: [
          thread("thr_1", "env_1"),
          thread("thr_2", "env_1"),
          thread("thr_3", null),
          thread("thr_4", "env_4"),
        ],
      }),
    );
    expect(sdk.keyedCalls).toContainEqual({
      method: "environmentMergeRequests",
      keys: ["env_1", "env_4"],
    });
    expect(sdk.keyedCalls).toContainEqual({
      method: "threadMergeRequestBadges",
      keys: ["thr_1", "thr_2", "thr_3", "thr_4"],
    });
  });

  it("не запрашивает и не показывает MR, когда настройка выключена", () => {
    sdk.showOnThreadRows = false;
    sdk.rows = { env_1: { outcome: "available", mergeRequest: FAILED } };
    const { result } = renderHook(() =>
      useMergeRequestRows({ threads: [thread("thr_1", "env_1")] }),
    );
    expect(sdk.keyedCalls.at(-1)?.keys).toEqual([]);
    expect(result.current).toEqual({ environments: {}, threads: {} });
  });

  it("не показывает MR, пока настройки не загрузились", () => {
    sdk.showOnThreadRows = undefined;
    renderHook(() =>
      useMergeRequestRows({ threads: [thread("thr_1", "env_1")] }),
    );
    expect(sdk.keyedCalls.at(-1)?.keys).toEqual([]);
  });
});

describe("сегмент MR над композером", () => {
  it("виден только в баннере и только при найденном MR", () => {
    sdk.entries = { thr_1: [entry(FAILED)] };
    const input = {
      threadId: "thr_1",
      projectId: "proj_1",
      environment: { id: "env_1" },
    };
    expect(
      renderHook(() => useMergeRequestSegmentVisible(input)).result.current,
    ).toBe(true);
    sdk.contextKind = "card";
    expect(
      renderHook(() => useMergeRequestSegmentVisible(input)).result.current,
    ).toBe(false);
    sdk.contextKind = "banner";
    sdk.entries = { thr_1: [] };
    expect(
      renderHook(() => useMergeRequestSegmentVisible(input)).result.current,
    ).toBe(false);
  });

  it("показывает статус и открывает MR в дашборде", () => {
    sdk.entries = { thr_1: [entry(FAILED)] };
    render(<MergeRequestSegmentSummary {...segmentProps()} />);
    const button = screen.getByRole("button", {
      name: "Merge request !482: Open · Pipeline failed. Open in MR dashboard",
    });
    expect(button.textContent).toContain("MR !482");
    expect(button.textContent).toContain("Pipeline failed");
    fireEvent.click(button);
    expect(sdk.toPluginPanel).toHaveBeenCalledWith("mr-dashboard", {
      subPath: "mr/src_a:shop/storefront!482",
    });
  });

  it("прячет подпись, когда рядом есть другие сегменты", () => {
    sdk.entries = { thr_1: [entry(FAILED)] };
    render(
      <MergeRequestSegmentSummary
        {...segmentProps([
          SELF,
          { key: "pult--core/parent-thread", pluginId: "pult--core" },
          { key: "pult--git/changed-files", pluginId: "pult--git" },
        ])}
      />,
    );
    expect(screen.getByRole("button").textContent).toBe("");
  });

  it("включает наблюдение за MR для этого треда", () => {
    sdk.entries = { thr_1: [entry(FAILED)] };
    sdk.watches = {
      [FAILED.key]: { watching: false, threadId: null, updatedAt: null },
    };
    render(<MergeRequestSegmentAction {...segmentProps()} />);
    const toggle = screen.getByRole("button", {
      name: "Watch this merge request and post its updates to this thread",
    });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(sdk.setWatch).toHaveBeenCalledWith({
      key: FAILED.key,
      watching: true,
      threadId: "thr_1",
    });
  });

  it("выключает наблюдение и отвязывает тред", () => {
    sdk.entries = { thr_1: [entry(FAILED)] };
    sdk.watches = {
      [FAILED.key]: {
        watching: true,
        threadId: "thr_1",
        updatedAt: "2026-12-01T10:00:00.000Z",
      },
    };
    render(<MergeRequestSegmentAction {...segmentProps()} />);
    const toggle = screen.getByRole("button", {
      name: "Stop watching this merge request",
    });
    expect(toggle.textContent).toBe("Watching");
    fireEvent.click(toggle);
    expect(sdk.setWatch).toHaveBeenCalledWith({
      key: FAILED.key,
      watching: false,
      threadId: null,
    });
  });

  it("не предлагает наблюдение за влитым MR, но оставляет кнопку Diff", () => {
    const merged = mergeRequestFixture({ state: "merged" });
    sdk.entries = { thr_1: [entry(merged)] };
    sdk.watches = {
      [merged.key]: { watching: false, threadId: null, updatedAt: null },
    };
    render(<MergeRequestSegmentAction {...segmentProps()} />);
    expect(screen.queryByRole("button", { name: /Watch/ })).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "Show the changes of !482 in the Diff tab",
      }),
    ).toBeTruthy();
  });
});

const STOREFRONT = mergeRequestFixture({
  pipeline: {
    id: 900,
    status: "running",
    webUrl: "https://gitlab.example.com/shop/storefront/-/pipelines/900",
  },
});
const API = mergeRequestFixture({
  key: "src_a:backend/api!91",
  applicationId: "src_a:backend/api",
  projectPath: "backend/api",
  iid: 91,
  title: "Add city to impressions",
  attention: ["pipeline_failed"],
});
const DOCS = mergeRequestFixture({
  key: "src_a:team/docs!7",
  applicationId: "src_a:team/docs",
  projectPath: "team/docs",
  iid: 7,
  title: "Describe impressions",
});
const OLD = mergeRequestFixture({
  key: "src_a:backend/api!77",
  applicationId: "src_a:backend/api",
  projectPath: "backend/api",
  iid: 77,
  title: "Bump serializer",
  state: "merged",
});
const SEVERAL = [
  entry(STOREFRONT, "/work/storefront"),
  entry(API, "/work/api"),
  entry(DOCS, null),
  entry(OLD, "/work/api"),
];

describe("несколько MR треда", () => {
  it("показывает до трёх чипов, остальные за +N, и название выбранного", () => {
    sdk.entries = { thr_1: SEVERAL };
    render(<MergeRequestSegmentSummary {...segmentProps()} />);
    const chips = screen
      .getByRole("group", { name: "Merge requests of this thread" })
      .querySelectorAll("button[aria-pressed]");
    expect([...chips].map((chip) => chip.textContent)).toEqual([
      "!482storefront",
      "!91api",
      "!7docs",
    ]);
    expect(chips[0]?.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByRole("button", { name: "1 more merge requests" }).textContent,
    ).toBe("+1");
    expect(screen.getByTitle(STOREFRONT.title)).toBeTruthy();
    expect(chips[0]?.querySelector('[data-merge-request-glyph="running"]')).not.toBeNull();
    expect(chips[1]?.querySelector('[data-merge-request-glyph="blocked"]')).not.toBeNull();
  });

  it("клик по чипу выбирает MR и его репозиторий для всех поверхностей", () => {
    sdk.entries = { thr_1: SEVERAL };
    render(
      <>
        <MergeRequestSegmentSummary {...segmentProps()} />
        <MergeRequestInfoRow
          threadId="thr_1"
          projectId="proj_1"
          environment={{ id: "env_1" }}
        />
      </>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /^Merge request !91 in api/ }),
    );
    expect(sdk.selections.thr_1).toEqual({
      repositoryPath: "/work/api",
      mergeRequestKey: API.key,
      view: "local",
    });
    const items = screen.getByRole("list", { name: "Merge requests" });
    const pressed = [...items.querySelectorAll('button[aria-pressed="true"]')];
    expect(pressed.map((item) => item.textContent)).toEqual([
      "!91Add city to impressionsapi",
    ]);
  });

  it("выбранный в другом месте MR вне первых трёх занимает место последнего чипа", () => {
    sdk.entries = { thr_1: SEVERAL };
    sdk.selections = {
      thr_1: { repositoryPath: "/work/api", mergeRequestKey: OLD.key, view: "local" },
    };
    render(<MergeRequestSegmentSummary {...segmentProps()} />);
    const chips = screen
      .getByRole("group", { name: "Merge requests of this thread" })
      .querySelectorAll("button[aria-pressed]");
    expect([...chips].map((chip) => chip.textContent)).toEqual([
      "!482storefront",
      "!91api",
      "!77api",
    ]);
    expect(chips[2]?.getAttribute("aria-pressed")).toBe("true");
  });

  it("кнопка Diff включает режим MR и открывает вкладку Diff, Open — дашборд", () => {
    sdk.entries = { thr_1: SEVERAL };
    sdk.selections = {
      thr_1: { repositoryPath: null, mergeRequestKey: API.key, view: "local" },
    };
    render(<MergeRequestSegmentAction {...segmentProps()} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Show the changes of !91 in the Diff tab" }),
    );
    expect(sdk.selections.thr_1).toEqual({
      repositoryPath: "/work/api",
      mergeRequestKey: API.key,
      view: "merge_request",
    });
    expect(sdk.selectTab).toHaveBeenCalledWith("tab-diff");
    fireEvent.click(
      screen.getByRole("button", { name: "Open !91 in MR dashboard" }),
    );
    expect(sdk.toPluginPanel).toHaveBeenCalledWith("mr-dashboard", {
      subPath: "mr/src_a:backend/api!91",
    });
  });

  it("строка треда показывает первый MR и +N", () => {
    sdk.badges = {
      thr_1: { outcome: "available", mergeRequest: STOREFRONT, others: 1 },
      thr_2: { outcome: "absent" },
    };
    sdk.rows = { env_2: { outcome: "available", mergeRequest: API } };
    const { container } = render(
      <>
        <MergeRequestRowMetadata
          thread={thread("thr_1", "env_personal")}
          data={{ environments: sdk.rows, threads: sdk.badges }}
        />
        <MergeRequestRowMetadata
          thread={thread("thr_2", "env_2")}
          data={{ environments: sdk.rows, threads: sdk.badges }}
        />
        <MergeRequestRowMetadata
          thread={thread("thr_3", "env_2")}
          data={{ environments: sdk.rows, threads: sdk.badges }}
        />
      </>,
    );
    const badges = container.querySelectorAll("[data-merge-request-badge]");
    expect([...badges].map((badge) => badge.textContent)).toEqual([
      "!482+1",
      "!91",
    ]);
    expect(
      screen.getByRole("img", {
        name: "Merge request !482, open, pipeline running, and 1 more",
      }),
    ).toBeTruthy();
  });
});

describe("строка MR во вкладке Info", () => {
  it("показывает номер, состояние, шаг и наблюдение", () => {
    sdk.entries = { thr_1: [entry(FAILED)] };
    sdk.watches = {
      [FAILED.key]: { watching: true, threadId: "thr_1", updatedAt: null },
    };
    render(
      <MergeRequestInfoRow
        threadId="thr_1"
        projectId="proj_1"
        environment={{ id: "env_1" }}
      />,
    );
    expect(screen.getByText("Merge request")).toBeTruthy();
    const open = screen.getByRole("button", {
      name: "Merge request !482: Open · Pipeline failed. Open in MR dashboard",
    });
    expect(open.textContent).toBe("!482Open·Pipeline failed");
    expect(screen.getByText("Watching")).toBeTruthy();
  });

  it("исчезает, когда у ветки нет MR", () => {
    sdk.entries = { thr_1: [] };
    const { container } = render(
      <MergeRequestInfoRow
        threadId="thr_1"
        projectId="proj_1"
        environment={{ id: "env_1" }}
      />,
    );
    expect(container.innerHTML).toBe("");
  });
});
