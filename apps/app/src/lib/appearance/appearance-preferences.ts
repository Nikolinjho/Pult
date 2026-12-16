import { useMemo } from "react";
import { getDefaultStore, useAtomValue } from "jotai";
import { z } from "zod";
import {
  parseUiPreferenceValue,
  type UiPreferenceKey,
  type UiPreferenceValue,
} from "@pult/domain";
import { createLastKnownCache } from "@/lib/last-known-cache";
import {
  createSyncedPreferenceAtom,
  type SyncedPreferenceAtom,
} from "@/lib/ui-preferences/synced-preference-atom";
import {
  applyAppearanceRootStyle,
  codeLineHeightPx,
  resolveAppearanceRootStyle,
  type AppearanceRootValues,
} from "./appearance-root-style";

const lastKnownAppearanceCache = createLastKnownCache({
  prefix: "pult.appearance-preference",
  version: "1",
  schema: z.unknown(),
});

function createAppearanceAtom<Key extends UiPreferenceKey>(
  key: Key,
): SyncedPreferenceAtom<Key> {
  const cacheKey = lastKnownAppearanceCache.key(key);
  return createSyncedPreferenceAtom(key, {
    read: () => {
      const stored = lastKnownAppearanceCache.read(cacheKey);
      if (stored === null) return null;
      const parsed = parseUiPreferenceValue(key, stored);
      return parsed.success ? parsed.value : null;
    },
    write: (value: UiPreferenceValue<Key>) =>
      lastKnownAppearanceCache.write(cacheKey, value),
  });
}

export const languageAtom = createAppearanceAtom("appearance.language");
export const interfaceFontSizeAtom = createAppearanceAtom(
  "appearance.interfaceFontSize",
);
export const codeFontSizeAtom = createAppearanceAtom("appearance.codeFontSize");
export const terminalFontSizeAtom = createAppearanceAtom(
  "appearance.terminalFontSize",
);
export const promptFontSizeAtom = createAppearanceAtom(
  "appearance.promptFontSize",
);
export const interfaceFontFamilyAtom = createAppearanceAtom(
  "appearance.interfaceFontFamily",
);
export const monoFontFamilyAtom = createAppearanceAtom(
  "appearance.monoFontFamily",
);
export const promptFontFamilyAtom = createAppearanceAtom(
  "appearance.promptFontFamily",
);
export const fontSmoothingAtom = createAppearanceAtom(
  "appearance.fontSmoothing",
);
export const wrapCodeAtom = createAppearanceAtom("appearance.wrapCode");
export const chatWidthAtom = createAppearanceAtom("appearance.chatWidth");
export const contrastAtom = createAppearanceAtom("appearance.contrast");
export const panelAnimationMsAtom = createAppearanceAtom(
  "appearance.panelAnimationMs",
);
export const darkPaletteAtom = createAppearanceAtom("appearance.darkPalette");

const rootStyleAtoms = {
  interfaceFontSize: interfaceFontSizeAtom,
  codeFontSize: codeFontSizeAtom,
  promptFontSize: promptFontSizeAtom,
  interfaceFontFamily: interfaceFontFamilyAtom,
  monoFontFamily: monoFontFamilyAtom,
  promptFontFamily: promptFontFamilyAtom,
  fontSmoothing: fontSmoothingAtom,
  chatWidth: chatWidthAtom,
  contrast: contrastAtom,
  panelAnimationMs: panelAnimationMsAtom,
} as const;

type JotaiStore = ReturnType<typeof getDefaultStore>;

function readRootValues(store: JotaiStore): AppearanceRootValues {
  return {
    interfaceFontSize: store.get(rootStyleAtoms.interfaceFontSize),
    codeFontSize: store.get(rootStyleAtoms.codeFontSize),
    promptFontSize: store.get(rootStyleAtoms.promptFontSize),
    interfaceFontFamily: store.get(rootStyleAtoms.interfaceFontFamily),
    monoFontFamily: store.get(rootStyleAtoms.monoFontFamily),
    promptFontFamily: store.get(rootStyleAtoms.promptFontFamily),
    fontSmoothing: store.get(rootStyleAtoms.fontSmoothing),
    chatWidth: store.get(rootStyleAtoms.chatWidth),
    contrast: store.get(rootStyleAtoms.contrast),
    panelAnimationMs: store.get(rootStyleAtoms.panelAnimationMs),
  };
}

export function startAppearanceRootSync(
  root: HTMLElement,
  store: JotaiStore = getDefaultStore(),
): () => void {
  const apply = () =>
    applyAppearanceRootStyle(
      root,
      resolveAppearanceRootStyle(readRootValues(store)),
    );
  const applyLanguage = () => {
    root.lang = store.get(languageAtom);
  };
  applyLanguage();
  apply();
  const unsubscribers = Object.values(rootStyleAtoms).map((valueAtom) =>
    store.sub(valueAtom, apply),
  );
  unsubscribers.push(store.sub(languageAtom, applyLanguage));
  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe();
  };
}

export function useCodeOverflowDefault(): "wrap" | "scroll" {
  return useAtomValue(wrapCodeAtom) ? "wrap" : "scroll";
}

export interface CodeFontMetrics {
  fontSizePx: number;
  lineHeightPx: number;
}

export function useCodeFontMetrics(): CodeFontMetrics {
  const fontSizePx = useAtomValue(codeFontSizeAtom);
  return useMemo(
    () => ({ fontSizePx, lineHeightPx: codeLineHeightPx(fontSizePx) }),
    [fontSizePx],
  );
}

export function readTerminalFontSize(): number {
  return getDefaultStore().get(terminalFontSizeAtom);
}
