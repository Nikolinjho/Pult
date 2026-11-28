import { useEffect } from "react";
import { getPultDesktopInfo } from "@/lib/pult-desktop";
import { useThemePreference } from "./useTheme";

export function useDesktopThemeSync(): void {
  const themePreference = useThemePreference();
  useEffect(() => {
    const desktopApi = getPultDesktopInfo();
    desktopApi?.setTheme(themePreference);
  }, [themePreference]);
}
