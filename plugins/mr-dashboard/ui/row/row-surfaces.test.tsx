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
import type { EnvironmentMergeRequest, WatchState } from "../../contract";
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

const sdk = vi.hoisted(() => ({
  rows: {} as Record<string, EnvironmentMergeRequest>,
  watches: {} as Record<string, WatchState>,
  showOnThreadRows: true as boolean | undefined,
  keyedCalls: [] as { method: string; keys: readonly string[] }[],
  setWatch: vi.fn(async (input: unknown) => input),
  toPluginPanel: vi.fn(),
  contextKind: "banner" as "banner" | "card",
}));

vi.mock("@pult/plugin-sdk/app", () => ({
  experimental_useRpcKeyedQuery: ({
    method,
    keys,
  }: {
    method: string;
    keys: readonly string[];
  }) => {
    sdk.keyedCalls.push({ method, keys });
    const source: Record<string, unknown> =
      method === "watchStates" ? sdk.watches : sdk.rows;
    return {
      data: Object.fromEntries(
        keys.flatMap((key) => (key in source ? [[key, source[key]]] : [])),
      ),
      error: null,
      refetch: async () => {},
    };
  },
  experimental_useRpcQuery: () => ({
    data:
      sdk.showOnThreadRows === undefined
        ? undefined
        : { display: { showOnThreadRows: sdk.showOnThreadRows } },
  }),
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
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const FAILED = mergeRequestFixture({
  pipeline: {
    id: 900,
    status: "failed",
    webUrl: "https://gitlab.example.com/shop/storefront/-/pipelines/900",
  },
  attention: ["pipeline_failed"],
});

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
        data={sdk.rows}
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
          data={sdk.rows}
        />
        <MergeRequestRowMetadata
          thread={thread("thr_3", null)}
          data={sdk.rows}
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
    expect(sdk.keyedCalls.at(-1)).toEqual({
      method: "environmentMergeRequests",
      keys: ["env_1", "env_4"],
    });
  });

  it("не запрашивает и не показывает MR, когда настройка выключена", () => {
    sdk.showOnThreadRows = false;
    sdk.rows = { env_1: { outcome: "available", mergeRequest: FAILED } };
    const { result } = renderHook(() =>
      useMergeRequestRows({ threads: [thread("thr_1", "env_1")] }),
    );
    expect(sdk.keyedCalls.at(-1)?.keys).toEqual([]);
    expect(result.current).toEqual({});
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
    sdk.rows = { env_1: { outcome: "available", mergeRequest: FAILED } };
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
    sdk.rows = { env_1: { outcome: "absent" } };
    expect(
      renderHook(() => useMergeRequestSegmentVisible(input)).result.current,
    ).toBe(false);
  });

  it("показывает статус и открывает MR в дашборде", () => {
    sdk.rows = { env_1: { outcome: "available", mergeRequest: FAILED } };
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
    sdk.rows = { env_1: { outcome: "available", mergeRequest: FAILED } };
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
    sdk.rows = { env_1: { outcome: "available", mergeRequest: FAILED } };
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
    sdk.rows = { env_1: { outcome: "available", mergeRequest: FAILED } };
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

  it("не предлагает наблюдение за влитым MR", () => {
    const merged = mergeRequestFixture({ state: "merged" });
    sdk.rows = { env_1: { outcome: "available", mergeRequest: merged } };
    sdk.watches = {
      [merged.key]: { watching: false, threadId: null, updatedAt: null },
    };
    const { container } = render(
      <MergeRequestSegmentAction {...segmentProps()} />,
    );
    expect(container.innerHTML).toBe("");
  });
});

describe("строка MR во вкладке Info", () => {
  it("показывает номер, состояние, шаг и наблюдение", () => {
    sdk.rows = { env_1: { outcome: "available", mergeRequest: FAILED } };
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
    sdk.rows = { env_1: { outcome: "absent" } };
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
