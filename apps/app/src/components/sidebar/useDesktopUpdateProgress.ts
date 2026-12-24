import { useEffect, useState } from "react";
import type { PultDesktopUpdateProgress } from "@pult/desktop-contract";
import { getPultDesktopInfo } from "@/lib/pult-desktop";

export function useDesktopUpdateProgress(): PultDesktopUpdateProgress | null {
  const [progress, setProgress] = useState<PultDesktopUpdateProgress | null>(
    null,
  );

  useEffect(() => {
    const desktop = getPultDesktopInfo();
    let current = true;
    const unsubscribe = desktop?.onUpdateProgress?.((next) => {
      current = false;
      setProgress(next);
    });
    void desktop
      ?.getUpdateProgress?.()
      .then((initial) => {
        if (current) setProgress(initial);
      })
      .catch(() => undefined);
    return () => {
      current = false;
      unsubscribe?.();
    };
  }, []);

  return progress;
}
