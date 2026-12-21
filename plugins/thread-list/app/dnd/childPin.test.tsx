// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Provider } from "jotai";
import { toast } from "sonner";
import { SidebarContentElementContext } from "../ui/sidebar.js";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  installTestPluginRuntime,
  renderSlot,
} from "@pult/plugin-sdk/testing/app";
import {
  makeSidebarProject,
  makeSidebarThread,
  sdkResult,
} from "../model/fixtures.js";
import { buildPinnedSidebarState } from "../model/pinned-sidebar-threads.js";
import { ThreadRowNavigationProvider } from "../rows/threadRowNavigation.js";
import { SidebarRenameProvider } from "../rows/SidebarInlineRename.js";

installTestPluginRuntime();
const { ChronologicalSectionThreadSections } =
  await import("../list/ProjectRow.js");
const { PinnedThreadTree } = await import("../list/PinnedThreadTree.js");
const { ThreadListLanguage } = await import("../language.js");
const { NEST_HOVER_DELAY_MS } = await import("./useSectionThreadDnd.js");

const pinned = [
  makeSidebarThread({ id: "first", title: "North", pinnedAt: 2 }),
  makeSidebarThread({ id: "second", title: "South", pinnedAt: 1 }),
];
const threads = [
  makeSidebarThread({ id: "parent", title: "Forest" }),
  makeSidebarThread({ id: "child", title: "Oak", parentThreadId: "parent" }),
];
const pinnedState = buildPinnedSidebarState({ threads: pinned });
const positions = new Map([
  ["first", 30],
  ["second", 60],
  ["parent", 130],
  ["child", 160],
]);
const gap = () => document.querySelector<HTMLElement>("[data-sidebar-pin-gap]");
const tether = () => document.querySelector("[data-sidebar-pin-tether] path");

function setup(language: "en" | "ru" = "en", viewport?: HTMLElement) {
  const update = vi.fn(sdkResult(undefined));
  const pin = vi.fn(sdkResult(undefined));
  const reorder = vi.fn();
  const common = {
    collapsedThreadIds: new Set<string>(),
    collapsedEnvironmentIds: new Set<string>(),
    onToggleThreadCollapsed: vi.fn(),
    onToggleEnvironmentCollapsed: vi.fn(),
  };
  function List() {
    return (
      <ThreadListLanguage>
        <TooltipProvider>
          <Provider>
            <ThreadRowNavigationProvider>
              <SidebarRenameProvider>
                <SidebarContentElementContext.Provider
                  value={viewport ? { current: viewport } : null}
                >
                  <div data-sidebar="sidebar">
                    <div data-sidebar="content">
                      <ChronologicalSectionThreadSections
                        {...common}
                        threadListState={{ status: "ready", threads }}
                        compareThreads={() => 0}
                        topLevelSectionOrder={["pinned", "threads"]}
                        fullSectionOrder={["pinned", "threads"]}
                        onTopLevelSectionOrderChange={vi.fn()}
                        pinnedReorderPending={false}
                        pinnedThreads={pinned}
                        pinnedRootItems={pinnedState.rootItems}
                        pinnedRootNodes={pinnedState.rootNodes}
                        onReorderPinnedThread={reorder}
                        builtInSections={{
                          collapsedSectionIds: new Set(),
                          onToggleCollapsed: vi.fn(),
                          pinned: {
                            label: "Pinned",
                            content: (
                              <PinnedThreadTree {...common} {...pinnedState} />
                            ),
                          },
                          threads: { label: "Threads" },
                        }}
                      />
                    </div>
                  </div>
                </SidebarContentElementContext.Provider>
              </SidebarRenameProvider>
            </ThreadRowNavigationProvider>
          </Provider>
        </TooltipProvider>
      </ThreadListLanguage>
    );
  }
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.matches('[data-sidebar="content"]'))
        return new DOMRect(0, 0, 260, 400);
      if (this.matches("[data-sidebar-rename-row]")) {
        const id = this.querySelector<HTMLElement>("[data-sidebar-thread-id]")
          ?.dataset.sidebarThreadId;
        const slot = gap();
        const shifted =
          slot &&
          slot.compareDocumentPosition(this) & Node.DOCUMENT_POSITION_FOLLOWING;
        if (id)
          return new DOMRect(
            0,
            (positions.get(id) ?? 0) + (shifted ? 30 : 0),
            240,
            28,
          );
      }
      if (this.matches("[data-sidebar-pin-gap]")) {
        const top = positions.get(this.dataset.sidebarPinGap ?? "") ?? 0;
        return new DOMRect(
          0,
          top + (this.dataset.placement === "after" ? 30 : 0),
          240,
          28,
        );
      }
      if (this.matches("[data-sidebar-sticky-section]"))
        return new DOMRect(0, 30, 240, 90);
      if (this.matches("[data-sidebar-section-drag-overlay]")) {
        const translate = this.parentElement?.style.transform.match(
          /translate3d\([^,]+,\s*(-?\d+)px/,
        );
        return new DOMRect(48, 160 + Number(translate?.[1] ?? 0), 80, 28);
      }
      return new DOMRect();
    },
  );
  renderSlot(
    { component: List },
    {},
    {
      uiPreferences: { "appearance.language": language },
      sidebarThreads: {
        threads: [...pinned, ...threads],
        projects: [makeSidebarProject()],
      },
      sdk: { threads: { update, pin } },
    },
  );
  const source = document
    .querySelector('[data-sidebar-thread-id="child"]')
    ?.closest<HTMLElement>("[data-sidebar-rename-row]");
  if (!source) throw new Error("Нет дочерней строки");
  const move = (clientY: number) =>
    fireEvent.mouseMove(document, { clientX: 90, clientY, buttons: 1 });
  const drag = () => {
    fireEvent.mouseDown(source, { button: 0, clientX: 90, clientY: 174 });
    move(164);
    move(154);
  };
  const handle = within(source).getByRole("button", {
    name: language === "ru" ? "Переместить «Oak»" : "Move Oak",
  });
  const key = (code: string) => fireEvent.keyDown(handle, { key: code, code });
  return { update, pin, reorder, drag, move, key, source, handle };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Закрепление дочернего треда", () => {
  it("вытягивает связь, размыкает её в промежутке и восстанавливает при возврате", async () => {
    const { drag, move, pin, update } = setup("ru");
    drag();
    const width = Number(tether()?.getAttribute("stroke-width"));
    expect(width).toBeGreaterThan(0);
    move(110);
    expect(Number(tether()?.getAttribute("stroke-width"))).toBeLessThan(width);
    move(59);
    expect(gap()?.dataset.sidebarPinGap).toBe("first");
    expect(gap()?.dataset.placement).toBe("after");
    expect(tether()?.hasAttribute("stroke-dasharray")).toBe(true);
    expect(screen.getByText("Отделить и закрепить")).toBeTruthy();
    move(174);
    expect(gap()).toBeNull();
    expect(tether()?.hasAttribute("stroke-dasharray")).toBe(false);
    expect(screen.queryByText("Отделить и закрепить")).toBeNull();
    await act(async () => {
      fireEvent.mouseUp(document);
    });
    expect(update).not.toHaveBeenCalled();
    expect(pin).not.toHaveBeenCalled();
    expect(tether()).toBeNull();
  });

  it("сначала отделяет тред и только после закрепления ставит его между соседями", async () => {
    const { drag, move, pin, update, reorder } = setup();
    drag();
    move(61);
    expect(gap()?.dataset.placement).toBe("before");
    expect(screen.getByText("Detach and pin")).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
    expect(pin).not.toHaveBeenCalled();
    fireEvent.mouseUp(document);
    await waitFor(() => expect(reorder).toHaveBeenCalledOnce());
    expect(update).toHaveBeenCalledWith({
      threadId: "child",
      parentThreadId: null,
    });
    expect(pin).toHaveBeenCalledWith({ threadId: "child" });
    expect(update).toHaveBeenCalledBefore(pin);
    expect(pin).toHaveBeenCalledBefore(reorder);
    expect(reorder).toHaveBeenCalledWith(
      { itemId: "child", previousItemId: "first", nextItemId: "second" },
      expect.anything(),
    );
    expect(gap()).toBeNull();
  });

  it("после паузы над центром строки заменяет закрепление вложением", async () => {
    vi.useFakeTimers();
    const { drag, move, pin, update, reorder } = setup();
    drag();
    move(57);
    expect(gap()).not.toBeNull();
    move(44);
    act(() => {
      vi.advanceTimersByTime(NEST_HOVER_DELAY_MS - 1);
    });
    expect(screen.getByText("Detach and pin")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(
      document.querySelector('[data-sidebar-nest-target="valid"]'),
    ).toBeTruthy();
    expect(screen.queryByText("Detach and pin")).toBeNull();
    expect(gap()).toBeNull();
    await act(async () => {
      fireEvent.mouseUp(document);
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: "child", parentThreadId: "first" }),
    );
    expect(pin).not.toHaveBeenCalled();
    expect(reorder).not.toHaveBeenCalled();
  });

  it("сохраняет приоритет вложения в строку, которую сдвинул промежуток", async () => {
    vi.useFakeTimers();
    const { drag, move, pin, update } = setup();
    drag();
    move(59);
    const second = document
      .querySelector('[data-sidebar-thread-id="second"]')
      ?.closest("[data-sidebar-rename-row]");
    expect(second?.getBoundingClientRect().top).toBe(90);
    move(104);
    act(() => {
      vi.advanceTimersByTime(NEST_HOVER_DELAY_MS);
    });
    expect(second?.getAttribute("data-sidebar-nest-target")).toBe("valid");
    expect(gap()).toBeNull();
    await act(async () => {
      fireEvent.mouseUp(document);
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: "child", parentThreadId: "second" }),
    );
    expect(pin).not.toHaveBeenCalled();
  });

  it("после возврата стрелкой вниз Enter оставляет тред в исходной ветке", async () => {
    const { key, handle, pin, update } = setup();
    handle.focus();
    key("Space");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    key("ArrowUp");
    expect(gap()?.textContent).toContain("Enter to detach and pin");
    key("ArrowDown");
    await act(async () => {
      key("Enter");
    });
    expect(gap()).toBeNull();
    expect(update).not.toHaveBeenCalled();
    expect(pin).not.toHaveBeenCalled();
  });

  it("стрелки меняют позицию до Enter, Escape отменяет перенос", async () => {
    const { key, handle, pin, update, reorder } = setup("ru");
    handle.focus();
    key("Space");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    key("ArrowUp");
    expect(gap()?.dataset.sidebarPinGap).toBe("second");
    expect(gap()?.textContent).toContain("Enter – отделить и закрепить");
    key("ArrowUp");
    expect(gap()?.dataset.sidebarPinGap).toBe("first");
    key("ArrowDown");
    expect(gap()?.dataset.sidebarPinGap).toBe("second");
    key("ArrowDown");
    expect(gap()).toBeNull();
    key("ArrowUp");
    key("Escape");
    expect(gap()).toBeNull();
    expect(update).not.toHaveBeenCalled();
    expect(pin).not.toHaveBeenCalled();
    key("Space");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    key("ArrowUp");
    key("Enter");
    await waitFor(() => expect(reorder).toHaveBeenCalledOnce());
    expect(pin).toHaveBeenCalledOnce();
  });

  it("сохраняет выбранных соседей внутри раскрывшегося промежутка и отменяет перенос вне списка", async () => {
    const { drag, move, update, pin } = setup();
    const sidebar = document.querySelector('[data-sidebar="sidebar"]');
    if (!sidebar) throw new Error("Нет списка тредов");
    const elements = vi.fn((): Element[] => [sidebar]);
    const original = Object.getOwnPropertyDescriptor(
      document,
      "elementsFromPoint",
    );
    Object.defineProperty(document, "elementsFromPoint", {
      configurable: true,
      value: elements,
    });
    try {
      drag();
      move(59);
      const slot = gap();
      if (!slot) throw new Error("Нет места вставки");
      elements.mockReturnValue([slot, sidebar]);
      move(74);
      expect(gap()).toBe(slot);
      expect(gap()?.dataset.sidebarPinGap).toBe("first");
      elements.mockReturnValue([document.body]);
      move(75);
      expect(gap()).toBeNull();
      expect(screen.queryByText("Detach and pin")).toBeNull();
      await act(async () => {
        fireEvent.mouseUp(document);
      });
      expect(update).not.toHaveBeenCalled();
      expect(pin).not.toHaveBeenCalled();
    } finally {
      if (original)
        Object.defineProperty(document, "elementsFromPoint", original);
      else Reflect.deleteProperty(document, "elementsFromPoint");
    }
  });

  it("при уменьшенном движении оставляет место вставки и подсказку без вытягивания линии", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const { drag, move, key, update } = setup();
    drag();
    move(59);
    expect(gap()).not.toBeNull();
    expect(tether()).toBeNull();
    expect(screen.getByText("Detach and pin")).toBeTruthy();
    key("Escape");
    expect(gap()).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it("при прокрутке оставляет исходную ветку в DOM только до отмены", () => {
    const leave = new Map<Element, () => void>();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private readonly callback: (entries: object[]) => void) {}
        observe(target: Element) {
          leave.set(target, () =>
            this.callback([
              {
                target,
                isIntersecting: false,
                boundingClientRect: new DOMRect(0, 1000, 240, 28),
              },
            ]),
          );
        }
        unobserve(target: Element) {
          leave.delete(target);
        }
        disconnect() {}
      },
    );
    const viewport = document.createElement("div");
    viewport.dataset.sidebar = "content";
    Object.defineProperty(viewport, "clientHeight", { value: 400 });
    const { source, drag, move, key, update } = setup("en", viewport);
    drag();
    move(59);
    expect(leave.size).toBeGreaterThanOrEqual(2);
    act(() => {
      for (const exit of leave.values()) exit();
    });
    expect(source.isConnected).toBe(true);
    expect(tether()?.hasAttribute("d")).toBe(true);
    key("Escape");
    expect(gap()).toBeNull();
    expect(update).not.toHaveBeenCalled();
    expect(source.isConnected).toBe(false);
  });

  it.each(["update", "pin"])(
    "убирает предпросмотр при отказе %s и не меняет порядок",
    async (failure) => {
      const { drag, move, pin, update, reorder } = setup();
      const showError = vi.spyOn(toast, "error");
      (failure === "update" ? update : pin).mockRejectedValueOnce(
        new Error("denied"),
      );
      drag();
      move(59);
      await act(async () => {
        fireEvent.mouseUp(document);
      });
      expect(update).toHaveBeenCalledOnce();
      expect(pin).toHaveBeenCalledTimes(failure === "pin" ? 1 : 0);
      expect(showError).toHaveBeenCalledWith(
        failure === "pin"
          ? "Thread detached, but pinning failed."
          : "Failed to detach the thread.",
      );
      expect(reorder).not.toHaveBeenCalled();
      expect(gap()).toBeNull();
      expect(tether()).toBeNull();
      expect(
        document.querySelector("[data-sidebar-reorder-placement]"),
      ).toBeNull();
    },
  );
});
