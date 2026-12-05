import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import type { AppTheme } from "@pult/domain";
import {
  systemThemeQueryOptions,
  useSystemConfig,
} from "@/hooks/queries/system-queries";
import { refreshThemeColorMeta, usePreferredTheme } from "@/hooks/useTheme";
import { darkPaletteAtom } from "@/lib/appearance/appearance-preferences";
import { applyResolvedCodeTheme } from "@/lib/code-theme";
import {
  applyAppThemeCss,
  getAppThemeEpoch,
  resolveAppThemeCss,
  subscribeAppThemeChange,
} from "@/lib/themes";

export function resolveDarkPaletteId(
  appearance: Pick<AppTheme, "themeId"> | undefined,
  darkPalette: string | null,
  mode: "light" | "dark",
): string | null {
  if (appearance === undefined || mode !== "dark" || darkPalette === null) {
    return null;
  }
  return darkPalette === appearance.themeId ? null : darkPalette;
}

export function useAppTheme(): void {
  const { data } = useSystemConfig();
  const preferredTheme = usePreferredTheme();
  const darkPalette = useAtomValue(darkPaletteAtom);
  const darkPaletteId = resolveDarkPaletteId(
    data?.appearance,
    darkPalette,
    preferredTheme,
  );
  const darkPaletteQuery = useQuery({
    ...systemThemeQueryOptions(darkPaletteId ?? ""),
    enabled: darkPaletteId !== null,
  });
  const appearance =
    darkPaletteId === null
      ? data?.appearance
      : (darkPaletteQuery.data ??
        (darkPaletteQuery.isError ? data?.appearance : undefined));
  const css = appearance ? resolveAppThemeCss(appearance) : null;

  useLayoutEffect(() => {
    if (appearance?.resolvedCodeTheme === undefined) return;
    applyResolvedCodeTheme(appearance.resolvedCodeTheme);
  }, [appearance?.resolvedCodeTheme]);

  useEffect(() => {
    if (css === null) return;
    applyAppThemeCss(css);
    refreshThemeColorMeta();
  }, [css]);
}

export function useAppThemeEpoch(): number {
  return useSyncExternalStore(
    subscribeAppThemeChange,
    getAppThemeEpoch,
    getAppThemeEpoch,
  );
}
