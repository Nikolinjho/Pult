// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { makeThreadListEntry } from "@pult/test-helpers/domain-fixtures";
import { sidebarNavigationQueryKey } from "@/hooks/queries/query-keys";
import { LanguageContext } from "@/lib/i18n";
import { sdk } from "@/lib/sdk";
import {
  makeProjectWithThreadsResponse,
  makeSidebarBootstrapResponse,
} from "@/test/fixtures/projects";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import { ArchivedThreadsSettingsSection } from "./ArchivedThreadsSettingsSection";

vi.mock("@/lib/sdk", () => ({
  sdk: { threads: { list: vi.fn(), search: vi.fn() } },
}));
vi.mock("@/lib/ws", () => ({
  wsManager: { subscribe: vi.fn(), unsubscribe: vi.fn() },
}));
const restore = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/mutations/thread-state-mutations", () => ({
  useUnarchiveThread: () => ({ mutate: restore, isPending: false }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const root = makeThreadListEntry({
  id: "spruce",
  title: "Spruce",
  projectId: "grove",
  archivedAt: 1,
});
const child = makeThreadListEntry({
  id: "pine",
  title: "Pine",
  parentThreadId: root.id,
  projectId: "hill",
  archivedAt: 2,
});
const leaf = makeThreadListEntry({
  id: "fir",
  title: "Fir",
  parentThreadId: child.id,
  projectId: "hill",
  archivedAt: 3,
});

function renderArchive(language: "ru" | "en") {
  const { queryClient, wrapper } = createQueryClientTestHarness();
  queryClient.setQueryData(
    sidebarNavigationQueryKey(),
    makeSidebarBootstrapResponse({
      projects: [
        makeProjectWithThreadsResponse({ id: "grove", name: "Grove" }),
        makeProjectWithThreadsResponse({ id: "hill", name: "Hill" }),
      ],
    }),
  );
  vi.mocked(sdk.threads.list).mockResolvedValue([leaf, child, root]);
  render(
    <LanguageContext.Provider value={language}>
      <MemoryRouter>
        <ArchivedThreadsSettingsSection />
      </MemoryRouter>
    </LanguageContext.Provider>,
    { wrapper },
  );
}

it("собирает ветку из разных проектов и восстанавливает только выбранный тред", async () => {
  renderArchive("ru");
  const tree = within(await screen.findByRole("tree", { name: "Grove" }));
  const parent = tree.getByRole("treeitem", { name: "Spruce" });
  expect(screen.getAllByRole("treeitem")).toHaveLength(1);
  expect(parent.getAttribute("aria-expanded")).toBe("false");
  fireEvent.keyDown(parent, { key: "ArrowRight" });
  const nested = tree.getByRole("treeitem", { name: "Pine" });
  expect(nested.getAttribute("aria-level")).toBe("2");
  fireEvent.keyDown(nested, { key: "ArrowRight" });
  const last = tree.getByRole("treeitem", { name: "Fir" });
  expect(last.getAttribute("aria-level")).toBe("3");
  fireEvent.click(
    within(last).getByRole("button", { name: "Вернуть тред из архива" }),
  );
  expect(restore).toHaveBeenCalledExactlyOnceWith({ id: leaf.id });
  expect(nested.getAttribute("aria-expanded")).toBe("true");
  fireEvent.keyDown(parent, { key: "ArrowLeft" });
  expect(screen.getAllByRole("treeitem")).toHaveLength(1);
});

it("показывает найденного потомка, даже если его родитель не попал в результаты", async () => {
  renderArchive("en");
  await screen.findByRole("treeitem", { name: "Spruce" });
  vi.mocked(sdk.threads.search).mockResolvedValue({
    active: { total: 0, totalCapped: false, results: [] },
    archived: {
      total: 1,
      totalCapped: false,
      results: [{ thread: leaf, matches: [] }],
    },
  });
  fireEvent.change(
    screen.getByRole("textbox", { name: "Search archived threads" }),
    {
      target: { value: "Fir" },
    },
  );
  const tree = within(await screen.findByRole("tree", { name: "Hill" }));
  expect(
    tree.getByRole("link", { name: /Fir/ }).getAttribute("href"),
  ).toContain(leaf.id);
  expect(screen.getAllByRole("treeitem")).toHaveLength(1);
});
