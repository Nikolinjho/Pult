// @vitest-environment jsdom

import type { ReactNode } from "react";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  installTestPluginRuntime,
  renderSlot,
} from "@pult/plugin-sdk/testing/app";
import {
  makePluginProject,
  makeSidebarThread,
  sdkResult,
} from "../model/fixtures.js";
import { collectVisibleThreadIds } from "../selection/threadSelection.js";
import { sectionCreateMoveRequestAtom } from "../rows/moveThreadAction.js";
import { toThreadActionTarget } from "../rows/threadActionTarget.js";
import { preferencesReadyAtom } from "../preferences/preferences-sync.js";
import {
  collapsedSidebarSectionIdsAtom,
  collapsedThreadIdsAtom,
  sidebarGroupByReadStatusAtom,
  sidebarManualSectionOrderAtom,
  sidebarOrganizationModeAtom,
} from "../preferences/atoms.js";

installTestPluginRuntime();
const { ProjectList } = await import("./ProjectList.js");
const { resetSidebarDataCacheForTest } =
  await import("../model/use-sidebar-data.js");

afterEach(() => {
  cleanup();
  resetSidebarDataCacheForTest();
});

function Harness({
  children,
  store,
}: {
  children: ReactNode;
  store: ReturnType<typeof createStore>;
}) {
  return (
    <TooltipProvider>
      <Provider store={store}>{children}</Provider>
    </TooltipProvider>
  );
}

function makeSection(id: string, name: string) {
  return { id, name, createdAt: 1, updatedAt: 1 };
}

function renderCustomSections(pinned = false) {
  const store = createStore();
  store.set(preferencesReadyAtom(), true);
  store.set(sidebarOrganizationModeAtom, "chronological");
  const rendered = renderSlot(
    { component: Harness },
    { children: <ProjectList activeThreadId={null} />, store },
    {
      sidebarThreads: {
        threads: [
          makeSidebarThread({
            id: "thr_alpha",
            sectionId: "sec_a",
            pinnedAt: pinned ? 1 : null,
          }),
        ],
        projects: [
          makePluginProject(),
          makePluginProject({
            id: "proj_personal",
            name: "Personal",
            isPersonal: true,
          }),
        ],
        sections: [makeSection("sec_a", "Alpha"), makeSection("sec_b", "Beta")],
      },
      sdk: {
        threads: {
          update: sdkResult({ ok: true }),
          unpin: sdkResult({ ok: true }),
          experimental_listAncestors: ({
            threadIds,
          }: {
            threadIds: readonly string[];
          }) =>
            Promise.resolve({
              threads: threadIds.map((threadId) => ({
                threadId,
                ancestorIds: [],
              })),
            }),
        },
        threadSections: {
          create: sdkResult(makeSection("sec_created", "Gamma")),
        },
      },
    },
  );
  return { ...rendered, store };
}

async function createSectionFrom(actionsLabel: string) {
  fireEvent.pointerDown(
    await screen.findByRole("button", { name: actionsLabel }),
    { button: 0 },
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: "New section" }));
  const input = await screen.findByRole("textbox", { name: "Section name" });
  fireEvent.change(input, { target: { value: "Gamma" } });
  fireEvent.click(screen.getByRole("button", { name: "Create section" }));
}

describe("creating a sidebar section", () => {
  it("pins new threads from the Pinned header", async () => {
    const { inspection } = renderCustomSections(true);
    fireEvent.click(
      await screen.findByRole("button", { name: "New thread in Pinned" }),
    );
    expect(inspection.navigateCalls).toContainEqual({
      method: "toCompose",
      options: {
        focusPrompt: true,
        placement: { sectionId: null, pinned: true },
      },
    });
  });

  it("keeps the composer project when starting a thread in a section", async () => {
    const { inspection } = renderCustomSections();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "New thread in Alpha section",
      }),
    );

    expect(inspection.navigateCalls).toContainEqual({
      method: "toCompose",
      options: {
        placement: { sectionId: "sec_a", pinned: false },
        focusPrompt: true,
      },
    });
  });

  it("shows one divider before the built-in section visibility actions", async () => {
    renderCustomSections();
    fireEvent.pointerDown(
      await screen.findByRole("button", { name: "Idle actions" }),
      { button: 0 },
    );
    const menu = screen
      .getByRole("menuitem", { name: "Hide from list" })
      .closest('[role="menu"]');
    expect(menu?.querySelectorAll('[role="separator"]')).toHaveLength(2);
  });

  it("places the new section directly below the section it was created from", async () => {
    const { store } = renderCustomSections();
    await createSectionFrom("Alpha section actions");
    await waitFor(() =>
      expect(store.get(sidebarManualSectionOrderAtom)).toEqual([
        "pinned",
        "section:sec_a",
        "section:sec_created",
        "section:sec_b",
        "threads",
      ]),
    );
  });

  it("«New section…» из меню перемещения создаёт секцию и переносит в неё выбранные треды", async () => {
    const { store, inspection } = renderCustomSections(true);
    store.set(sectionCreateMoveRequestAtom, {
      threads: [
        toThreadActionTarget(
          makeSidebarThread({
            id: "thr_alpha",
            sectionId: "sec_a",
            pinnedAt: 1,
          }),
        ),
      ],
    });
    const input = await screen.findByRole("textbox", { name: "Section name" });
    fireEvent.change(input, { target: { value: "Gamma" } });
    fireEvent.click(screen.getByRole("button", { name: "Create section" }));
    await waitFor(() =>
      expect(inspection.sdkCalls).toEqual(
        expect.arrayContaining([
          { method: "threads.unpin", args: [{ threadId: "thr_alpha" }] },
          {
            method: "threads.update",
            args: [{ threadId: "thr_alpha", sectionId: "sec_created" }],
          },
        ]),
      ),
    );
    expect(store.get(sectionCreateMoveRequestAtom)).toBeNull();
  });

  it("закрытие диалога сбрасывает запрос на перенос в новую секцию", async () => {
    const { store, inspection } = renderCustomSections();
    store.set(sectionCreateMoveRequestAtom, {
      threads: [toThreadActionTarget(makeSidebarThread({ id: "thr_alpha" }))],
    });
    await screen.findByRole("textbox", { name: "Section name" });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Section name" }), {
      key: "Escape",
    });
    await waitFor(() =>
      expect(store.get(sectionCreateMoveRequestAtom)).toBeNull(),
    );
    expect(
      inspection.sdkCalls.filter((call) => call.method === "threads.update"),
    ).toEqual([]);
  });

  it("places the new section directly below a built-in section", async () => {
    const { store } = renderCustomSections();
    await createSectionFrom("Idle actions");
    await waitFor(() =>
      expect(store.get(sidebarManualSectionOrderAtom)).toEqual([
        "pinned",
        "section:sec_a",
        "section:sec_b",
        "threads",
        "section:sec_created",
      ]),
    );
  });
});

it.each(["chronological", "project", "machine"] as const)(
  "показывает архивные и активные треды в отдельных областях в режиме %s",
  (mode) => {
    const store = createStore();
    store.set(preferencesReadyAtom(), true);
    store.set(sidebarOrganizationModeAtom, mode);
    const { container } = renderSlot(
      { component: Harness },
      { children: <ProjectList activeThreadId={null} />, store },
      {
        sidebarThreads: {
          threads: [
            makeSidebarThread({
              id: "thr_archived",
              title: "Archived chat",
              sectionId: "sec_a",
              pinnedAt: 1,
              archivedAt: 3,
              updatedAt: 3,
            }),
            makeSidebarThread({
              id: "thr_active",
              projectId: "proj_other",
              title: "Active chat",
            }),
          ],
          projects: [
            makePluginProject(),
            makePluginProject({ id: "proj_other", name: "Other project" }),
          ],
          sections: [makeSection("sec_a", "Alpha")],
        },
      },
    );

    expect(
      [...container.querySelectorAll("a[data-sidebar-thread-id]")].map((link) =>
        link.getAttribute("data-sidebar-thread-id"),
      ),
    ).toEqual(["thr_active", "thr_archived"]);
    const threads = screen.getByRole("region", { name: "Threads" });
    const archived = screen.getByRole("region", { name: "Archived" });
    expect(archived.previousElementSibling).toBe(threads);
    const activeThread = within(threads).getByTitle("Active chat");
    const archivedThread = within(archived).getByTitle("Archived chat");
    expect(archivedThread.classList).toContain("text-subtle-foreground");
    expect(collectVisibleThreadIds(activeThread)).toEqual([
      "thr_active",
      "thr_archived",
    ]);
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse Archived section" }),
    );
    expect(screen.queryByTitle("Archived chat")).toBeNull();
    expect(screen.getByTitle("Active chat")).toBeTruthy();
    expect(store.get(collapsedSidebarSectionIdsAtom)).toContain("archived");
    fireEvent.click(
      screen.getByRole("button", { name: "Expand Archived section" }),
    );
    expect(screen.getByTitle("Archived chat")).toBeTruthy();
    expect(screen.getByTitle("Active chat").classList).not.toContain(
      "text-muted-foreground",
    );
  },
);

it.each([true, false])(
  "показывает архивный тред с субагентами свёрнутым и раскрывает его без перехода (группировка по прочитанности: %s)",
  (groupByReadStatus) => {
    const store = createStore();
    store.set(preferencesReadyAtom(), true);
    store.set(sidebarGroupByReadStatusAtom, groupByReadStatus);
    const { inspection } = renderSlot(
      { component: Harness },
      { children: <ProjectList activeThreadId={null} />, store },
      {
        sidebarThreads: {
          threads: [
            makeSidebarThread({ id: "thr_sage", title: "Sage", archivedAt: 3 }),
            makeSidebarThread({
              id: "thr_reed",
              title: "Reed",
              archivedAt: 3,
              parentThreadId: "thr_sage",
            }),
            makeSidebarThread({ id: "thr_moss", title: "Moss" }),
            makeSidebarThread({
              id: "thr_fern",
              title: "Fern",
              parentThreadId: "thr_moss",
            }),
          ],
          projects: [makePluginProject()],
        },
      },
    );

    const archive = within(screen.getByRole("region", { name: "Archived" }));
    expect(archive.queryByTitle("Reed")).toBeNull();
    if (!groupByReadStatus) expect(screen.getByTitle("Fern")).toBeTruthy();

    const expand = archive.getByRole("button", { name: "Expand Sage threads" });
    fireEvent.pointerDown(expand, { pointerType: "mouse", button: 0 });
    fireEvent.pointerUp(expand, { pointerType: "mouse", button: 0 });
    fireEvent.click(expand);
    expect(archive.getByTitle("Reed")).toBeTruthy();

    fireEvent.click(
      archive.getByRole("button", { name: "Collapse Sage threads" }),
    );
    expect(archive.queryByTitle("Reed")).toBeNull();
    expect(store.get(collapsedThreadIdsAtom)).not.toContain("thr_sage");
    expect(inspection.navigateCalls).toEqual([]);
  },
);
