// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { MobilePanelTabPager } from "./MobilePanelTabPager";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width: 767px") || query.includes("coarse"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function createTabs(labels = ["README.md", "package.json", "AGENTS.md"]) {
  return labels.map((label) => ({
    id: label,
    label,
    ariaLabel: label,
    leadingVisual: null,
    onSelect: vi.fn(),
    onClose: vi.fn(),
  }));
}

function createFixedTabs() {
  return [
    { label: "Info", listLabel: "Thread info" },
    { label: "Diff", listLabel: "Diff" },
  ].map((tab) => ({
    ...tab,
    id: tab.label,
    ariaLabel: `Show ${tab.label}`,
    leadingVisual: null,
    onSelect: vi.fn(),
  }));
}

function trigger() {
  return screen.getByTestId("mobile-panel-tab-trigger");
}

async function openList() {
  fireEvent.click(trigger());
  return within(await screen.findByRole("list"));
}

function swipe(from: [number, number], to: [number, number]) {
  fireEvent.touchStart(trigger(), {
    touches: [{ clientX: from[0], clientY: from[1] }],
  });
  fireEvent.touchEnd(trigger(), {
    changedTouches: [{ clientX: to[0], clientY: to[1] }],
  });
}

describe("MobilePanelTabPager", () => {
  it("показывает имя активной вкладки, в том числе фиксированной", () => {
    const fixedTabs = createFixedTabs();
    const tabs = createTabs();
    const panel = (activeTabId: string | null) => (
      <MobilePanelTabPager
        activeTabId={activeTabId}
        fixedTabs={fixedTabs}
        tabs={tabs}
        newTabControl={<button>Add tab</button>}
      />
    );
    const { rerender } = render(panel("package.json"));
    expect(trigger().textContent).toBe("package.json");
    expect(trigger().getAttribute("aria-label")).toBe("package.json, all tabs");
    expect(screen.getByRole("button", { name: "Add tab" })).toBeDefined();
    rerender(panel("Diff"));
    expect(trigger().textContent).toBe("Diff");
    rerender(panel(null));
    expect(trigger().textContent).toBe("Tabs");
  });

  it("открывает фиксированную вкладку кнопкой с иконкой", () => {
    const fixedTabs = createFixedTabs();
    render(
      <MobilePanelTabPager
        activeTabId="Info"
        fixedTabs={fixedTabs}
        tabs={[]}
        newTabControl={null}
      />,
    );
    expect(
      screen
        .getByRole("button", { name: "Show Info" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Show Diff" }));
    expect(fixedTabs[1].onSelect).toHaveBeenCalledOnce();
  });

  it("перечисляет все вкладки, отмечает активную и переключает на выбранную", async () => {
    const tabs = createTabs();
    render(
      <MobilePanelTabPager
        activeTabId="package.json"
        fixedTabs={createFixedTabs()}
        tabs={tabs}
        newTabControl={null}
      />,
    );
    const list = await openList();
    for (const name of [
      "Thread info",
      "Diff",
      "README.md",
      "package.json",
      "AGENTS.md",
    ]) {
      expect(list.getByRole("button", { name })).toBeDefined();
    }
    expect(
      list
        .getByRole("button", { name: "package.json" })
        .getAttribute("aria-current"),
    ).toBe("true");
    fireEvent.click(list.getByRole("button", { name: "AGENTS.md" }));
    expect(tabs[2].onSelect).toHaveBeenCalledOnce();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("закрывает вкладку из списка и не предлагает закрыть фиксированную", async () => {
    const tabs = createTabs();
    render(
      <MobilePanelTabPager
        activeTabId="package.json"
        fixedTabs={createFixedTabs()}
        tabs={tabs}
        newTabControl={null}
      />,
    );
    const list = await openList();
    fireEvent.click(list.getByRole("button", { name: "Close README.md" }));
    expect(tabs[0].onClose).toHaveBeenCalledOnce();
    expect(tabs[0].onSelect).not.toHaveBeenCalled();
    expect(
      list.queryByRole("button", { name: "Close Thread info" }),
    ).toBeNull();
  });

  it("переключает соседнюю вкладку свайпом и не открывает список после него", () => {
    const fixedTabs = createFixedTabs();
    const tabs = createTabs();
    render(
      <MobilePanelTabPager
        activeTabId="README.md"
        fixedTabs={fixedTabs}
        tabs={tabs}
        newTabControl={null}
      />,
    );
    swipe([160, 20], [80, 25]);
    fireEvent.click(trigger());
    expect(tabs[1].onSelect).toHaveBeenCalledOnce();
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    swipe([80, 20], [160, 25]);
    expect(fixedTabs[1].onSelect).toHaveBeenCalledOnce();
  });

  it("не переключает вкладку при вертикальном и коротком движении", () => {
    const tabs = createTabs();
    render(
      <MobilePanelTabPager
        activeTabId="package.json"
        fixedTabs={createFixedTabs()}
        tabs={tabs}
        newTabControl={null}
      />,
    );
    swipe([160, 20], [140, 22]);
    swipe([160, 20], [120, 120]);
    expect(tabs[0].onSelect).not.toHaveBeenCalled();
    expect(tabs[2].onSelect).not.toHaveBeenCalled();
  });

  it("подписывает список и закрытие по-русски", async () => {
    render(
      <LanguageContext.Provider value="ru">
        <MobilePanelTabPager
          activeTabId="README.md"
          fixedTabs={[]}
          tabs={createTabs()}
          newTabControl={null}
        />
      </LanguageContext.Provider>,
    );
    expect(trigger().getAttribute("aria-label")).toBe("README.md, все вкладки");
    const list = await openList();
    expect(
      list.getByRole("button", { name: "Закрыть README.md" }),
    ).toBeDefined();
  });
});
