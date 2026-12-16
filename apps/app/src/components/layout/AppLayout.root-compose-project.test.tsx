// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render as renderReact,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompactViewportOverrideProvider } from "@pult/shared-ui/hooks/use-compact-viewport";
import { Sidebar } from "@/components/ui/sidebar";
import { AppLayout } from "./AppLayout";

import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";

function render(ui: ReactNode) {
  return renderReact(ui, { wrapper: createQueryClientTestHarness().wrapper });
}

const ROOT_COMPOSE_PROJECT_ID_STORAGE_KEY = "pult.root-compose.project-id";

const mockUseThread = vi.hoisted(() => vi.fn());
const mockUseThreadDetailBootstrap = vi.hoisted(() => vi.fn());
const commandHandlers = vi.hoisted(() => new Map<string, () => boolean>());

vi.mock("@/components/commands/AppCommandProvider", () => ({
  useIndexedAppCommandHandlers: () => {},
  useAppCommandHandler: (command: string, handler: () => boolean) => {
    commandHandlers.set(command, handler);
  },
  useAppCommandShortcut: () => null,
  useAppCommandShortcuts: () => new Map(),
  useAppCommandRunner: () => ({
    dispatch: () => false,
    isCommandAvailable: () => false,
  }),
  useIsAppCommandAvailable: () => false,
  useIsAppCommandModifierHeld: () => false,
}));

vi.mock("@/components/sidebar/AppUpdateToastHost", () => ({
  AppUpdateToastHost: () => null,
}));

vi.mock("@/components/sidebar/AppSidebar", () => ({
  AppSidebar: () => <Sidebar data-testid="app-sidebar" />,
}));

vi.mock("@/hooks/queries/system-queries", () => ({
  useUiPreferences: () => ({ data: undefined, isError: false }),
  useSystemConfig: () => ({
    data: {
      experiments: {
        serverMove: false,
        performanceDiagnostics: false,
      },
    },
  }),
}));

vi.mock("@/hooks/useHostDaemon", () => ({
  useHostDaemon: () => ({ hasDaemon: false }),
  useLocalHostDaemonAccess: () => ({ accessState: "unavailable" }),
}));

vi.mock("@/hooks/usePluginSafeModeCommands", () => ({
  usePluginSafeModeCommands: () => undefined,
}));

vi.mock("@/components/project/ProjectActionsProvider", () => ({
  ProjectActionsProvider: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/hooks/mutations/thread-state-mutations", () => ({}));

vi.mock("@/components/thread/ThreadActionsProvider", () => ({
  ThreadActionsProvider: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/components/dialogs/ProjectPathDialog", () => ({
  ProjectPathDialog: () => null,
}));

vi.mock("./AppPageHeader", () => ({
  HEADER_ICON_BUTTON_CLASS: "header-icon-button",
  AppPageHeader: ({
    center,
    actions,
  }: {
    center?: ReactNode;
    actions?: ReactNode;
  }) => (
    <header>
      {center}
      {actions}
    </header>
  ),
}));

vi.mock("@/lib/iframe-drag-guard", () => ({
  IframeDragGuardOverlay: () => null,
}));

vi.mock("@/lib/pult-desktop", () => ({
  BROWSER_SIDEBAR_TRIGGER_INSET_CLASS: "",
  CHROME_ROW_CLASS: "",
  DEFAULT_DESKTOP_WINDOW_STATE: { isFullScreen: false },
  MACOS_CHROME_CONTROL_AXIS_CLASS: "",
  MACOS_CHROME_CONTROL_NO_DRAG_CLASS: "",
  MACOS_TITLE_BAR_CONTROL_AXIS_CLASS: "",
  MACOS_TITLE_BAR_CONTROL_SIZE_CLASS: "",
  MACOS_TITLE_BAR_PINNED_TOGGLE_CLASS: "",
  MACOS_TRAFFIC_LIGHT_RESERVE_OFFSET_CLASS: "",
  MACOS_TRAFFIC_LIGHT_RESERVE_PADDING_CLASS: "",
  MACOS_WINDOW_DRAG_CLASS: "",
  MACOS_WINDOW_NO_DRAG_CLASS: "",
  getPultDesktopInfo: () => null,
  shouldReserveMacosTrafficLights: () => false,
  shouldUseMacosDesktopChrome: () => false,
}));

vi.mock("@/lib/favicon-color-preference", () => ({
  useFaviconBadge: vi.fn(),
}));

vi.mock("@/hooks/useQuickCreateProject", () => ({
  useQuickCreateProjectController: () => ({
    hostId: null,
    hostName: null,
    isCreating: false,
    platform: "darwin",
    projectPathDialog: {
      onOpenChange: vi.fn(),
      target: null,
    },
    submitProjectPath: vi.fn(),
  }),
}));

vi.mock("@/hooks/queries/sidebar-navigation-query", () => ({
  useSidebarNavigation: () => ({
    data: {
      sections: [],
      personalProject: {
        id: "proj_personal",
        kind: "personal",
        name: "Personal",
        sources: [],
        threads: [],
        defaultExecutionOptions: null,
        createdAt: 1,
        updatedAt: 1,
      },
      projects: [
        {
          id: "proj_opened",
          kind: "standard",
          name: "Opened Project",
          sources: [],
          threads: [],
          defaultExecutionOptions: null,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    },
    isError: false,
    isSuccess: true,
  }),
}));

vi.mock("@/hooks/queries/thread-queries", () => ({
  useArchivedThreads: () => ({ data: undefined }),
  didThreadDetailBootstrapRefreshAfterMount: () => true,
  useThread: (...args: unknown[]) => mockUseThread(...args),
  useThreadDetailBootstrap: (...args: unknown[]) =>
    mockUseThreadDetailBootstrap(...args),
  useThreadPendingInteractions: () => ({ data: undefined }),
}));

describe("AppLayout root compose project preference", () => {
  beforeEach(() => {
    window.localStorage.clear();
    commandHandlers.clear();
    mockUseThread.mockReturnValue({
      data: {
        id: "thr_opened",
        projectId: "proj_opened",
        title: "Opened Thread",
        titleFallback: "Opened Thread",
        lastReadAt: 100,
        latestAttentionAt: 100,
      },
    });
    mockUseThreadDetailBootstrap.mockReturnValue({
      isError: false,
      isSuccess: true,
    });
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    commandHandlers.clear();
    vi.clearAllMocks();
  });

  it("тройной клик переключает колонки и возвращает прежнюю ширину без перезагрузки", () => {
    const view = render(
      <MemoryRouter>
        <AppLayout>
          <div data-testid="center" />
          <aside data-workspace-right="split" data-testid="right" />
        </AppLayout>
      </MemoryRouter>,
    );
    const shell = view.getByTestId("app-layout-root");
    const sidebar = view.getByTestId("app-sidebar");
    const savedWidth = sidebar.style.getPropertyValue("--sidebar-width");
    expect(savedWidth).toBe("320px");
    fireEvent.click(sidebar, { detail: 3 });
    expect(shell.dataset.expandedColumn).toBe("left");
    expect(sidebar.style.getPropertyValue("--sidebar-width")).toContain("60vw");
    fireEvent.click(view.getByTestId("center"), { detail: 3 });
    expect(shell.dataset.expandedColumn).toBe("center");
    expect(sidebar.style.getPropertyValue("--sidebar-width")).toBe("240px");
    fireEvent.click(view.getByTestId("right"), { detail: 3 });
    expect(shell.dataset.expandedColumn).toBe("right");
    fireEvent.click(view.getByTestId("right"), { detail: 3 });
    expect(shell.dataset.expandedColumn).toBeUndefined();
    expect(sidebar.style.getPropertyValue("--sidebar-width")).toBe(savedWidth);
  });

  it("не запускает отдельные анимации ширины при быстром расширении и возврате", () => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
    });
    try {
      const view = render(
        <MemoryRouter>
          <AppLayout>
            <div data-testid="center" />
          </AppLayout>
        </MemoryRouter>,
      );
      const shell = view.getByTestId("app-layout-root");
      const center = view.getByTestId("center");
      const nextFrame = () =>
        act(() => {
          vi.advanceTimersToNextFrame();
        });

      fireEvent.click(center, { detail: 2 });
      expect(shell.hasAttribute("data-workspace-resizing")).toBe(false);
      fireEvent.click(center, { detail: 3 });
      expect(shell.hasAttribute("data-workspace-resizing")).toBe(true);
      nextFrame();
      expect(shell.hasAttribute("data-workspace-resizing")).toBe(true);
      fireEvent.click(center, { detail: 3 });
      expect(shell.dataset.expandedColumn).toBeUndefined();
      nextFrame();
      expect(shell.hasAttribute("data-workspace-resizing")).toBe(true);
      nextFrame();
      expect(shell.hasAttribute("data-workspace-resizing")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("не меняет ширину при выделении, работе с контролами и других кликах", () => {
    const view = render(
      <MemoryRouter>
        <AppLayout>
          <div data-testid="content">
            <button type="button">Action</button>
            <input />
            <div data-app-composer="">
              <div data-promptbox-editor-scroll="" />
            </div>
            <div data-app-terminal="" />
            <div data-panel-resize-handle-id="divider" />
            <span>Text</span>
          </div>
        </AppLayout>
      </MemoryRouter>,
    );
    const shell = view.getByTestId("app-layout-root");
    const content = view.getByTestId("content");
    for (const detail of [1, 2, 4]) {
      fireEvent.click(content, { detail });
      expect(shell.dataset.expandedColumn).toBeUndefined();
    }
    fireEvent.click(content, { detail: 3, metaKey: true });
    expect(shell.dataset.expandedColumn).toBeUndefined();
    for (const child of content.querySelectorAll("button,input,div")) {
      fireEvent.click(child, { detail: 3 });
      expect(shell.dataset.expandedColumn).toBeUndefined();
    }
    const text = view.getByText("Text");
    const selection = document.getSelection();
    selection?.selectAllChildren(text);
    Object.defineProperty(selection?.getRangeAt(0), "getClientRects", {
      value: () => [new DOMRect(40, 50, 80, 20)],
    });
    fireEvent.click(text, { detail: 3, clientX: 60, clientY: 62 });
    expect(shell.dataset.expandedColumn).toBeUndefined();
    expect(selection?.toString()).toBe("Text");

    fireEvent.click(content, { detail: 3, clientX: 60, clientY: 500 });
    expect(shell.dataset.expandedColumn).toBe("center");
    expect(selection?.isCollapsed).toBe(true);
  });

  it("не активирует расширение в компактном режиме", () => {
    const view = render(
      <CompactViewportOverrideProvider isCompactViewport>
        <MemoryRouter>
          <AppLayout>
            <div data-testid="center" />
          </AppLayout>
        </MemoryRouter>
      </CompactViewportOverrideProvider>,
    );
    fireEvent.click(view.getByTestId("center"), { detail: 3 });
    expect(
      view.getByTestId("app-layout-root").dataset.expandedColumn,
    ).toBeUndefined();
  });

  it("uses the opened thread project for the new-thread command", async () => {
    window.localStorage.setItem(
      ROOT_COMPOSE_PROJECT_ID_STORAGE_KEY,
      "proj_last_run",
    );

    render(
      <MemoryRouter
        initialEntries={["/projects/proj_opened/threads/thr_opened"]}
      >
        <AppLayout>
          <div>Thread route</div>
        </AppLayout>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(document.title).toBe("Opened Thread");
    });

    act(() => {
      expect(commandHandlers.get("thread.new")?.()).toBe(true);
    });

    await waitFor(() => {
      expect(
        window.localStorage.getItem(ROOT_COMPOSE_PROJECT_ID_STORAGE_KEY),
      ).toBe("proj_opened");
    });
  });

  it("keeps the stored project when the route has no project", () => {
    window.localStorage.setItem(
      ROOT_COMPOSE_PROJECT_ID_STORAGE_KEY,
      "proj_last_run",
    );

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppLayout>
          <div>New thread route</div>
        </AppLayout>
      </MemoryRouter>,
    );

    act(() => {
      expect(commandHandlers.get("thread.new")?.()).toBe(true);
    });

    expect(
      window.localStorage.getItem(ROOT_COMPOSE_PROJECT_ID_STORAGE_KEY),
    ).toBe("proj_last_run");
  });
});
