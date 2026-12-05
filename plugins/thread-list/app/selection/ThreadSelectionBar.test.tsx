// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type {
  PluginSidebarThread,
  PluginThreadActionEntry,
  PluginThreadActionTarget,
} from "@pult/plugin-sdk/app";
import {
  installTestPluginRuntime,
  renderSlot,
} from "@pult/plugin-sdk/testing/app";
import { TooltipProvider } from "@/components/ui/tooltip";
import { makePluginProject, makeSidebarThread } from "../model/fixtures.js";
import { resetPreferencesSyncForTest } from "../preferences/preferences-sync.js";

installTestPluginRuntime();
const { ThreadRowNavigationProvider } =
  await import("../rows/threadRowNavigation.js");
const { SidebarRenameProvider } =
  await import("../rows/SidebarInlineRename.js");
const { ThreadRow } = await import("../rows/ThreadRow.js");
const { ThreadSelectionProvider, useThreadSelectionStore } =
  await import("./threadSelection.js");
const { SELECTION_BAR_ACTION_KEYS, ThreadSelectionBar } =
  await import("./ThreadSelectionBar.js");

afterEach(() => {
  cleanup();
  resetPreferencesSyncForTest();
});

const THREADS = [
  makeSidebarThread({ id: "thr_one", title: "One" }),
  makeSidebarThread({ id: "thr_two", title: "Two" }),
  makeSidebarThread({ id: "thr_three", title: "Three" }),
];

function StartSelecting() {
  const store = useThreadSelectionStore();
  return (
    <button type="button" onClick={() => store.startSelecting()}>
      Start selecting
    </button>
  );
}

function Harness({ threads }: { threads: readonly PluginSidebarThread[] }) {
  return (
    <TooltipProvider>
      <ThreadRowNavigationProvider>
        <ThreadSelectionProvider activeThreadId={null}>
          <SidebarRenameProvider>
            <div data-sidebar="content">
              {threads.map((thread) => (
                <ThreadRow
                  key={thread.id}
                  thread={thread}
                  crossProjectId={null}
                  isActive={false}
                  options={{ kind: "default", depth: 1, isCompact: false }}
                />
              ))}
            </div>
            <StartSelecting />
            <ThreadSelectionBar />
          </SidebarRenameProvider>
        </ThreadSelectionProvider>
      </ThreadRowNavigationProvider>
    </TooltipProvider>
  );
}

function entry(
  key: string,
  label: string,
  run: () => Promise<void>,
): PluginThreadActionEntry {
  return {
    key,
    pluginId: key.split("/")[0] ?? key,
    group: "3_state",
    action: { label, icon: "Archive", run },
  };
}

function renderBar() {
  const bulkRuns: string[][] = [];
  const singleRuns: string[] = [];
  const bulkCalls: string[][] = [];
  const bulkActions = (threads: readonly PluginThreadActionTarget[]) => {
    bulkCalls.push(threads.map((thread) => thread.id));
    return [
      entry("pult--core/delete", `Delete ${threads.length} threads`, () => {
        bulkRuns.push(threads.map((thread) => thread.id));
        return Promise.resolve();
      }),
      entry("pult--core/pin", "Pin", () => Promise.resolve()),
      entry("pult--core/read", "Mark read", () => {
        bulkRuns.push(["read", ...threads.map((thread) => thread.id)]);
        return Promise.resolve();
      }),
    ];
  };
  const threadActions = vi.fn((thread: PluginThreadActionTarget) => [
    entry("pult--core/archive", "Archive", () => {
      singleRuns.push(thread.id);
      return Promise.resolve();
    }),
  ]);
  renderSlot(
    { component: Harness },
    { threads: THREADS },
    {
      sidebarThreads: { threads: THREADS, projects: [makePluginProject()] },
      threadActions,
      threadBulkActions: bulkActions,
    },
  );
  return { bulkRuns, singleRuns, bulkCalls };
}

describe("ThreadSelectionBar", () => {
  it("скрыта без выделения и без режима выбора", () => {
    renderBar();
    expect(screen.queryByRole("toolbar", { name: "Selected threads" })).toBe(
      null,
    );
  });

  it("в режиме выбора показывает чекбоксы, считает выделенные и запускает массовые действия в порядке панели", async () => {
    const { bulkRuns, bulkCalls } = renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Start selecting" }));
    const toolbar = await screen.findByRole("toolbar", {
      name: "Selected threads",
    });
    expect(toolbar.textContent).toContain("Select threads");
    expect(
      document.querySelectorAll("[data-sidebar-selection-checkbox]"),
    ).toHaveLength(3);

    fireEvent.click(screen.getByRole("link", { name: "Select One" }));
    fireEvent.click(screen.getByRole("link", { name: "Select Three" }));
    await waitFor(() =>
      expect(toolbar.textContent).toContain("2 threads selected"),
    );
    expect(bulkCalls.at(-1)).toEqual(["thr_one", "thr_three"]);
    const buttons = [
      ...toolbar.querySelectorAll<HTMLElement>("[data-thread-action]"),
    ].map((button) => button.dataset.threadAction);
    expect(buttons).toEqual(["pult--core/read", "pult--core/delete"]);
    expect(SELECTION_BAR_ACTION_KEYS.indexOf("pult--core/read")).toBeLessThan(
      SELECTION_BAR_ACTION_KEYS.indexOf("pult--core/delete"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete 2 threads" }));
    await waitFor(() => expect(bulkRuns).toEqual([["thr_one", "thr_three"]]));
  });

  it("для одного треда берёт его собственные действия", async () => {
    const { singleRuns } = renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Start selecting" }));
    fireEvent.click(screen.getByRole("link", { name: "Select Two" }));
    const toolbar = await screen.findByRole("toolbar", {
      name: "Selected threads",
    });
    await waitFor(() =>
      expect(toolbar.textContent).toContain("1 thread selected"),
    );
    fireEvent.click(within(toolbar).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(singleRuns).toEqual(["thr_two"]));
  });

  it("клик вне сайдбара не сбрасывает режим выбора, а «Done selecting» выходит из него", async () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "Start selecting" }));
    fireEvent.click(screen.getByRole("link", { name: "Select One" }));
    fireEvent.pointerDown(document.body);
    expect(
      await screen.findByRole("toolbar", { name: "Selected threads" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Deselect One" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Done selecting" }));
    await waitFor(() =>
      expect(screen.queryByRole("toolbar", { name: "Selected threads" })).toBe(
        null,
      ),
    );
    expect(screen.getByRole("link", { name: "Open One" })).toBeTruthy();
    expect(
      document.querySelectorAll("[data-sidebar-selection-checkbox]"),
    ).toHaveLength(0);
  });

  it("Shift+↓ на строке выделяет её и следующую и переводит фокус", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    onTestFinished(() => {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    renderBar();
    const first = screen.getByRole("link", { name: "Open One" });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown", shiftKey: true });
    const toolbar = await screen.findByRole("toolbar", {
      name: "Selected threads",
    });
    await waitFor(() =>
      expect(toolbar.textContent).toContain("2 threads selected"),
    );
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: "Open Two" }),
    );
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });
});
