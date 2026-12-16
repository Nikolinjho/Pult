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
const parentSelection = vi.hoisted(() => ({
  current: {
    repositoryPath: null as string | null,
    mergeRequestKey: null as string | null,
    view: "local" as "local" | "merge_request",
  },
}));

vi.mock("@/lib/plugin-thread-diff-selection", () => ({
  selectPluginThreadDiff,
  usePluginThreadDiffSelection: () => parentSelection.current,
}));

vi.mock("@/hooks/queries/sidebar-navigation-query", () => ({
  useProjectDisplayName: (projectId: string | undefined) =>
    projectId === "prj_atlas"
      ? "Atlas"
      : projectId === "prj_orbit"
        ? "Orbit"
        : undefined,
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
  parentSelection.current = {
    repositoryPath: null,
    mergeRequestKey: null,
    view: "local",
  };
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
    expect(screen.queryByRole("button", { name: /Orbit/ })).toBeNull();
    expect(screen.queryByText("Orbit · main")).toBeNull();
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

  it("по клику сохраняет выбранный у родителя вид диффа", () => {
    parentSelection.current = {
      repositoryPath: "/work/orbit",
      mergeRequestKey: "mr-7",
      view: "merge_request",
    };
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
    fireEvent.click(
      screen.getByRole("button", { name: "Atlas · feature/notes" }),
    );
    expect(selectPluginThreadDiff).toHaveBeenCalledWith("thr_parent", {
      repositoryPath: "/work/atlas-notes",
      mergeRequestKey: null,
      view: "merge_request",
    });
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

  it("показывает подпись текстом, если есть признак git, но нет пути окружения", () => {
    renderSection(
      makeThreadListEntry({
        id: "thr_child",
        title: "Fix notes",
        projectId: "prj_atlas",
        environmentId: "env_child",
        environmentBranchName: "feature/notes",
        environmentPath: null,
        environmentIsWorktree: true,
      }),
    );
    expect(screen.getByText("Atlas · feature/notes")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Atlas/ })).toBeNull();
  });

  it("показывает только проект, если у окружения нет ветки и имени", () => {
    renderSection(
      makeThreadListEntry({
        id: "thr_child",
        title: "Fix notes",
        projectId: "prj_atlas",
        environmentId: "env_child",
        environmentBranchName: null,
        environmentName: null,
        environmentPath: null,
        environmentIsWorktree: null,
      }),
    );
    expect(screen.getByText("Atlas")).toBeTruthy();
  });

  it("показывает подпись при том же проекте и другом окружении", () => {
    renderSection(
      makeThreadListEntry({
        id: "thr_child",
        title: "Fix notes",
        projectId: parent.projectId,
        environmentId: "env_child",
        environmentBranchName: "feature/notes",
        environmentPath: "/work/orbit-notes",
        environmentIsWorktree: true,
      }),
    );
    expect(
      screen.getByRole("button", { name: "Orbit · feature/notes" }),
    ).toBeTruthy();
  });

  it("показывает подпись при том же окружении и другом проекте", () => {
    renderSection(
      makeThreadListEntry({
        id: "thr_child",
        title: "Fix notes",
        projectId: "prj_atlas",
        environmentId: parent.environmentId,
        environmentBranchName: "main",
        environmentPath: null,
        environmentIsWorktree: null,
      }),
    );
    expect(screen.getByText("Atlas · main")).toBeTruthy();
  });

  it("показывает имя папки окружения, если проект не загружен и нет ветки", () => {
    renderSection(
      makeThreadListEntry({
        id: "thr_child",
        title: "Fix notes",
        projectId: "prj_unknown",
        environmentId: "env_child",
        environmentBranchName: null,
        environmentName: null,
        environmentPath: "/work/scratch-dir",
        environmentIsWorktree: null,
      }),
    );
    expect(screen.getByText("scratch-dir")).toBeTruthy();
  });
});
