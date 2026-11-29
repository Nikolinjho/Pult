import { useCallback } from "react";
import { useAtom } from "jotai";
import { appToast } from "@/components/ui/app-toast";
import { useSystemVersion } from "@/hooks/queries/system-queries";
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
  const [skipped, setSkipped] = useAtom(skippedAppUpdatesAtom);
  const notice = resolveAppUpdateNotice(systemVersion, skipped);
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
