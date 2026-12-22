// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { Switch } from "@pult/shared-ui/switch";
import { LanguageContext } from "@/lib/i18n";
import { SettingsWithControl } from "@/components/ui/settings-section";
import { useRevealSettingsSearchTarget } from "./useRevealSettingsSearchTarget";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { readSettingsSearchAnchor } from "./settings-search";
import { SETTINGS_NAV_SECTIONS } from "./settings-sections";
import {
  SettingsSidebarContent,
  type SettingsSidebarPluginSettingSearch,
} from "./SettingsSidebar";

const configurablePlugin = {
  hasSettingsForm: true,
  icon: null,
  id: "linear",
  label: "Linear",
};

const linearApiKeySetting = {
  description: "Used to read and update issues.",
  key: "apiKey",
  label: "API key",
  pluginId: "linear",
};

interface RenderSidebarOptions {
  activePluginId?: string | null;
  pluginSettingSearch?: Partial<SettingsSidebarPluginSettingSearch>;
  language?: "en" | "ru";
}

function LocationProbe() {
  useRevealSettingsSearchTarget();
  const location = useLocation();
  return (
    <div
      data-testid="location"
      data-anchor={readSettingsSearchAnchor(location.state) ?? ""}
    >
      {location.pathname}
    </div>
  );
}

function renderSidebar({
  activePluginId = null,
  language = "en",
  pluginSettingSearch,
}: RenderSidebarOptions = {}) {
  return render(
    <MemoryRouter initialEntries={["/settings"]}>
      <LocationProbe />
      <SidebarProvider>
        <SettingsSidebarContent
          backTo={null}
          isResizing={false}
          navigation={{
            activePluginId,
            activeSection: activePluginId === null ? "general" : null,
            pluginEntries: [configurablePlugin],
            sections: SETTINGS_NAV_SECTIONS,
          }}
          onResizeMouseDown={() => {}}
          pluginSettingSearch={{
            entries: [linearApiKeySetting],
            isLoading: false,
            onActivate: () => {},
            ...pluginSettingSearch,
          }}
          searchConditions={new Set()}
        />
      </SidebarProvider>
    </MemoryRouter>,
    {
      wrapper: ({ children }) => (
        <LanguageContext.Provider value={language}>
          {children}
        </LanguageContext.Provider>
      ),
    },
  );
}

afterEach(cleanup);

describe("SettingsSidebarContent plugin navigation", () => {
  it("offers installed-plugin management and configurable plugin settings", () => {
    renderSidebar();
    expect(
      screen
        .getByRole("link", { name: "Installed plugins" })
        .getAttribute("href"),
    ).toBe("/settings/plugins");
    expect(
      screen.getByRole("link", { name: "Linear" }).getAttribute("href"),
    ).toBe("/settings/plugins/linear");
    expect(
      screen.queryByRole("button", { name: /Other installed plugins/ }),
    ).toBeNull();
  });

  it("marks the active plugin settings page", () => {
    renderSidebar({ activePluginId: "linear" });
    expect(
      screen.getByRole("link", { name: "Linear" }).getAttribute("aria-current"),
    ).toBe("page");
  });
});

function searchInput(): HTMLElement {
  return screen.getByRole("combobox", { name: "Search settings" });
}

function search(query: string): HTMLElement {
  const input = searchInput();
  fireEvent.change(input, { target: { value: query } });
  return input;
}

function pressKey(target: EventTarget, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function resultNames(): (string | null)[] {
  return screen.getAllByRole("option").map((option) => option.textContent);
}

describe("SettingsSidebarContent search", () => {
  it("replaces the section list with matching settings while searching", () => {
    renderSidebar();
    search("theme");

    expect(resultNames()).toEqual(["ThemeAppearance", "PaletteAppearance"]);
    expect(screen.queryByRole("link", { name: "General" })).toBeNull();
    expect(
      screen.getAllByRole("option")[0]?.getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("opens the highlighted setting with Enter and returns to the section list", () => {
    renderSidebar();
    const input = search("theme");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      screen.getAllByRole("option")[1]?.id,
    );
    fireEvent.keyDown(input, { key: "Enter" });

    const location = screen.getByTestId("location");
    expect(location.textContent).toBe("/settings/appearance");
    expect(location.dataset.anchor).toBe("Palette");
    expect((input as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("link", { name: "General" })).toBeDefined();
  });

  it("wraps from the first result to the last with ArrowUp", () => {
    renderSidebar();
    const input = search("theme");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByTestId("location").dataset.anchor).toBe("Palette");
  });

  it("opens a clicked result, including a plugin settings page", () => {
    renderSidebar();
    search("linear");
    fireEvent.click(screen.getByRole("option", { name: /^Linear/ }));

    const location = screen.getByTestId("location");
    expect(location.textContent).toBe("/settings/plugins/linear");
    expect(location.dataset.anchor).toBe("");
  });

  it("opens a setting inside a plugin's page and carries its anchor", () => {
    renderSidebar();
    search("api key");
    expect(resultNames()).toEqual(["API keyLinear"]);
    fireEvent.click(screen.getByRole("option", { name: /API key/ }));

    const location = screen.getByTestId("location");
    expect(location.textContent).toBe("/settings/plugins/linear");
    expect(location.dataset.anchor).toBe("API key");
  });

  it("asks for plugin settings when the field is first focused", () => {
    const onActivate = vi.fn();
    renderSidebar({ pluginSettingSearch: { onActivate } });
    expect(onActivate).not.toHaveBeenCalled();

    fireEvent.focus(searchInput());
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("holds back the empty message while plugin settings are still loading", () => {
    const { rerender } = renderSidebar({
      pluginSettingSearch: { entries: [], isLoading: true },
    });
    search("api key");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("option")).toBeNull();

    rerender(
      <MemoryRouter initialEntries={["/settings"]}>
        <LocationProbe />
        <SidebarProvider>
          <SettingsSidebarContent
            backTo={null}
            isResizing={false}
            navigation={{
              activePluginId: null,
              activeSection: "general",
              pluginEntries: [configurablePlugin],
              sections: SETTINGS_NAV_SECTIONS,
            }}
            onResizeMouseDown={() => {}}
            pluginSettingSearch={{
              entries: [],
              isLoading: false,
              onActivate: () => {},
            }}
            searchConditions={new Set()}
          />
        </SidebarProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("status").textContent).toBe("No settings found");
  });

  it("says when nothing matches", () => {
    renderSidebar();
    search("zzzz");

    expect(screen.getByRole("status").textContent).toBe("No settings found");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(searchInput().getAttribute("aria-expanded")).toBe("false");
  });

  it("clears the query with Escape without letting the key leave Settings", () => {
    renderSidebar();
    const input = search("theme");

    expect(pressKey(input, "Escape").defaultPrevented).toBe(true);
    expect(screen.getByRole("link", { name: "General" })).toBeDefined();
    expect(pressKey(input, "Escape").defaultPrevented).toBe(false);
  });

  it("clears the query with the clear button and keeps focus in the field", () => {
    renderSidebar();
    const input = search("theme");
    fireEvent.click(
      screen.getByRole("button", { name: "Clear settings search" }),
    );

    expect((input as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(input);
  });

  it("focuses the field with / unless the key was typed into another input", () => {
    renderSidebar();
    const other = document.createElement("input");
    document.body.append(other);
    try {
      fireEvent.keyDown(other, { key: "/" });
      expect(document.activeElement).not.toBe(searchInput());

      expect(pressKey(document.body, "/").defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(searchInput());
    } finally {
      other.remove();
    }
  });
});

describe("Переход из поиска к настройке", () => {
  it("оставляет пробел в запросе и переносит фокус по Enter без переключения значения", () => {
    const onChange = vi.fn();
    renderSidebar();
    render(
      <SettingsWithControl label="Streamer mode">
        <Switch checked={false} onCheckedChange={onChange} />
      </SettingsWithControl>,
    );
    const input = search("streamer");
    input.focus();
    expect(pressKey(input, " ").defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(input);
    search("streamer mode");
    expect(pressKey(input, "Enter").defaultPrevented).toBe(true);
    const toggle = screen.getByRole("switch");
    expect(document.activeElement).toBe(toggle);
    expect(fireEvent.keyDown(toggle, { key: "Enter", repeat: true })).toBe(
      false,
    );
    fireEvent.keyUp(toggle, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(pressKey(toggle, " ").defaultPrevented).toBe(false);
    fireEvent.keyUp(toggle, { key: " " });
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("после смены запроса выбирает первый новый результат и называет строку на языке поиска", () => {
    renderSidebar({ language: "ru" });
    const onClick = vi.fn();
    render(
      <SettingsWithControl label="Interface font">
        <button onClick={onClick}>Гарнитура</button>
        <button onClick={onClick}>Размер</button>
      </SettingsWithControl>,
    );
    const input = screen.getByRole("combobox", { name: "Поиск по настройкам" });
    fireEvent.change(input, { target: { value: "шрифт" } });
    pressKey(input, "ArrowDown");
    fireEvent.change(input, { target: { value: "шрифт интерфейса" } });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      screen.getAllByRole("option")[0]?.id,
    );
    pressKey(input, "Enter");
    const row = screen.getByRole("group", { name: "Шрифт интерфейса" });
    expect(document.activeElement).toBe(row);
    expect(row.getAttribute("tabindex")).toBe("-1");
    expect(pressKey(row, "Tab").defaultPrevented).toBe(false);
    expect(row.querySelector("button")).toBe(screen.getByText("Гарнитура"));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("не выбирает результат при автоповторе Enter и во время ввода через IME", () => {
    renderSidebar();
    const input = search("theme");
    fireEvent.keyDown(input, { key: "Enter", repeat: true });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(screen.getByTestId("location").dataset.anchor).toBe("");
    expect(screen.getByRole("listbox")).toBeDefined();
  });

  it("отменяет ожидание старого результата, когда пользователь продолжает поиск", async () => {
    renderSidebar();
    const input = search("theme");
    input.focus();
    pressKey(input, "Enter");
    search("palette");
    render(
      <SettingsWithControl label="Theme">
        <input aria-label="Theme" />
      </SettingsWithControl>,
    );
    await Promise.resolve();
    expect(document.activeElement).toBe(input);
    expect(document.querySelector(".pult-search-flash")).toBeNull();
    expect(screen.getByTestId("location").dataset.anchor).toBe("Theme");
  });

  it.each([false, true])(
    "сохраняет фокус после клика и завершения подсветки при уменьшении движения = %s",
    (reduce) => {
      renderSidebar();
      render(
        <SettingsWithControl label="Theme">
          <button aria-label="Выбор темы" aria-haspopup="menu" />
        </SettingsWithControl>,
      );
      search("theme");
      const option = screen.getByRole("option", { name: /^Theme/ });
      const field = screen.getByRole("button", { name: "Выбор темы" });
      const row = screen
        .getByText("Theme", { selector: "p" })
        .closest("[data-settings-anchor]");
      if (!row) throw new Error("Нет строки темы");
      vi.spyOn(option, "getBoundingClientRect").mockReturnValue(
        new DOMRect(10, 10, 100, 40),
      );
      vi.spyOn(row, "getBoundingClientRect").mockReturnValue(
        new DOMRect(300, 160, 400, 40),
      );
      const query = "(prefers-reduced-motion: reduce)";
      const media = window.matchMedia(query);
      vi.spyOn(window, "matchMedia").mockReturnValue({
        ...media,
        matches: reduce,
      });
      const animation: { cancel: () => void; onfinish: (() => void) | null } = {
        cancel: vi.fn(),
        onfinish: null,
      };
      const animate = vi.fn(() => animation);
      const original = Object.getOwnPropertyDescriptor(
        HTMLElement.prototype,
        "animate",
      );
      Object.defineProperty(HTMLElement.prototype, "animate", {
        configurable: true,
        value: animate,
      });
      vi.useFakeTimers();
      try {
        fireEvent.click(option);
        expect(document.activeElement).toBe(field);
        if (reduce) {
          expect(animate).not.toHaveBeenCalled();
        } else {
          expect(animate).toHaveBeenCalledWith(
            expect.arrayContaining([
              expect.objectContaining({
                transform: "translate(-440px, -150px) scale(0.25, 1)",
              }),
            ]),
            expect.objectContaining({ duration: expect.any(Number) }),
          );
          expect(
            document.querySelector(".pult-settings-search-frame"),
          ).not.toBeNull();
          animation.onfinish?.();
        }
        vi.advanceTimersByTime(2000);
        expect(
          document.querySelector(".pult-settings-search-frame"),
        ).toBeNull();
        expect(row.classList.contains("pult-search-flash")).toBe(false);
        expect(document.activeElement).toBe(field);
        expect(field.hasAttribute("data-settings-search-focus")).toBe(true);
        field.blur();
        expect(field.hasAttribute("data-settings-search-focus")).toBe(false);
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
        if (original)
          Object.defineProperty(HTMLElement.prototype, "animate", original);
        else Reflect.deleteProperty(HTMLElement.prototype, "animate");
      }
    },
  );

  it("не меняет фокус при переходе в раздел без конкретной настройки", () => {
    renderSidebar();
    const input = search("appearance");
    input.focus();
    pressKey(input, "Enter");
    expect(screen.getByTestId("location").dataset.anchor).toBe("");
    expect(document.activeElement).toBe(input);
  });
});

describe("поле поиска настроек", () => {
  afterEach(cleanup);

  it("показывает лупу в русском интерфейсе", () => {
    renderSidebar({ language: "ru" });

    const field = screen.getByRole("combobox", { name: "Поиск по настройкам" });
    expect(
      field.parentElement
        ?.querySelector("[data-icon]")
        ?.getAttribute("data-icon"),
    ).toBe("Search");
  });
});
