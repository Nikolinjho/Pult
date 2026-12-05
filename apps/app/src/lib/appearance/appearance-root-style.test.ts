import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MONO_FONT_STACK,
  DEFAULT_SANS_FONT_STACK,
  DEFAULT_TERMINAL_FONT_STACK,
  resolveAppearanceRootStyle,
  type AppearanceRootValues,
} from "./appearance-root-style";
import { cssFontFamilies } from "./appearance-fonts";

const DEFAULTS: AppearanceRootValues = {
  interfaceFontSize: 16,
  codeFontSize: 12,
  promptFontSize: null,
  interfaceFontFamily: null,
  monoFontFamily: null,
  promptFontFamily: null,
  fontSmoothing: false,
  chatWidth: "narrow",
  contrast: 100,
  panelAnimationMs: 200,
};

const themeCss = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "../../components/ui/theme.css",
  ),
  "utf8",
);

function themeToken(name: string): string {
  const values = [...themeCss.matchAll(new RegExp(`${name}:\\s*([^;]+);`, "g"))]
    .map((match) => (match[1] ?? "").replace(/\s+/g, " ").trim())
    .filter((value) => !value.startsWith("var("));
  const value = values[0];
  if (value === undefined) throw new Error(`${name} not in theme.css`);
  return value;
}

describe("resolveAppearanceRootStyle", () => {
  it("ничего не переопределяет на корне при значениях по умолчанию", () => {
    const style = resolveAppearanceRootStyle(DEFAULTS);
    expect(style.fontSize).toBeNull();
    expect(Object.values(style.properties).every((v) => v === null)).toBe(true);
    expect(Object.values(style.attributes).some(Boolean)).toBe(false);
  });

  it("держит стеки шрифтов по умолчанию в синхроне с theme.css", () => {
    expect(themeToken("--font-sans")).toBe(DEFAULT_SANS_FONT_STACK);
    expect(themeToken("--font-mono")).toBe(DEFAULT_MONO_FONT_STACK);
    expect(themeToken("--font-terminal")).toBe(DEFAULT_TERMINAL_FONT_STACK);
  });

  it("ставит моноширинный шрифт перед стеком кода и терминала", () => {
    const style = resolveAppearanceRootStyle({
      ...DEFAULTS,
      monoFontFamily: "Fira Code",
    });
    expect(style.properties["--font-mono"]).toBe(
      `"Fira Code", ${DEFAULT_MONO_FONT_STACK}`,
    );
    expect(style.properties["--font-terminal"]).toBe(
      `"Fira Code", ${DEFAULT_TERMINAL_FONT_STACK}`,
    );
  });

  it("даёт промпту шрифт интерфейса как запасной и включает атрибут", () => {
    const style = resolveAppearanceRootStyle({
      ...DEFAULTS,
      promptFontFamily: "Iosevka",
      promptFontSize: 15,
    });
    expect(style.properties["--pult-prompt-font-family"]).toBe(
      "Iosevka, var(--font-sans)",
    );
    expect(style.properties["--pult-prompt-font-size"]).toBe("15px");
    expect(style.attributes["data-pult-prompt-font-family"]).toBe(true);
    expect(style.attributes["data-pult-prompt-font-size"]).toBe(true);
  });

  it("считает межстрочный интервал кода от размера шрифта", () => {
    const style = resolveAppearanceRootStyle({ ...DEFAULTS, codeFontSize: 14 });
    expect(style.properties["--pult-code-font-size"]).toBe("14px");
    expect(style.properties["--pult-code-line-height"]).toBe("21px");
    expect(style.attributes["data-pult-code-font-size"]).toBe(true);
  });

  it("переводит ширину чата, контраст и анимацию панелей в переменные", () => {
    const style = resolveAppearanceRootStyle({
      ...DEFAULTS,
      chatWidth: "full",
      contrast: 150,
      panelAnimationMs: 0,
      interfaceFontSize: 18,
      fontSmoothing: true,
    });
    expect(style.properties["--pult-chat-column-width"]).toBe("100%");
    expect(style.properties["--pult-contrast"]).toBe("1.5");
    expect(style.properties["--pult-panel-duration"]).toBe("0ms");
    expect(style.fontSize).toBe("18px");
    expect(style.attributes["data-pult-font-smoothing"]).toBe(true);
  });
});

describe("cssFontFamilies", () => {
  it("кавычит имена с пробелами и оставляет простые и общие имена", () => {
    expect(cssFontFamilies('Inter, "SF Mono", JetBrains Mono, Monospace')).toBe(
      'Inter, "SF Mono", "JetBrains Mono", monospace',
    );
  });

  it("выбрасывает кавычки и обратные слэши из имени", () => {
    expect(cssFontFamilies('Evil"Font\\')).toBe("EvilFont");
  });

  it("возвращает null для пустого списка", () => {
    expect(cssFontFamilies(" , ,")).toBeNull();
    expect(cssFontFamilies(null)).toBeNull();
  });
});
