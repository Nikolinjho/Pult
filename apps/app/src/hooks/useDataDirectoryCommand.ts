import { useAppCommandHandler } from "@/components/commands/AppCommandProvider";
import { getPultDesktopInfo } from "@/lib/pult-desktop";

export function useDataDirectoryCommand(): void {
  const desktopApi = getPultDesktopInfo();
  const openDataDirectory = desktopApi?.openDataDirectory;

  useAppCommandHandler(
    "dataDirectory.open",
    () => {
      if (openDataDirectory === undefined) {
        return false;
      }
      void openDataDirectory.call(desktopApi).catch(() => undefined);
      return true;
    },
    0,
    openDataDirectory !== undefined,
  );
}
