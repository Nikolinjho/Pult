// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it } from "vitest";
import { LanguageProvider } from "@/lib/LanguageProvider";
import {
  languageAtom,
  startAppearanceRootSync,
} from "@/lib/appearance/appearance-preferences";
import {
  ChatWidthSetting,
  InterfaceLanguageSetting,
} from "./AppearancePreferenceRows";
import { buildSettingsSearchItems, searchSettings } from "./settings-search";
import { SETTINGS_NAV_SECTIONS } from "./settings-sections";
import { translateRussianSetting } from "./settings-i18n";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("Язык интерфейса", () => {
  it("переводит соседнюю настройку и язык документа без перезагрузки и позволяет сбросить выбор", async () => {
    const store = createStore();
    const root = document.createElement("html");
    const stop = startAppearanceRootSync(root, store);
    try {
      render(
        <Provider store={store}>
          <LanguageProvider>
            <InterfaceLanguageSetting />
            <ChatWidthSetting />
          </LanguageProvider>
        </Provider>,
      );
      const trigger = screen.getByRole("button", {
        name: "Interface language: English",
      });
      expect(trigger.textContent).toContain("English");
      fireEvent.pointerDown(trigger, { button: 0 });
      fireEvent.click(
        await screen.findByRole("menuitemradio", { name: /Русский/u }),
      );
      expect(store.get(languageAtom)).toBe("ru");
      expect(root.lang).toBe("ru");
      expect(
        screen.getByRole("button", { name: "Язык интерфейса: Русский" }),
      ).toBe(trigger);
      expect(trigger.textContent).toContain("Русский");
      expect(
        screen.getByRole("button", { name: /^Ширина чата: /u }).textContent,
      ).toContain("Узкая");
      expect(
        trigger
          .closest("[data-settings-anchor]")
          ?.getAttribute("data-settings-anchor"),
      ).toBe("Interface language");
      fireEvent.click(
        screen.getByRole("button", { name: "Вернуть английский язык" }),
      );
      expect(root.lang).toBe("en");
      expect(trigger.textContent).toContain("English");
      act(() => store.set(languageAtom, "ru"));
      expect(trigger.textContent).toContain("Русский");
    } finally {
      stop();
    }
  });

  it("находит язык по русскому и английскому названию с одним адресом и якорем", () => {
    for (const translate of [undefined, translateRussianSetting]) {
      const items = buildSettingsSearchItems({
        conditions: new Set(),
        pluginEntries: [],
        pluginSettings: [],
        sections: SETTINGS_NAV_SECTIONS,
        translate,
      });
      for (const term of ["Русский", "ЯЗЫК", "English", "Interface language"]) {
        expect(searchSettings(term, items)[0]).toMatchObject({
          anchor: "Interface language",
          to: "/settings/appearance",
          title: translate ? "Язык интерфейса" : "Interface language",
        });
      }
    }
  });

  it("сохраняет названия проектов и неизвестные подписи", () => {
    const items = buildSettingsSearchItems({
      conditions: new Set(),
      pluginEntries: [],
      pluginSettings: [],
      sections: SETTINGS_NAV_SECTIONS,
      rows: { projects: [{ title: "Theme", keywords: [], anchor: null }] },
      translate: translateRussianSetting,
    });
    expect(items.find((item) => item.context === "Проекты")?.title).toBe(
      "Theme",
    );
    expect(translateRussianSetting("Other option")).toBe("Other option");
  });
});
