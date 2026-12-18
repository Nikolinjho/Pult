import { useCallback, useMemo } from "react";
import { useAtom, useSetAtom } from "jotai";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { SystemVersionResponse } from "@pult/server-contract";
import { hydrateSystemVersionCache } from "@/hooks/cache-owners/system-version-cache-owner";
import { sdk } from "@/lib/sdk";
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
import {
  skippedAppUpdatesAtom,
  appUpdateToastShownVersionAtom,
} from "./app-update-notice-preferences";

export interface AppUpdateNoticeState {
  notice: AppUpdateNotice | null;
  skip: () => void;
  systemVersion: SystemVersionResponse | undefined;
  checking: boolean;
  failed: boolean;
}

export function useCheckForAppUpdates() {
  const queryClient = useQueryClient();
  const setShown = useSetAtom(appUpdateToastShownVersionAtom);
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: () => sdk.system.version({ force: true }),
    onSuccess(version) {
      if (version.latestVersion === null) return;
      if (version.updateAvailable) setShown(version.latestVersion);
      hydrateSystemVersionCache({ queryClient, version });
    },
  });
}

export function useAppUpdateNotice(poll = false): AppUpdateNoticeState {
  const {
    data: systemVersion,
    isFetching,
    isError,
  } = useSystemVersion({ poll });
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

  return { notice, skip, systemVersion, checking: isFetching, failed: isError };
}
