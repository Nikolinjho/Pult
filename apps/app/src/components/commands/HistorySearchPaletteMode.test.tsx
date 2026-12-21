// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { createDeferredPromise } from "@pult/test-helpers";
import { historySearchQueryKey } from "@/hooks/queries/query-keys";
import {
  historyAgentFilterAtom,
  historyProjectFilterAtom,
  historyTimeRangeAtom,
} from "@/lib/command-palette/palette-preferences";
import { LanguageContext } from "@/lib/i18n";
import { sdk } from "@/lib/sdk";
import { MemoryRouter } from "react-router-dom";
import { createStore, Provider } from "jotai";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ThreadSemanticIndexStatusResponse,
  ThreadSemanticSearchResponse,
  ThreadSemanticSearchResult,
} from "@pult/server-contract";
import { HistorySearchPaletteMode } from "./HistorySearchPaletteMode";

const state = vi.hoisted(() => ({
  search: undefined as ThreadSemanticSearchResponse | undefined,
  index: undefined as ThreadSemanticIndexStatusResponse | undefined,
}));
const navigateMock = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/queries/history-search-queries", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/hooks/queries/history-search-queries")
  >()),
  useHistorySearchIndex: () => ({ data: state.index }),
}));

vi.mock("@/hooks/queries/sidebar-navigation-query", () => ({
  useSidebarNavigation: () => ({
    data: {
      projects: [{ id: "proj_shop", name: "storefront", threads: [] }],
      personalProject: { id: "proj_personal", name: "Personal", threads: [] },
    },
  }),
}));

vi.mock("@/hooks/queries/system-queries", () => ({
  useSystemProviders: () => ({
    data: [{ id: "agent-one", displayName: "Agent One" }],
  }),
}));

vi.mock("@/components/ui/app-route-anchor", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/components/ui/app-route-anchor")
  >()),
  useRouteNavigate: () => navigateMock,
}));

function result(
  overrides: Partial<ThreadSemanticSearchResult> & { id: string; title: string },
): ThreadSemanticSearchResult {
  const { id, title, ...rest } = overrides;
  return {
    thread: {
      id,
      title,
      titleFallback: null,
      projectId: "proj_shop",
      providerId: "agent-one",
      archivedAt: null,
      updatedAt: Date.now(),
    } as ThreadSemanticSearchResult["thread"],
    sourceKind: "assistant_message",
    sourceSeq: 42,
    messageAt: Date.now() - 2 * 86_400_000,
    snippet: {
      text: "switched the topbar to position sticky",
      highlightRanges: [{ start: 32, end: 38 }],
    },
    score: 0.91,
    semanticScore: 0.95,
    keywordMatch: true,
    ...rest,
  };
}

function renderMode(query = "pinned header", language: "en" | "ru" = "en") {
  const onExit = vi.fn();
  const runAfterClose = vi.fn((run: () => void) => run());
  const store = createStore();
  const client = new QueryClient();
  if (state.search) {
    client.setQueryData(
      historySearchQueryKey({
        query,
        projectIds: null,
        providerIds: null,
        since: null,
        includeArchived: true,
      }),
      state.search,
    );
  }
  function Mode() {
    const [value, setValue] = useState(query);
    return (
      <HistorySearchPaletteMode
        query={value}
        onQueryChange={setValue}
        onExit={onExit}
        runAfterClose={runAfterClose}
      />
    );
  }
  render(
    <QueryClientProvider client={client}>
      <Provider store={store}>
        <MemoryRouter>
          <LanguageContext.Provider value={language}>
            <Mode />
          </LanguageContext.Provider>
        </MemoryRouter>
      </Provider>
    </QueryClientProvider>,
  );
  return { onExit, runAfterClose, store };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
  state.search = undefined;
  state.index = undefined;
  navigateMock.mockReset();
});

describe("режим палитры «Search history»", () => {
  it("показывает результаты с процентом совпадения, проектом, агентом и сниппетом", () => {
    state.search = {
      semantic: { kind: "ready", serviceName: "Vectors" },
      results: [
        result({ id: "thr_a", title: "Sticky header on scroll" }),
        result({ id: "thr_b", title: "Catalog topbar", score: 0.84 }),
      ],
      stats: { scannedChunks: 10, scanCapped: false, durationMs: 2 },
    };
    renderMode();

    const rows = screen.getAllByRole("option");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("Sticky header on scroll");
    expect(rows[0]?.textContent).toContain("91% match");
    expect(rows[0]?.textContent).toContain("storefront · 2d ago · Agent One");
    expect(rows[0]?.querySelector("mark")?.textContent).toBe("sticky");
    expect(rows[0]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("By meaning · Vectors")).toBeTruthy();
  });

  it("показывает дату сообщения, а для заголовка — дату обновления треда", () => {
    const message = new Date(2024, 11, 31, 23, 55);
    const updated = new Date(2025, 0, 1, 0, 5);
    const title = result({
      id: "thr_b",
      title: "Catalog",
      sourceKind: "title",
      messageAt: null,
      sourceSeq: null,
    });
    title.thread.updatedAt = updated.getTime();
    state.search = {
      semantic: { kind: "ready", serviceName: "Vectors" },
      results: [
        result({ id: "thr_a", title: "Layout", messageAt: message.getTime() }),
        title,
      ],
      stats: { scannedChunks: 1, scanCapped: false, durationMs: 1 },
    };
    renderMode();

    const dates = screen
      .getAllByRole("option")
      .map((row) => row.querySelector("time"));
    expect(dates.map((date) => date?.textContent)).toEqual([
      "12/31/2024",
      "01/01/2025",
    ]);
    expect(dates.map((date) => date?.dateTime)).toEqual([
      message.toISOString(),
      updated.toISOString(),
    ]);
  });

  it("по Enter открывает тред на найденном сообщении, стрелки двигают выбор", () => {
    state.search = {
      semantic: { kind: "ready", serviceName: "Vectors" },
      results: [
        result({ id: "thr_a", title: "First" }),
        result({ id: "thr_b", title: "Second", sourceSeq: 7 }),
      ],
      stats: { scannedChunks: 2, scanCapped: false, durationMs: 1 },
    };
    renderMode();
    const input = screen.getByRole("combobox", { name: "Search history" });

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(navigateMock).toHaveBeenCalledWith(
      "/projects/proj_shop/threads/thr_b",
      { state: { searchMessageSeq: 7, searchThreadId: "thr_b" } },
    );
  });

  it("без сервиса эмбеддингов объясняет, что ищет по словам, и ведёт в настройки", () => {
    state.search = {
      semantic: { kind: "unavailable", message: "No AI service can embed text" },
      results: [result({ id: "thr_a", title: "Keyword hit", semanticScore: null })],
      stats: { scannedChunks: 0, scanCapped: false, durationMs: 1 },
    };
    renderMode();

    expect(
      screen.getByText(
        "Showing keyword matches. Search by meaning needs an embedding service.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("By keywords")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Set up" }));
    expect(navigateMock).toHaveBeenCalledWith("/settings/ai-services");
  });

  it("показывает прогресс индексации, пока история не проиндексирована", () => {
    state.index = {
      semantic: { kind: "ready", serviceName: "Vectors" },
      lastError: null,
      lastIndexedAt: 1,
      totalMessages: 2_000,
      indexedMessages: 500,
      projects: [],
    };
    renderMode("");

    expect(
      screen.getByText(/Indexing history: 500 of 2,000 messages/u),
    ).toBeTruthy();
    expect(
      screen.getByText("Describe a change, a bug, or a decision to find the thread"),
    ).toBeTruthy();
  });

  it.each([
    ["запрос", "en"],
    ["проект", "ru"],
    ["агент", "en"],
    ["период", "ru"],
  ] as const)(
    "блокирует старую выдачу до ответа, если изменился %s (%s)",
    async (change, language) => {
      vi.useFakeTimers();
      const next = createDeferredPromise<ThreadSemanticSearchResponse>();
      const search = vi
        .spyOn(sdk.threads, "experimental_semanticSearch")
        .mockReturnValue(next.promise);
      state.search = {
        semantic: { kind: "ready", serviceName: "Vectors" },
        results: [
          result({ id: "thr_a", title: "First" }),
          result({ id: "thr_b", title: "Second" }),
        ],
        stats: { scannedChunks: 2, scanCapped: false, durationMs: 1 },
      };
      const { store, runAfterClose } = renderMode("header", language);
      const input = screen.getByRole("combobox", {
        name: language === "ru" ? "Поиск по истории" : "Search history",
      });
      fireEvent.keyDown(input, { key: "ArrowDown" });
      const stale = screen.getByRole("option", { selected: true });
      expect(stale.textContent).toContain("Second");
      if (change === "запрос") {
        fireEvent.change(input, { target: { value: "footer" } });
      } else {
        act(() => {
          if (change === "проект")
            store.set(historyProjectFilterAtom, ["proj_shop"]);
          if (change === "агент")
            store.set(historyAgentFilterAtom, ["agent-one"]);
          if (change === "период") store.set(historyTimeRangeAtom, "week");
        });
      }

      function expectPending() {
        fireEvent.keyDown(input, { key: "Enter" });
        fireEvent.click(stale);
        expect(runAfterClose).not.toHaveBeenCalled();
        expect(screen.queryByRole("option")).toBeNull();
        expect(input.hasAttribute("aria-activedescendant")).toBe(false);
        expect(document.activeElement).toBe(input);
        expect(
          screen.getByText(
            language === "ru" ? "Ищем в истории…" : "Searching history",
          ),
        ).toBeTruthy();
      }

      expectPending();
      expect(search).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(search).toHaveBeenCalledTimes(1);
      expectPending();
      await act(async () => {
        next.resolve({
          semantic: { kind: "ready", serviceName: "Vectors" },
          results: [
            result({ id: "thr_c", title: "Current" }),
            result({ id: "thr_d", title: "Another" }),
          ],
          stats: { scannedChunks: 2, scanCapped: false, durationMs: 1 },
        });
        await vi.advanceTimersByTimeAsync(1);
      });
      const current = screen.getByRole("option", { selected: true });
      expect(current.textContent).toContain("Current");
      if (language === "en") fireEvent.keyDown(input, { key: "Enter" });
      else fireEvent.click(current);
      expect(navigateMock).toHaveBeenCalledTimes(1);
      expect(navigateMock).toHaveBeenCalledWith(
        "/projects/proj_shop/threads/thr_c",
        { state: { searchMessageSeq: 42, searchThreadId: "thr_c" } },
      );
    },
  );

  it("Escape и Backspace в пустом поле возвращают к командам", () => {
    const first = renderMode("");
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Backspace" });
    expect(first.onExit).toHaveBeenCalledTimes(1);
    cleanup();
    state.search = {
      semantic: { kind: "ready", serviceName: "Vectors" },
      results: [],
      stats: { scannedChunks: 0, scanCapped: false, durationMs: 1 },
    };
    const second = renderMode("header");
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(second.onExit).toHaveBeenCalledTimes(1);
  });
});
