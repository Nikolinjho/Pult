// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsWithControl } from "@/components/ui/settings-section";
import { SETTINGS_SEARCH_ANCHOR_STATE_KEY } from "./settings-search";
import { useRevealSettingsSearchTarget } from "./useRevealSettingsSearchTarget";

const FLASH_CLASS = "pult-search-flash";

const scrollIntoView = vi.fn();
const originalScrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);

function SettingsPage() {
  const navigate = useNavigate();
  const [lateRowVisible, setLateRowVisible] = useState(false);
  useRevealSettingsSearchTarget();
  const openSearchResult = (anchor: string) =>
    navigate("/settings", {
      state: { [SETTINGS_SEARCH_ANCHOR_STATE_KEY]: anchor },
    });

  return (
    <>
      <button onClick={() => void openSearchResult("Theme")}>
        Open Theme result
      </button>
      <button onClick={() => void openSearchResult("Microphone")}>
        Open Microphone result
      </button>
      <button onClick={() => void navigate("/settings/appearance")}>
        Leave
      </button>
      <button onClick={() => void navigate(-1)}>Back</button>
      <button onClick={() => setLateRowVisible(true)}>Load microphones</button>
      <SettingsWithControl label="Theme">
        <button aria-label="Выбор темы" aria-haspopup="menu" />
      </SettingsWithControl>
      {lateRowVisible ? (
        <SettingsWithControl label="Microphone">
          <input aria-label="Микрофон" />
        </SettingsWithControl>
      ) : null}
    </>
  );
}

function row(label: string): HTMLElement {
  const element = screen
    .getByText(label)
    .closest<HTMLElement>("[data-settings-anchor]");
  if (element === null) throw new Error(`No settings row for ${label}`);
  return element;
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

beforeEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
  render(
    <MemoryRouter initialEntries={["/settings"]}>
      <SettingsPage />
    </MemoryRouter>,
  );
});

afterEach(() => {
  cleanup();
  scrollIntoView.mockReset();
  if (originalScrollIntoView === undefined) {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  } else {
    Object.defineProperty(
      Element.prototype,
      "scrollIntoView",
      originalScrollIntoView,
    );
  }
});

describe("useRevealSettingsSearchTarget", () => {
  it("scrolls to the setting a search result names and flashes it", () => {
    click("Open Theme result");

    expect(scrollIntoView.mock.contexts).toEqual([row("Theme")]);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(row("Theme").classList.contains(FLASH_CLASS)).toBe(true);
  });

  it("waits for a setting that renders after its data loads", async () => {
    click("Open Microphone result");
    expect(scrollIntoView).not.toHaveBeenCalled();

    click("Load microphones");
    await vi.waitFor(() => {
      expect(scrollIntoView.mock.contexts).toEqual([row("Microphone")]);
    });
    expect(document.activeElement).toBe(screen.getByLabelText("Микрофон"));
    expect(row("Microphone").classList.contains(FLASH_CLASS)).toBe(true);
    expect(row("Theme").classList.contains(FLASH_CLASS)).toBe(false);
  });

  it("пропускает скрытые и отключённые действия и фокусирует доступное поле без ввода", () => {
    const onChange = vi.fn();
    render(
      <SettingsWithControl label="Microphone">
        <fieldset disabled>
          <input />
        </fieldset>
        <button aria-disabled="true">Удалить</button>
        <button hidden>Скрыть</button>
        <div style={{ display: "none" }}>
          <input />
        </div>
        <input type="hidden" />
        <input tabIndex={-1} />
        <textarea defaultValue="Голос" onChange={onChange} />
      </SettingsWithControl>,
    );
    click("Open Microphone result");
    const field = screen.getByDisplayValue("Голос");
    expect(document.activeElement).toBe(field);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("переводит фокус со строки на поле, когда оно становится доступным", async () => {
    const { rerender } = render(
      <SettingsWithControl label="Microphone">
        <input aria-label="Громкость" disabled />
      </SettingsWithControl>,
    );
    click("Open Microphone result");
    expect(document.activeElement).toBe(row("Microphone"));
    rerender(
      <SettingsWithControl label="Microphone">
        <input aria-label="Громкость" />
      </SettingsWithControl>,
    );
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText("Громкость"));
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(row("Microphone").hasAttribute("tabindex")).toBe(false);
  });

  it("не перехватывает фокус после ухода со строки во время загрузки", async () => {
    const { rerender } = render(
      <SettingsWithControl label="Microphone">
        <input disabled />
      </SettingsWithControl>,
    );
    click("Open Microphone result");
    const next = screen.getByRole("button", { name: "Leave" });
    next.focus();
    rerender(
      <SettingsWithControl label="Microphone">
        <input />
      </SettingsWithControl>,
    );
    await Promise.resolve();
    expect(document.activeElement).toBe(next);
    expect(row("Microphone").hasAttribute("tabindex")).toBe(false);
  });

  it("не фокусирует одиночную кнопку действия и сохраняет исходные атрибуты строки", () => {
    render(
      <div
        data-settings-anchor="Microphone"
        role="group"
        aria-label="Звук"
        tabIndex={-1}
      >
        <button>Удалить</button>
      </div>,
    );
    const group = screen.getByRole("group", { name: "Звук" });
    click("Open Microphone result");
    expect(document.activeElement).toBe(group);
    group.blur();
    expect(group.getAttribute("tabindex")).toBe("-1");
    expect(group.getAttribute("aria-label")).toBe("Звук");
    expect(group.hasAttribute("data-settings-search-focus")).toBe(false);
  });

  it("дожидается видимой строки после скрытого состояния", async () => {
    const { rerender } = render(
      <div data-settings-anchor="Microphone" hidden>
        <select />
      </div>,
    );
    click("Open Microphone result");
    expect(scrollIntoView).not.toHaveBeenCalled();
    rerender(
      <div data-settings-anchor="Microphone">
        <select />
      </div>,
    );
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole("combobox"));
    });
  });

  it("отменяет ожидание при переходе к другому результату", async () => {
    click("Open Microphone result");
    click("Open Theme result");
    click("Load microphones");
    await Promise.resolve();
    expect(scrollIntoView.mock.contexts).toEqual([row("Theme")]);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Выбор темы" }),
    );
  });

  it("leaves the page alone when going back to a search result", () => {
    click("Open Theme result");
    click("Leave");
    scrollIntoView.mockClear();
    row("Theme").classList.remove(FLASH_CLASS);

    click("Back");

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(row("Theme").classList.contains(FLASH_CLASS)).toBe(false);
  });
});
