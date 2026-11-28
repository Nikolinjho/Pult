import { useAppCommandHandler } from "@/components/commands/AppCommandProvider";
import { getPultDesktopInfo } from "@/lib/pult-desktop";

export function useWindowReloadCommand(): void {
  const desktopApi = getPultDesktopInfo();
  const reloadWindow = desktopApi?.reloadWindow;

  useAppCommandHandler(
    "window.reload",
    () => {
      if (reloadWindow === undefined) {
        return false;
      }
      reloadWindow.call(desktopApi);
      return true;
    },
    0,
    reloadWindow !== undefined,
  );
}
