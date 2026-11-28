import { useEffect, useState } from "react";
import type { PultDesktopApi, PultDesktopInfo } from "@pult/desktop-contract";
import { getPultDesktopInfo } from "@/lib/pult-desktop";

interface DesktopUpdateInfo {
  desktopApi: PultDesktopApi | null;
  desktopInfo: PultDesktopInfo | null;
  isDesktop: boolean;
}

export function useDesktopUpdateInfo(): DesktopUpdateInfo {
  const [desktopApi] = useState<PultDesktopApi | null>(() => getPultDesktopInfo());
  const [desktopInfo, setDesktopInfo] = useState<PultDesktopInfo | null>(null);

  useEffect(() => {
    const api = getPultDesktopInfo();
    if (api === null) {
      return;
    }

    let mounted = true;
    void api
      .getInfo()
      .then((info) => {
        if (mounted) {
          setDesktopInfo(info);
        }
      })
      .catch(() => undefined);
    const unsubscribe = api.onChange((info) => {
      setDesktopInfo(info);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  return { desktopApi, desktopInfo, isDesktop: desktopApi !== null };
}
