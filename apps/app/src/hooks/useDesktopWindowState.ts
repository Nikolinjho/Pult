import { useEffect, useState } from "react";
import type { PultDesktopWindowState } from "@pult/desktop-contract";
import {
  DEFAULT_DESKTOP_WINDOW_STATE,
  getPultDesktopInfo,
} from "@/lib/pult-desktop";

export function useDesktopWindowState(): PultDesktopWindowState {
  const [windowState, setWindowState] = useState<PultDesktopWindowState>(
    DEFAULT_DESKTOP_WINDOW_STATE,
  );

  useEffect(() => {
    const desktopApi = getPultDesktopInfo();
    let cancelled = false;

    const unsubscribe = desktopApi?.onWindowStateChange?.((nextState) => {
      setWindowState(nextState);
    });

    void desktopApi?.getWindowState?.().then((nextState) => {
      if (!cancelled) {
        setWindowState(nextState);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  return windowState;
}
