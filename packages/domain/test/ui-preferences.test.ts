import { describe, expect, it } from "vitest";
import {
  getUiPreferenceDefault,
  parseUiPreferenceValue,
} from "../src/ui-preferences.js";

describe("настройки внешнего вида", () => {
  it("оставляет английский по умолчанию и принимает только доступные языки", () => {
    const key = "appearance.language";
    expect(getUiPreferenceDefault(key)).toBe("en");
    for (const value of ["en", "ru"]) {
      expect(parseUiPreferenceValue(key, value)).toEqual({
        success: true,
        value,
      });
    }
    for (const value of [null, "ru-RU", "auto", 1]) {
      expect(parseUiPreferenceValue(key, value).success).toBe(false);
    }
  });

  it("отклоняет размер шрифта вне допустимого диапазона и дробные значения", () => {
    expect(parseUiPreferenceValue("appearance.interfaceFontSize", 11)).toEqual(
      expect.objectContaining({ success: false }),
    );
    expect(parseUiPreferenceValue("appearance.codeFontSize", 13.5)).toEqual(
      expect.objectContaining({ success: false }),
    );
    expect(parseUiPreferenceValue("appearance.terminalFontSize", 8)).toEqual({
      success: true,
      value: 8,
    });
  });

  it("сводит пустое семейство шрифтов к null и обрезает пробелы", () => {
    expect(parseUiPreferenceValue("appearance.monoFontFamily", "   ")).toEqual({
      success: true,
      value: null,
    });
    expect(
      parseUiPreferenceValue("appearance.interfaceFontFamily", "  Inter "),
    ).toEqual({ success: true, value: "Inter" });
  });

  it("не пропускает в семейство шрифтов символы, которые ломают CSS", () => {
    expect(
      parseUiPreferenceValue(
        "appearance.interfaceFontFamily",
        "Inter; color: red",
      ),
    ).toEqual(expect.objectContaining({ success: false }));
    expect(
      parseUiPreferenceValue("appearance.promptFontFamily", "a}b{"),
    ).toEqual(expect.objectContaining({ success: false }));
  });

  it("принимает контраст только с шагом 5 в диапазоне 50–200", () => {
    expect(parseUiPreferenceValue("appearance.contrast", 135)).toEqual({
      success: true,
      value: 135,
    });
    expect(parseUiPreferenceValue("appearance.contrast", 133)).toEqual(
      expect.objectContaining({ success: false }),
    );
    expect(parseUiPreferenceValue("appearance.contrast", 205)).toEqual(
      expect.objectContaining({ success: false }),
    );
  });

  it("принимает только известные ширины колонки чата", () => {
    expect(parseUiPreferenceValue("appearance.chatWidth", "full")).toEqual({
      success: true,
      value: "full",
    });
    expect(parseUiPreferenceValue("appearance.chatWidth", "wide")).toEqual(
      expect.objectContaining({ success: false }),
    );
  });

  it("разрешает размер шрифта промпта null как следование интерфейсу", () => {
    expect(parseUiPreferenceValue("appearance.promptFontSize", null)).toEqual({
      success: true,
      value: null,
    });
  });
});

describe("размер навигатора файлов в диффе", () => {
  it("по умолчанию оба размера null, то есть размер по умолчанию", () => {
    expect(
      parseUiPreferenceValue("diffView.fileNavigatorSize", {
        stackedHeight: null,
        sideWidth: null,
      }),
    ).toEqual({
      success: true,
      value: { stackedHeight: null, sideWidth: null },
    });
  });

  it("принимает только целые пиксели в пределах и без лишних полей", () => {
    expect(
      parseUiPreferenceValue("diffView.fileNavigatorSize", {
        stackedHeight: 300,
        sideWidth: 420,
      }),
    ).toEqual({ success: true, value: { stackedHeight: 300, sideWidth: 420 } });
    for (const value of [
      { stackedHeight: 10, sideWidth: null },
      { stackedHeight: null, sideWidth: 300.5 },
      { stackedHeight: null, sideWidth: 5_000 },
      { stackedHeight: null },
      { stackedHeight: null, sideWidth: null, extra: 1 },
    ]) {
      expect(
        parseUiPreferenceValue("diffView.fileNavigatorSize", value).success,
      ).toBe(false);
    }
  });
});

describe("настройки панелей плагинов", () => {
  it("принимает ширину панели только целым числом в пределах", () => {
    expect(
      parseUiPreferenceValue("pluginPanels.paneWidths", {
        "plugin-a/detail": 420,
      }),
    ).toEqual({ success: true, value: { "plugin-a/detail": 420 } });
    expect(
      parseUiPreferenceValue("pluginPanels.paneWidths", {
        "plugin-a/detail": 120,
      }).success,
    ).toBe(false);
    expect(
      parseUiPreferenceValue("pluginPanels.paneWidths", {
        "plugin-a/detail": 400.5,
      }).success,
    ).toBe(false);
  });

  it("вид списка: убирает повторы фильтра, null значит без группировки и все элементы", () => {
    expect(
      parseUiPreferenceValue("pluginPanels.listViews", {
        "plugin-a/items": {
          sort: "created",
          groupBy: null,
          filter: ["app-1", "app-1", "app-2"],
        },
        "plugin-a/other": {
          sort: "updated",
          groupBy: "application",
          filter: null,
        },
      }),
    ).toEqual({
      success: true,
      value: {
        "plugin-a/items": {
          sort: "created",
          groupBy: null,
          filter: ["app-1", "app-2"],
        },
        "plugin-a/other": {
          sort: "updated",
          groupBy: "application",
          filter: null,
        },
      },
    });
  });

  it("вид списка отклоняет лишние поля и пустую сортировку", () => {
    expect(
      parseUiPreferenceValue("pluginPanels.listViews", {
        "plugin-a/items": { sort: "", groupBy: null, filter: null },
      }).success,
    ).toBe(false);
    expect(
      parseUiPreferenceValue("pluginPanels.listViews", {
        "plugin-a/items": {
          sort: "updated",
          groupBy: null,
          filter: null,
          extra: true,
        },
      }).success,
    ).toBe(false);
  });
});
