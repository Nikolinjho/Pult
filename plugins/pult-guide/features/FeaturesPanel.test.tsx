// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeaturesPanel } from "./FeaturesPanel";
import type { FeatureCatalog } from "./model";
import { FeaturesSidebar } from "./FeaturesSidebar";
import { resetFeatureStoresForTest } from "./store";
import { useFeaturesBadge } from "./watchers";

const host = vi.hoisted(() => ({
  features: [] as unknown[],
  preferences: {} as Record<string, unknown>,
  paletteActions: {} as Record<string, { title: string; run: () => void }>,
  setExplored: vi.fn(async (_input: { id: string; explored: boolean }) => ({})),
  toPluginPanel: vi.fn(),
}));

vi.mock("@pult/plugin-sdk/app", () => ({
  experimental_Icon: ({ name }: { name: string }) => <span data-icon={name} />,
  experimental_usePaletteAction: (id: string | null) => {
    if (id === null) return null;
    const action = host.paletteActions[id];
    return action === undefined ? null : { id, ...action };
  },
  experimental_useUiPreference: (key: string) => host.preferences[key],
  useSdk: () => ({
    system: {
      experimental_features: {
        list: async () => ({
          features: host.features,
          sections: ["Threads", "Code review", "Access"],
          lastOpenedAt: null,
        }),
        setExplored: host.setExplored,
      },
    },
  }),
  usePultNavigate: () => ({ toPluginPanel: host.toPluginPanel }),
}));

type FeatureCatalogEntry = FeatureCatalog["features"][number];

function entry(
  overrides: Partial<FeatureCatalogEntry> & { id: string },
): FeatureCatalogEntry {
  return {
    pluginId: "acme",
    section: "Threads",
    title: overrides.id,
    description: "Does a thing.",
    where: "Sidebar",
    cli: null,
    show: null,
    exploredOn: null,
    since: "2026-01-01",
    explored: false,
    isNew: false,
    ...overrides,
  };
}

beforeEach(() => {
  resetFeatureStoresForTest();
  host.features = [
    entry({
      id: "acme/board",
      title: "Board",
      section: "Code review",
      description: "Merge requests in one place.",
      where: "Navigation → Board",
      cli: "pult board list",
      show: "plugin-page:acme/board",
      since: "2026-12-05",
    }),
    entry({
      id: "acme/snooze",
      title: "Snooze",
      description: "Hide a thread until later.",
      where: "Thread menu → Snooze",
      since: "2026-11-01",
    }),
    entry({
      id: "acme/remote",
      title: "Remote access",
      section: "Access",
      where: "Settings → Remote access",
      show: "settings:remote-access",
      since: "2026-12-10",
    }),
  ];
  host.preferences = {
    "features.explored": ["acme/snooze"],
    "features.lastOpenedAt": "2026-12-01T00:00:00Z",
    "features.showBadge": true,
  };
  host.paletteActions = {};
  host.setExplored.mockClear();
  host.toPluginPanel.mockClear();
});

afterEach(cleanup);

async function renderPanel(subPath = "") {
  render(<FeaturesPanel subPath={subPath} />);
  await screen.findByText("Board");
}

function rowOf(title: string): HTMLElement {
  const row = screen.getByText(title).closest<HTMLElement>("[role=listitem]");
  if (row === null) throw new Error(`no row for ${title}`);
  return row;
}

describe("панель What's in Pult", () => {
  it("группирует фичи по разделам и показывает New и место", async () => {
    await renderPanel();
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual(["Threads· 1", "Code review· 1", "Access· 1"]);
    expect(within(rowOf("Board")).getByText("New")).toBeTruthy();
    expect(within(rowOf("Snooze")).queryByText("New")).toBeNull();
    expect(screen.getByRole("tab", { name: "New 2" })).toBeTruthy();
  });

  it("ограничивает список разделом из пути панели", async () => {
    render(<FeaturesPanel subPath="Access" />);
    await screen.findByText("Remote access");
    expect(screen.queryByText("Board")).toBeNull();
  });

  it("ищет по описанию и показывает пустое состояние", async () => {
    await renderPanel();
    const search = screen.getByRole("textbox", { name: "Search features" });
    fireEvent.change(search, { target: { value: "until later" } });
    expect(screen.queryByText("Board")).toBeNull();
    expect(screen.getByText("Snooze")).toBeTruthy();
    fireEvent.change(search, { target: { value: "nothing like this" } });
    expect(screen.getByText("No features match your search.")).toBeTruthy();
  });

  it("разворачивает фичу: место, CLI и Show me только при доступном действии", async () => {
    const run = vi.fn();
    host.paletteActions["plugin-page:acme/board"] = { title: "Board", run };
    await renderPanel();
    fireEvent.click(rowOf("Board"));
    const board = rowOf("Board");
    expect(within(board).getByText("pult board list")).toBeTruthy();
    expect(within(board).getByText("Navigation → Board")).toBeTruthy();
    fireEvent.click(within(board).getByRole("button", { name: "Show me" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(host.setExplored).toHaveBeenCalledWith({
      id: "acme/board",
      explored: true,
    });

    fireEvent.click(rowOf("Remote access"));
    expect(
      within(rowOf("Remote access")).queryByRole("button", { name: "Show me" }),
    ).toBeNull();
  });

  it("переключает explored галочкой и кнопкой, сразу обновляя строку", async () => {
    await renderPanel();
    const check = within(rowOf("Snooze")).getByRole("button", {
      name: "Mark Snooze not explored",
    });
    fireEvent.click(check);
    expect(host.setExplored).toHaveBeenLastCalledWith({
      id: "acme/snooze",
      explored: false,
    });
    expect(
      within(rowOf("Snooze")).getByRole("button", {
        name: "Mark Snooze explored",
      }),
    ).toBeTruthy();
    fireEvent.click(rowOf("Board"));
    fireEvent.click(
      within(rowOf("Board")).getByRole("button", { name: "Mark explored" }),
    );
    expect(host.setExplored).toHaveBeenLastCalledWith({
      id: "acme/board",
      explored: true,
    });
  });

  it("откатывает отметку, если сервер её не принял", async () => {
    host.setExplored.mockRejectedValueOnce(new Error("offline"));
    await renderPanel();
    fireEvent.click(
      within(rowOf("Board")).getByRole("button", {
        name: "Mark Board explored",
      }),
    );
    await waitFor(() =>
      expect(
        within(rowOf("Board")).getByRole("button", {
          name: "Mark Board explored",
        }),
      ).toBeTruthy(),
    );
  });

  it("фильтр Not explored прячет отмеченные фичи", async () => {
    await renderPanel();
    const tab = screen.getByRole("tab", { name: "Not explored" });
    act(() => {
      fireEvent.mouseDown(tab);
      fireEvent.click(tab);
    });
    await waitFor(() => expect(screen.queryByText("Snooze")).toBeNull());
    expect(screen.getByText("Board")).toBeTruthy();
  });
});

describe("боковая колонка", () => {
  it("показывает прогресс и переходит в раздел", async () => {
    render(<FeaturesSidebar subPath="" />);
    await screen.findByText("Explored 1 of 3");
    fireEvent.click(screen.getByRole("button", { name: /Access/ }));
    expect(host.toPluginPanel).toHaveBeenCalledWith("features", {
      subPath: "Access",
      replace: true,
    });
  });
});

function BadgeProbe() {
  const badge = useFeaturesBadge();
  return (
    <output data-testid="badge" aria-label={badge?.label}>
      {badge === null ? "none" : badge.count}
    </output>
  );
}

describe("бейдж в навигации", () => {
  it("обновляет подпись счётчика при смене языка", async () => {
    const view = render(<BadgeProbe />);
    await screen.findByLabelText("2 new features to explore");
    host.preferences["appearance.language"] = "ru";
    view.rerender(<BadgeProbe />);
    expect(screen.getByLabelText("2 новые функции").textContent).toBe("2");
  });

  it("считает новые неисследованные фичи и скрывается настройкой", async () => {
    render(<BadgeProbe />);
    await waitFor(() =>
      expect(screen.getByTestId("badge").textContent).toBe("2"),
    );
    cleanup();
    host.preferences["features.showBadge"] = false;
    render(<BadgeProbe />);
    expect(screen.getByTestId("badge").textContent).toBe("none");
  });
});
