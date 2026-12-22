// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider as JotaiProvider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import {
  resetPluginSlotStoreForTest,
  setBuiltinPluginIds,
  setPluginSlotRegistrations,
} from "@/lib/plugin-slots";
import { threadListProviderAtom } from "@/components/sidebar/threadListProvider";
import { SidebarThreadListSetting } from "./SidebarThreadListSetting";
import { makePluginRegistrationSet } from "@/test/fixtures/plugins";

afterEach(async () => {
  cleanup();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  window.localStorage.clear();
  resetPluginSlotStoreForTest();
});

describe("SidebarThreadListSetting", () => {
  it("defaults to Automatic, which prefers an installed plugin over the bundled Thread list", async () => {
    setBuiltinPluginIds(["thread-list"]);
    setPluginSlotRegistrations(
      "thread-list",
      makePluginRegistrationSet({
        threadLists: [
          {
            id: "thread-list",
            title: "Thread list",
            component: () => null,
          },
        ],
      }),
    );
    setPluginSlotRegistrations(
      "zen",
      makePluginRegistrationSet({
        threadLists: [
          {
            id: "inbox",
            title: "Inbox",
            component: () => null,
          },
        ],
      }),
    );
    const store = createStore();
    render(
      <JotaiProvider store={store}>
        <SidebarThreadListSetting />
      </JotaiProvider>,
    );

    expect(store.get(threadListProviderAtom)).toBe("__automatic__");
    const trigger = screen.getByRole("button", {
      name: /^Sidebar thread list: /u,
    });
    expect(trigger.textContent).toContain("Automatic");

    fireEvent.pointerDown(trigger, { button: 0 });
    expect(
      (await screen.findByRole("menuitemradio", { name: /Automatic/u }))
        .textContent,
    ).toContain("Chooses Inbox (zen).");
    const options = screen
      .getAllByRole("menuitemradio")
      .map((item) => item.textContent ?? "");
    expect(options[1]).toContain("InboxFrom the zen plugin.");
    expect(options[2]).toBe("Thread list (built-in)");
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: /^Thread list \(built-in\)/u }),
    );

    expect(store.get(threadListProviderAtom)).toBe("thread-list/thread-list");
  });

  it("показывает секции appearance только у плагина, который сейчас рисует список тредов", async () => {
    setBuiltinPluginIds(["thread-list"]);
    for (const [pluginId, listId, title, section] of [
      ["thread-list", "thread-list", "Thread list", "Rows of the list"],
      ["zen", "inbox", "Inbox", "Rows of the inbox"],
    ] as const) {
      setPluginSlotRegistrations(
        pluginId,
        makePluginRegistrationSet({
          threadLists: [{ id: listId, title, component: () => null }],
          settingsSections: [
            {
              id: "rows",
              title: section,
              experimental_page: "appearance",
              component: () => <p>{section} body</p>,
            },
          ],
        }),
      );
    }
    const store = createStore();
    render(
      <JotaiProvider store={store}>
        <SidebarThreadListSetting />
      </JotaiProvider>,
    );
    expect(await screen.findByText("Rows of the inbox")).toBeTruthy();
    expect(screen.queryByText("Rows of the list")).toBeNull();

    store.set(threadListProviderAtom, "thread-list/thread-list");
    expect(await screen.findByText("Rows of the list")).toBeTruthy();
    expect(screen.queryByText("Rows of the inbox")).toBeNull();
  });
});
