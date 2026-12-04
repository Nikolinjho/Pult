import { describe, expect, it } from "vitest";
import { parseUiPreferenceValue } from "../src/ui-preferences.js";

describe("настройки внешнего вида", () => {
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
