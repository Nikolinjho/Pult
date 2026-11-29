import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import type { SystemVersionResponse } from "@pult/server-contract";
import { Button } from "@pult/shared-ui/button";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarProvider,
} from "@/components/ui/sidebar";
import {
  systemVersionQueryKey,
  uiPreferencesQueryKey,
} from "@/hooks/queries/query-keys";
import { appUpdateToastShownVersionAtom } from "./app-update-notice-preferences";
import { AppUpdateToastHost } from "./AppUpdateToastHost";
import { SidebarUpdateNotice } from "./SidebarUpdateNotice";

export default { title: "sidebar/Update notice" };

function makeVersion(latest: string): SystemVersionResponse {
  return {
    currentCommit: null,
    installKind: "source",
    currentVersion: "0.51.0",
    latestVersion: latest,
    source: "github",
    releaseUrl: `https://github.com/get-pult/pult/releases/tag/v${latest}`,
    updateAvailable: true,
    isDevelopment: false,
    upgradeCommand: `git fetch --tags && git checkout v${latest} && node scripts/reinstall-pult.mjs`,
  };
}

function UpdateNoticeStage({ withToast }: { withToast: boolean }) {
  const queryClient = useQueryClient();
  const setShown = useSetAtom(appUpdateToastShownVersionAtom);
  const [latest, setLatest] = useState("0.52.0");
  const [seededVersion, setSeededVersion] = useState<string | null>(null);
  const ready = seededVersion === latest;

  useEffect(() => {
    setShown(null);
    queryClient.setQueryData(uiPreferencesQueryKey(), { preferences: {} });
    queryClient.setQueryData(systemVersionQueryKey(), makeVersion(latest));
    queueMicrotask(() => setSeededVersion(latest));
  }, [latest, queryClient, setShown]);

  return (
    <div className="flex flex-col gap-4 p-6">
      <SidebarProvider className="min-h-0 w-72">
        <div className="w-72 rounded-lg border border-sidebar-border bg-sidebar">
          <SidebarFooter className="w-full justify-center pl-(--pult-frame-footer-inset) pointer-fine:[&_[data-sidebar=menu-button]]:size-(--pult-title-bar-control-size) [&_[data-sidebar=menu-button]]:ring-inset">
            <SidebarMenu className="flex-row items-center gap-1">
              {ready ? <SidebarUpdateNotice /> : null}
            </SidebarMenu>
          </SidebarFooter>
        </div>
        {ready && withToast ? <AppUpdateToastHost /> : null}
      </SidebarProvider>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setLatest("0.53.0")}>
          Выйдет 0.53.0
        </Button>
      </div>
    </div>
  );
}

export const Badge = () => <UpdateNoticeStage withToast={false} />;

export const BadgeAndToast = () => <UpdateNoticeStage withToast />;
