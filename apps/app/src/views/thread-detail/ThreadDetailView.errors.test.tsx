// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "jotai";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { PultHttpError } from "@pult/sdk/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RouteNavigationProvider } from "@/components/ui/app-route-anchor";
import { LanguageContext } from "@/lib/i18n";
import { getRootComposeRoutePath } from "@/lib/route-paths";
import { DefaultPaneContextProvider } from "./PaneContext";
import { ThreadDetailView } from "./ThreadDetailView";

const load = vi.hoisted(() => ({
  error: null as unknown,
  refetchBootstrap: vi.fn(),
  refetchThread: vi.fn(),
}));

vi.mock("./useThreadDetailThread", () => ({
  useThreadDetailThread: () => ({
    hasThreadDetailBootstrapSettled: true,
    threadDetailBootstrapQuery: {
      isFetching: false,
      refetch: load.refetchBootstrap,
    },
    threadQuery: {
      data: undefined,
      isFetching: false,
      isLoadingError: true,
      error: load.error,
      refetch: load.refetchThread,
    },
    unreadDividerState: { ready: false, anchor: null },
  }),
}));
vi.mock("@/hooks/useServerConnectionState", () => ({
  useServerConnectionState: () => "connected",
}));

function renderThread(language: "en" | "ru" = "en") {
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: (
          <RouteNavigationProvider>
            <DefaultPaneContextProvider
              paneId="main"
              onRequestClose={null}
              navigateInPane={() => {}}
            >
              <ThreadDetailView
                surface="pane"
                projectId="proj_missing"
                threadId="thr_missing"
                timelineEnabled={false}
              />
            </DefaultPaneContextProvider>
          </RouteNavigationProvider>
        ),
      },
    ],
    { initialEntries: ["/start"] },
  );
  render(
    <LanguageContext.Provider value={language}>
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <Provider>
          <RouterProvider router={router} />
        </Provider>
      </QueryClientProvider>
    </LanguageContext.Provider>,
  );
  return router;
}

function notFoundError() {
  return new PultHttpError({
    status: 404,
    code: "thread_not_found",
    message: "Thread not found",
  } as ConstructorParameters<typeof PultHttpError>[0]);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("экран ошибки треда", () => {
  it("на 404 предлагает только новый тред", () => {
    load.error = notFoundError();
    const router = renderThread();

    expect(screen.getByRole("alert").textContent).toContain("Thread not found");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New thread" }));
    expect(router.state.location.pathname).toBe(getRootComposeRoutePath());
  });

  it("при сбое сети показывает причину и повторяет загрузку", () => {
    load.error = new TypeError("Failed to fetch");
    renderThread();

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Failed to load thread.");
    expect(alert.textContent).toContain("Failed to fetch");
    expect(screen.getByRole("button", { name: "New thread" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(load.refetchBootstrap).toHaveBeenCalledOnce();
    expect(load.refetchThread).toHaveBeenCalledOnce();
  });

  it("переводит тексты и кнопки", () => {
    load.error = new TypeError("Failed to fetch");
    renderThread("ru");

    expect(screen.getByRole("alert").textContent).toContain(
      "Не удалось загрузить тред.",
    );
    expect(screen.getByRole("button", { name: "Повторить" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Новый тред" })).toBeTruthy();
  });
});
