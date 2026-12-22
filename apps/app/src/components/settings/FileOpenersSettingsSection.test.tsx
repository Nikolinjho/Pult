// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  resetPluginSlotStoreForTest,
  setPluginSlotRegistrations,
} from "@/lib/plugin-slots";
import { LanguageContext } from "@/lib/i18n";
import { BUILT_IN_FILE_OPENER_PREFERENCE } from "@/lib/file-opener-preference";
import { FileOpenersSettingsSection } from "./FileOpenersSettingsSection";
import { makePluginRegistrationSet } from "@/test/fixtures/plugins";

function registerNotesOpener() {
  setPluginSlotRegistrations(
    "notes",
    makePluginRegistrationSet({
      fileOpeners: [
        {
          id: "editor",
          title: "Notes editor",
          extensions: ["md", "mdx"],
          component: () => null,
        },
      ],
    }),
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetPluginSlotStoreForTest();
});

describe("FileOpenersSettingsSection", () => {
  it("defaults to automatic and persists built-in, plugin, and automatic choices", async () => {
    registerNotesOpener();
    render(<FileOpenersSettingsSection />);

    expect(screen.getByText(".md files")).toBeDefined();
    expect(screen.getByText(".mdx files")).toBeDefined();
    const trigger = screen.getByRole("button", {
      name: /^Default opener for \.md files: /u,
    });
    expect(trigger.textContent).toContain("Automatic");

    await selectOption(trigger, /Built-in preview/u);
    expect(trigger.getAttribute("aria-label")).toBe(
      "Default opener for .md files: Built-in preview",
    );
    fireEvent.pointerDown(trigger, { button: 0 });
    expect(
      (
        await screen.findByRole("menuitemradio", { name: "Built-in preview" })
      ).getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen
        .getByRole("menuitemradio", { name: /^Automatic/u })
        .getAttribute("aria-checked"),
    ).toBe("false");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(storedPreference()).toEqual({
      md: BUILT_IN_FILE_OPENER_PREFERENCE,
    });

    await selectOption(trigger, /Notes editor \(notes\)/u);
    expect(storedPreference()).toEqual({ md: "notes:editor" });

    await selectOption(trigger, /Automatic/u);
    expect(storedPreference()).toEqual({});
  });

  it("показывает варианты по-русски", () => {
    registerNotesOpener();
    render(
      <LanguageContext.Provider value="ru">
        <FileOpenersSettingsSection />
      </LanguageContext.Provider>,
    );

    expect(screen.getByText("Файлы .md")).toBeDefined();
    expect(screen.getAllByText("Автоматически (Notes editor)").length).toBe(2);
  });
});

async function selectOption(trigger: HTMLElement, name: RegExp) {
  fireEvent.pointerDown(trigger, { button: 0 });
  fireEvent.click(await screen.findByRole("menuitemradio", { name }));
}

function storedPreference(): Record<string, string> {
  return JSON.parse(
    window.localStorage.getItem("pult.fileOpenerByExtension") ?? "{}",
  ) as Record<string, string>;
}
