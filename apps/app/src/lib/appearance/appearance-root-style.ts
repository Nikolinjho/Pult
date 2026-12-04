import {
  APPEARANCE_CONTRAST_LIMITS,
  APPEARANCE_FONT_SIZE_LIMITS,
  APPEARANCE_PANEL_ANIMATION_LIMITS,
  type ChatWidth,
} from "@pult/domain";
import { prependFontFamilies } from "./appearance-fonts";

export const DEFAULT_SANS_FONT_STACK = '"Inter Variable", Inter, sans-serif';
export const DEFAULT_MONO_FONT_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
export const DEFAULT_TERMINAL_FONT_STACK = `"JetBrainsMono Nerd Font Mono", "MesloLGS NF", "Symbols Nerd Font Mono", ${DEFAULT_MONO_FONT_STACK}`;

export const CHAT_COLUMN_WIDTH_PX: Record<ChatWidth, number | null> = {
  narrow: 760,
  medium: 1000,
  full: null,
};

export interface AppearanceRootValues {
  interfaceFontSize: number;
  codeFontSize: number;
  promptFontSize: number | null;
  interfaceFontFamily: string | null;
  monoFontFamily: string | null;
  promptFontFamily: string | null;
  fontSmoothing: boolean;
  chatWidth: ChatWidth;
  contrast: number;
  panelAnimationMs: number;
}

export interface AppearanceRootStyle {
  fontSize: string | null;
  properties: Record<string, string | null>;
  attributes: Record<string, boolean>;
}

export const APPEARANCE_ROOT_PROPERTIES = [
  "--font-sans",
  "--font-mono",
  "--font-terminal",
  "--pult-prompt-font-family",
  "--pult-prompt-font-size",
  "--pult-code-font-size",
  "--pult-code-line-height",
  "--pult-chat-column-width",
  "--pult-contrast",
  "--pult-panel-duration",
] as const;

export const APPEARANCE_ROOT_ATTRIBUTES = [
  "data-pult-prompt-font-family",
  "data-pult-prompt-font-size",
  "data-pult-code-font-size",
  "data-pult-font-smoothing",
] as const;

type AppearanceRootProperty = (typeof APPEARANCE_ROOT_PROPERTIES)[number];
type AppearanceRootAttribute = (typeof APPEARANCE_ROOT_ATTRIBUTES)[number];

export function codeLineHeightPx(fontSize: number): number {
  return Math.round(fontSize * 1.5);
}

export function resolveAppearanceRootStyle(
  values: AppearanceRootValues,
): AppearanceRootStyle {
  const promptFamily = prependFontFamilies(
    values.promptFontFamily,
    "var(--font-sans)",
  );
  const customCodeSize =
    values.codeFontSize !== APPEARANCE_FONT_SIZE_LIMITS.code.default;
  const chatWidthPx = CHAT_COLUMN_WIDTH_PX[values.chatWidth];
  const properties: Record<AppearanceRootProperty, string | null> = {
    "--font-sans": prependFontFamilies(
      values.interfaceFontFamily,
      DEFAULT_SANS_FONT_STACK,
    ),
    "--font-mono": prependFontFamilies(
      values.monoFontFamily,
      DEFAULT_MONO_FONT_STACK,
    ),
    "--font-terminal": prependFontFamilies(
      values.monoFontFamily,
      DEFAULT_TERMINAL_FONT_STACK,
    ),
    "--pult-prompt-font-family": promptFamily,
    "--pult-prompt-font-size":
      values.promptFontSize === null ? null : `${values.promptFontSize}px`,
    "--pult-code-font-size": customCodeSize ? `${values.codeFontSize}px` : null,
    "--pult-code-line-height": customCodeSize
      ? `${codeLineHeightPx(values.codeFontSize)}px`
      : null,
    "--pult-chat-column-width":
      values.chatWidth === "narrow"
        ? null
        : chatWidthPx === null
          ? "100%"
          : `${chatWidthPx}px`,
    "--pult-contrast":
      values.contrast === APPEARANCE_CONTRAST_LIMITS.default
        ? null
        : String(values.contrast / 100),
    "--pult-panel-duration":
      values.panelAnimationMs === APPEARANCE_PANEL_ANIMATION_LIMITS.default
        ? null
        : `${values.panelAnimationMs}ms`,
  };
  const attributes: Record<AppearanceRootAttribute, boolean> = {
    "data-pult-prompt-font-family": promptFamily !== null,
    "data-pult-prompt-font-size": values.promptFontSize !== null,
    "data-pult-code-font-size": customCodeSize,
    "data-pult-font-smoothing": values.fontSmoothing,
  };
  return {
    fontSize:
      values.interfaceFontSize === APPEARANCE_FONT_SIZE_LIMITS.interface.default
        ? null
        : `${values.interfaceFontSize}px`,
    properties,
    attributes,
  };
}

export function applyAppearanceRootStyle(
  root: HTMLElement,
  style: AppearanceRootStyle,
): void {
  if (style.fontSize === null) root.style.removeProperty("font-size");
  else root.style.setProperty("font-size", style.fontSize);
  for (const [name, value] of Object.entries(style.properties)) {
    if (value === null) root.style.removeProperty(name);
    else root.style.setProperty(name, value);
  }
  for (const [name, enabled] of Object.entries(style.attributes)) {
    root.toggleAttribute(name, enabled);
  }
}
