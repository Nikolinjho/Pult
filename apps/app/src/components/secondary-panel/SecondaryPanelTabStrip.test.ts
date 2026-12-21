// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createElement } from "react";
import { LanguageContext } from "@/lib/i18n";
import { afterEach, vi } from "vitest";
import { describe, expect, it } from "vitest";
import {
  SecondaryPanelTabStrip,
  secondaryPanelTabsToClose,
  type SecondaryPanelTabStripProps,
} from "./SecondaryPanelTabStrip";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("secondary panel tab-strip edge fades", () => {
  it("keeps the desktop tab viewport outside the window drag region", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const tabStrip = (usesDesktopChrome: boolean) =>
      createElement(SecondaryPanelTabStrip, {
        activeTabId: null,
        tabs: [],
        onReorderTab: vi.fn(),
        usesDesktopChrome,
        isPanelOpen: true,
      });
    const view = render(tabStrip(true));
    const viewport = view.container.querySelector(".no-scrollbar");
    expect(viewport?.className).toContain("[app-region:no-drag]");
    expect(viewport?.className).toContain("[-webkit-app-region:no-drag]");

    view.rerender(tabStrip(false));
    expect(
      view.container.querySelector(".no-scrollbar")?.className,
    ).not.toContain("app-region");
  });

  it("enlarges coarse-pointer close targets only for file previews", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const { getByRole } = render(
      createElement(SecondaryPanelTabStrip, {
        activeTabId: "file-preview",
        tabs: [
          {
            label: "preview.html",
            isPinned: false,
            leadingVisual: null,
            statusLabel: null,
            onSelect: vi.fn(),
            onClose: vi.fn(),
            renderContent: () => null,
            tab: {
              environmentId: null,
              hostId: null,
              id: "file-preview",
              kind: "host-file-preview" as const,
              lineRange: null,
              path: "preview.html",
              threadId: null,
            },
          },
          {
            label: "Browser",
            isPinned: false,
            leadingVisual: null,
            statusLabel: null,
            onSelect: vi.fn(),
            onClose: vi.fn(),
            renderContent: () => null,
            tab: { id: "browser", kind: "new-tab" as const },
          },
        ],
        onReorderTab: vi.fn(),
        usesDesktopChrome: false,
        isPanelOpen: true,
      }),
    );

    expect(
      getByRole("button", { name: "Close preview.html" }).classList.contains(
        "max-md:pointer-coarse:min-h-9",
      ),
    ).toBe(true);
    expect(
      getByRole("button", { name: "Close Browser" }).classList.contains(
        "max-md:pointer-coarse:min-h-9",
      ),
    ).toBe(false);
  });

  it("observes the intrinsic tab row so async title changes refresh overflow", () => {
    const observed: Element[] = [];
    let resizeCallback: ResizeObserverCallback | undefined;
    let animationFrameCallback: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      animationFrameCallback = callback;
      return 1;
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: ResizeObserverCallback) {
          resizeCallback = callback;
        }
        observe(element: Element) {
          observed.push(element);
        }
        disconnect() {}
      },
    );

    const { container } = render(
      createElement(SecondaryPanelTabStrip, {
        activeTabId: "browser",
        tabs: [
          {
            label: "Browser",
            isPinned: false,
            leadingVisual: null,
            statusLabel: null,
            onSelect: vi.fn(),
            onClose: vi.fn(),
            renderContent: () => null,
            tab: { id: "browser", kind: "new-tab" },
          },
        ],
        onReorderTab: vi.fn(),
        usesDesktopChrome: false,
        isPanelOpen: true,
      }),
    );

    const viewport = container.querySelector(".no-scrollbar");
    const content = container.querySelector(
      "[data-secondary-panel-tab-content]",
    );
    const strip = container.querySelector(
      '[data-testid="secondary-panel-tab-strip"]',
    );
    expect(content).not.toBeNull();
    expect(strip).not.toBeNull();
    expect(observed).toContain(strip);
    expect(observed).toContain(viewport);
    expect(observed).toContain(content);
    expect(resizeCallback).toBeDefined();
    expect(container.querySelectorAll("[data-overflow-fade]")).toHaveLength(2);
    const leftButton = container.querySelector<HTMLButtonElement>(
      '[aria-label="Scroll tabs left"]',
    );
    const rightButton = container.querySelector<HTMLButtonElement>(
      '[aria-label="Scroll tabs right"]',
    );
    expect(leftButton?.classList.contains("w-0")).toBe(true);
    expect(rightButton?.classList.contains("w-0")).toBe(true);

    const rightFade = container.querySelector("[data-overflow-fade='right']");
    expect(rightFade?.classList.contains("opacity-0")).toBe(true);
    Object.defineProperties(viewport!, {
      clientWidth: { configurable: true, value: 120 },
      scrollWidth: { configurable: true, value: 240 },
      scrollLeft: { configurable: true, value: 0, writable: true },
    });
    Object.defineProperty(strip!, "clientWidth", {
      configurable: true,
      value: 120,
    });
    Object.defineProperty(content!, "scrollWidth", {
      configurable: true,
      value: 240,
    });
    act(() => {
      resizeCallback?.([], {} as ResizeObserver);
    });
    expect(rightFade?.classList.contains("opacity-100")).toBe(true);

    const scrollRegion = container.querySelector(
      "[data-secondary-panel-tab-scroll-region]",
    );
    expect(strip?.children[0]).toBe(leftButton);
    expect(strip?.children[1]).toBe(scrollRegion);
    expect(strip?.children[2]).toBe(rightButton);
    expect(leftButton?.classList.contains("absolute")).toBe(false);
    expect(rightButton?.classList.contains("absolute")).toBe(false);
    expect(leftButton?.classList.contains("w-0")).toBe(true);
    expect(rightButton?.classList.contains("w-5")).toBe(true);
    expect(leftButton?.classList.contains("opacity-0")).toBe(true);
    expect(leftButton?.tabIndex).toBe(-1);
    expect(rightButton?.classList.contains("opacity-100")).toBe(true);
    expect(rightButton?.tabIndex).toBe(0);

    const scrollBy = vi.fn();
    Object.defineProperty(viewport!, "scrollBy", {
      configurable: true,
      value: scrollBy,
    });
    fireEvent.click(rightButton!);
    expect(scrollBy).toHaveBeenCalledWith({ left: 140, behavior: "smooth" });

    rightButton?.focus();
    expect(document.activeElement).toBe(rightButton);
    viewport!.scrollLeft = 120;
    fireEvent.scroll(viewport!);
    act(() => animationFrameCallback?.(0));
    expect(rightButton?.classList.contains("w-0")).toBe(true);
    expect(leftButton?.classList.contains("w-5")).toBe(true);
    expect(rightButton?.getAttribute("aria-hidden")).toBe("true");
    expect(leftButton?.getAttribute("aria-hidden")).toBe("false");
    expect(document.activeElement).toBe(leftButton);

    Object.defineProperty(content!, "scrollWidth", {
      configurable: true,
      value: 100,
    });
    act(() => {
      resizeCallback?.([], {} as ResizeObserver);
    });
    expect(leftButton?.classList.contains("w-0")).toBe(true);
    expect(rightButton?.classList.contains("w-0")).toBe(true);
    expect(document.activeElement).toBe(
      container.querySelector('button[aria-pressed="true"]'),
    );
  });
});

function makeCloseMenuTabs(
  pinnedIndexes: readonly number[] = [],
  terminalIndexes: readonly number[] = [],
): SecondaryPanelTabStripProps["tabs"] {
  return Array.from({ length: 4 }, (_, index) => ({
    label: `file-${index}.ts`,
    isPinned: pinnedIndexes.includes(index),
    leadingVisual: null,
    statusLabel: null,
    onSelect: vi.fn(),
    onClose: vi.fn(),
    renderContent: () => null,
    tab: terminalIndexes.includes(index)
      ? {
          id: `tab-${index}`,
          kind: "terminal" as const,
          terminalId: `session-${index}`,
        }
      : { id: `tab-${index}`, kind: "new-tab" as const },
  }));
}

function closeCounts(tabs: SecondaryPanelTabStripProps["tabs"]) {
  return tabs.map((tab) => vi.mocked(tab.onClose).mock.calls.length);
}

function renderCloseMenuStrip(
  tabs: SecondaryPanelTabStripProps["tabs"],
  language: "en" | "ru" = "en",
) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const strip = (items: SecondaryPanelTabStripProps["tabs"]) =>
    createElement(
      LanguageContext.Provider,
      { value: language },
      createElement(SecondaryPanelTabStrip, {
        activeTabId: "tab-3",
        tabs: items,
        onReorderTab: vi.fn(),
        usesDesktopChrome: false,
        isPanelOpen: true,
      }),
    );
  const view = render(strip(tabs));
  return (items: SecondaryPanelTabStripProps["tabs"]) =>
    view.rerender(strip(items));
}

describe("Групповое закрытие вкладок с терминалами", () => {
  function chooseAction(name: string) {
    fireEvent.contextMenu(screen.getByRole("button", { name: "file-1.ts" }));
    fireEvent.click(screen.getByRole("menuitem", { name }));
  }

  it.each(["Отмена", "Escape"])(
    "отменяет закрытие без смены вкладки по %s",
    (action) => {
      const tabs = makeCloseMenuTabs([0], [0, 3]);
      renderCloseMenuStrip(tabs, "ru");
      chooseAction("Закрыть другие вкладки");

      const dialog = screen.getByRole("dialog", {
        name: "Завершить сеансы терминалов (1)?",
      });
      const cancel = screen.getByRole("button", { name: "Отмена" });
      expect(document.activeElement).toBe(cancel);
      expect(dialog.textContent).toContain(
        "запущенные в терминалах процессы остановятся",
      );
      expect(
        screen.getByRole("button", { name: "Завершить терминалы" }),
      ).toBeTruthy();
      expect(closeCounts(tabs)).toEqual([0, 0, 0, 0]);
      if (action === "Escape") fireEvent.keyDown(cancel, { key: action });
      else fireEvent.click(cancel);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(closeCounts(tabs)).toEqual([0, 0, 0, 0]);
      expect(tabs[1]?.onSelect).not.toHaveBeenCalled();
    },
  );

  it("оставляет активный терминал открытым и закрывает только остальные вкладки справа", () => {
    const tabs = makeCloseMenuTabs([], [0, 3]);
    renderCloseMenuStrip(tabs, "ru");
    chooseAction("Закрыть вкладки справа");
    expect(
      screen.getByRole("dialog", { name: "Завершить сеансы терминалов (1)?" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Оставить терминалы" }));
    expect(closeCounts(tabs)).toEqual([0, 0, 1, 0]);
    expect(tabs[1]?.onSelect).not.toHaveBeenCalled();
  });

  it("завершает оба терминала только после явного подтверждения", () => {
    const tabs = makeCloseMenuTabs([], [0, 3]);
    renderCloseMenuStrip(tabs);
    chooseAction("Close other tabs");
    expect(
      screen.getByRole("dialog", { name: "End terminal sessions (2)?" }),
    ).toBeTruthy();
    expect(closeCounts(tabs)).toEqual([0, 0, 0, 0]);
    expect(tabs[1]?.onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "End terminals" }));
    expect(closeCounts(tabs)).toEqual([1, 0, 1, 1]);
    expect(tabs[1]?.onSelect).toHaveBeenCalledOnce();
  });

  it("при подтверждении пропускает новые и закреплённые за время диалога вкладки", () => {
    const tabs = makeCloseMenuTabs([], [0, 2]);
    const updateTabs = renderCloseMenuStrip(tabs);
    chooseAction("Close other tabs");
    const updated = tabs.map((tab, index) =>
      index === 0
        ? { ...tab, isPinned: true }
        : index === 3
          ? {
              ...tab,
              tab: {
                id: "another",
                kind: "terminal" as const,
                terminalId: "another",
              },
            }
          : tab,
    );
    updateTabs(updated);
    expect(
      screen.getByRole("dialog", { name: "End terminal sessions (1)?" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "End terminals" }));
    expect(closeCounts(updated)).toEqual([0, 0, 1, 0]);
  });

  it("закрывает вкладки без запроса, если все затронутые терминалы закреплены", () => {
    const tabs = makeCloseMenuTabs([2], [0, 2]);
    renderCloseMenuStrip(tabs);
    chooseAction("Close tabs to the right");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(closeCounts(tabs)).toEqual([0, 0, 0, 1]);
    expect(tabs[1]?.onSelect).toHaveBeenCalledOnce();
  });

  it("закрывает один терминал из его собственного меню без группового запроса", () => {
    const tabs = makeCloseMenuTabs([], [1, 3]);
    renderCloseMenuStrip(tabs);
    chooseAction("Close tab");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(closeCounts(tabs)).toEqual([0, 1, 0, 0]);
  });
});

describe("secondary panel tab close menu", () => {
  it("selects other tabs and tabs to the right, skipping pinned tabs", () => {
    const tabs = makeCloseMenuTabs([0, 3]);
    const closeIds = (tabId: string, scope: "self" | "others" | "right") =>
      secondaryPanelTabsToClose(tabs, tabId, scope).map((tab) => tab.tab.id);
    expect(closeIds("tab-1", "others")).toEqual(["tab-2"]);
    expect(closeIds("tab-1", "right")).toEqual(["tab-2"]);
    expect(closeIds("tab-0", "self")).toEqual([]);
    expect(closeIds("missing", "others")).toEqual([]);
  });

  it("keeps the app accessible while the tab menu is open", () => {
    renderCloseMenuStrip(makeCloseMenuTabs());

    fireEvent.contextMenu(screen.getByRole("button", { name: "file-2.ts" }));

    expect(screen.getByRole("menuitem", { name: "Close tab" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "file-1.ts" })).toBeTruthy();
    expect(document.body.style.pointerEvents).not.toBe("none");
  });

  it("closes the right-clicked tab", () => {
    const tabs = makeCloseMenuTabs();
    renderCloseMenuStrip(tabs);

    fireEvent.contextMenu(screen.getByRole("button", { name: "file-2.ts" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Close tab" }));

    expect(closeCounts(tabs)).toEqual([0, 0, 1, 0]);
  });

  it("closes tabs to the right and selects the clicked tab when the active tab closes", () => {
    const tabs = makeCloseMenuTabs();
    renderCloseMenuStrip(tabs);

    fireEvent.contextMenu(screen.getByRole("button", { name: "file-1.ts" }));
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Close tabs to the right" }),
    );

    expect(tabs[1]?.onSelect).toHaveBeenCalledTimes(1);
    expect(closeCounts(tabs)).toEqual([0, 0, 1, 1]);
  });

  it("closes other tabs and disables close-to-the-right on the last tab", () => {
    const tabs = makeCloseMenuTabs();
    renderCloseMenuStrip(tabs);

    fireEvent.contextMenu(screen.getByRole("button", { name: "file-3.ts" }));
    expect(
      screen
        .getByRole("menuitem", { name: "Close tabs to the right" })
        .getAttribute("data-disabled"),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Close other tabs" }));

    expect(tabs[3]?.onSelect).not.toHaveBeenCalled();
    expect(closeCounts(tabs)).toEqual([1, 1, 1, 0]);
  });
});
