import { useCallback, useMemo } from "react";
import { useAtom } from "jotai";
import { appToast } from "@/components/ui/app-toast";
import {
  useSystemVersion,
  useUiPreferences,
} from "@/hooks/queries/system-queries";
import {
  appUpdateToastId,
  resolveAppUpdateNotice,
  type AppUpdateNotice,
} from "./app-update-notice-model";
import { skippedAppUpdatesAtom } from "./app-update-notice-preferences";

export interface AppUpdateNoticeState {
  notice: AppUpdateNotice | null;
  skip: () => void;
}

export function useAppUpdateNotice(): AppUpdateNoticeState {
  const systemVersion = useSystemVersion().data;
  const uiPreferences = useUiPreferences().data;
  const [localSkipped, setSkipped] = useAtom(skippedAppUpdatesAtom);
  const loaded = uiPreferences !== undefined;
  const serverSkipped = uiPreferences?.preferences["sidebar.updates.skipped"];
  const skipped = useMemo(
    () => [...new Set([...localSkipped, ...(serverSkipped?.value ?? [])])],
    [localSkipped, serverSkipped],
  );
  const notice = useMemo(
    () => (loaded ? resolveAppUpdateNotice(systemVersion, skipped) : null),
    [loaded, systemVersion, skipped],
  );
  const fingerprint = notice?.fingerprint ?? null;
  const version = notice?.version ?? null;

  const skip = useCallback(() => {
    if (fingerprint === null || version === null) return;
    setSkipped((previous) =>
      previous.includes(fingerprint) ? previous : [...previous, fingerprint],
    );
    appToast.dismiss(appUpdateToastId(version));
  }, [fingerprint, version, setSkipped]);

  return { notice, skip };
}
