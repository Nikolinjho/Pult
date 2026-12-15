// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeThreadListEntry } from "@pult/test-helpers/domain-fixtures";
import { createGitDiffFixedPanelTab } from "@/lib/fixed-panel-tabs-state";
import {
  getThreadFixedTabOwnerId,
  UNAVAILABLE_APP_PANEL_CONTROLLER,
} from "@/lib/app-fixed-tab-navigation";
import { AppNavigationHostProvider } from "@/lib/app-navigation-host";
import { RelatedThreadsSection } from "./RelatedThreadsSection";

const selectPluginThreadDiff = vi.hoisted(() => vi.fn());

vi.mock("@/lib/plugin-thread-diff-selection", () => ({
  selectPluginThreadDiff,
}));

vi.mock("@/hooks/queries/sidebar-navigation-query", () => ({
  useProjectDisplayName: (projectId: string | undefined) =>
    projectId === "prj_atlas" ? "Atlas" : "Orbit",
}));

vi.mock("@/components/thread/ThreadListEntryStatusGlyph", () => ({
  ThreadListEntryStatusGlyph: () => null,
}));

const parent = {
  id: "thr_parent",
  projectId: "prj_orbit",
  environmentId: "env_parent",
};

function renderSection(
  child: ReturnType<typeof makeThreadListEntry>,
  openTab = vi.fn(() => true),
) {
  render(
    <MemoryRouter>
      <AppNavigationHostProvider
        capabilities={{
          panel: { ...UNAVAILABLE_APP_PANEL_CONTROLLER, openTab },
        }}
      >
        <RelatedThreadsSection
          label="Child threads"
          threads={[child]}
          parent={parent}
        />
      </AppNavigationHostProvider>
    </MemoryRouter>,
  );
  return { openTab };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RelatedThreadsSection", () => {
  it("показывает проект и ветку ребёнка из другого окружения", () => {
    renderSection(
      makeThreadListEntry({
        id: "thr_child",
        title: "Fix notes",
        projectId: "prj_atlas",
        environmentId: "env_child",
        environmentBranchName: "feature/notes",
        environmentPath: "/work/atlas-notes",
        environmentIsWorktree: true,
      }),
    );
    expect(
      screen.getByRole("button", { name: "Atlas · feature/notes" }),
    ).toBeTruthy();
  });

  it("не показывает подпись ребёнку в окружении родителя", () => {
    renderSection(
      makeThreadListEntry({
        id: "thr_child",
        title: "Fix notes",
        projectId: parent.projectId,
        environmentId: parent.environmentId,
        environmentBranchName: "main",
        environmentPath: "/work/orbit",
        environmentIsWorktree: false,
      }),
    );
    expect(screen.queryByText(/·/)).toBeNull();
  });

  it("по клику выбирает запись ребёнка и открывает Diff", () => {
    const { openTab } = renderSection(
      makeThreadListEntry({
        id: "thr_child",
        title: "Fix notes",
        projectId: "prj_atlas",
        environmentId: "env_child",
        environmentBranchName: "feature/notes",
        environmentPath: "/work/atlas-notes",
        environmentIsWorktree: true,
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Atlas · feature/notes" }),
    );
    const diffTab = createGitDiffFixedPanelTab();
    expect(selectPluginThreadDiff).toHaveBeenCalledWith("thr_parent", {
      repositoryPath: "/work/atlas-notes",
      mergeRequestKey: null,
      view: "local",
    });
    expect(openTab).toHaveBeenCalledWith({
      tab: {
        ownerId: getThreadFixedTabOwnerId(diffTab.pluginId),
        tabId: diffTab.tabId,
      },
      availability: "fixed",
    });
    expect(screen.getByRole("link", { name: /Fix notes/ })).toBeTruthy();
  });

  it("показывает подпись текстом, если у ребёнка нет git-записей", () => {
    renderSection(
      makeThreadListEntry({
        id: "thr_child",
        title: "Fix notes",
        projectId: "prj_atlas",
        environmentId: "env_child",
        environmentName: "scratch",
        environmentBranchName: null,
        environmentPath: "/work/scratch",
        environmentIsWorktree: null,
      }),
    );
    expect(screen.getByText("Atlas · scratch")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Atlas/ })).toBeNull();
  });
});
