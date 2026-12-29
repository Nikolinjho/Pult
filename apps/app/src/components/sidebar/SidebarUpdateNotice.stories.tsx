import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import type {
  PultDesktopApi,
  PultDesktopUpdateProgress,
} from "@pult/desktop-contract";
import type { SystemVersionResponse } from "@pult/server-contract";
import { Button } from "@pult/shared-ui/button";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarProvider,
} from "@/components/ui/sidebar";
import {
  systemConfigQueryKey,
  systemVersionQueryKey,
  uiPreferencesQueryKey,
} from "@/hooks/queries/query-keys";
import { PluginSidebarFooterItems } from "@/components/plugin/PluginSidebarFooterItems";
import { LanguageContext } from "@/lib/i18n";
import { makeSystemConfig } from "@/test/fixtures/system-config";
import { defaultAppSettings } from "@pult/domain";
import { appUpdateToastShownVersionAtom } from "./app-update-notice-preferences";
import { createStoryDesktopApi } from "../../../.ladle/story-desktop";
import { AppUpdateToastHost } from "./AppUpdateToastHost";
import { SidebarUpdateNotice } from "./SidebarUpdateNotice";

export default { title: "sidebar/Update notice" };

type InstallKind = SystemVersionResponse["installKind"];

function makeVersion(
  latest: string,
  installKind: InstallKind,
): SystemVersionResponse {
  return {
    currentCommit: null,
    installKind,
    currentVersion: "0.51.0",
    latestVersion: latest,
    source: "github",
    releaseUrl: `https://github.com/get-pult/pult/releases/tag/v${latest}`,
    updateAvailable: true,
    isDevelopment: false,
    upgradeCommand:
      installKind === "desktop"
        ? ""
        : `git fetch --tags && git checkout v${latest} && node scripts/reinstall-pult.mjs`,
  };
}

function UpdateNoticeStage({
  withToast,
  installKind = "source",
  version = "0.52.0",
  releaseCandidates = false,
}: {
  withToast: boolean;
  installKind?: InstallKind;
  version?: string;
  releaseCandidates?: boolean;
}) {
  const queryClient = useQueryClient();
  const setShown = useSetAtom(appUpdateToastShownVersionAtom);
  const [latest, setLatest] = useState(version);
  const [seededVersion, setSeededVersion] = useState<string | null>(null);
  const ready = seededVersion === latest;

  useEffect(() => {
    setShown(null);
    queryClient.setQueryData(uiPreferencesQueryKey(), { preferences: {} });
    queryClient.setQueryData(
      systemConfigQueryKey(),
      makeSystemConfig({
        generalSettings: { ...defaultAppSettings, releaseCandidates },
      }),
    );
    queryClient.setQueryData(
      systemVersionQueryKey(),
      makeVersion(latest, installKind),
    );
    queueMicrotask(() => setSeededVersion(latest));
  }, [installKind, latest, queryClient, releaseCandidates, setShown]);

  return (
    <div className="flex flex-col gap-4 p-6">
      <SidebarProvider className="min-h-0 w-72">
        <div className="w-72 rounded-lg border border-sidebar-border bg-sidebar">
          <SidebarFooter className="w-full justify-center pl-(--pult-frame-footer-inset) pointer-fine:[&_[data-sidebar=menu-button]]:size-(--pult-title-bar-control-size) [&_[data-sidebar=menu-button]]:ring-inset">
            <SidebarMenu className="flex-row items-center gap-1">
              {ready ? (
                <PluginSidebarFooterItems
                  beforeMore={<SidebarUpdateNotice />}
                  onCustomize={() => {}}
                  activeDisclosureKey={null}
                  onDisclosureCommand={() => {}}
                  builtInActions={[
                    { id: "settings", onActivate: () => {} },
                    { id: "mobile", onActivate: () => {} },
                  ]}
                />
              ) : null}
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

export const Candidate = () => (
  <LanguageContext.Provider value="ru">
    <div className="flex min-h-120 flex-col justify-end">
      <UpdateNoticeStage
        withToast={false}
        installKind="desktop"
        version="0.52.0-rc.2"
        releaseCandidates
      />
    </div>
  </LanguageContext.Provider>
);

const VERSION = "0.52.0";
const TOTAL_BYTES = 165_000_000;
const download = (percent: number): PultDesktopUpdateProgress => ({
  phase: "downloading",
  version: VERSION,
  receivedBytes: Math.round((TOTAL_BYTES * percent) / 100),
  totalBytes: TOTAL_BYTES,
});
const waiting = (titles: string[]): PultDesktopUpdateProgress => ({
  phase: "waiting",
  version: VERSION,
  threads: titles.map((title, index) => ({ id: `thr_${index}`, title })),
});
const THREADS = [
  "Каталог · фильтры на узком экране",
  "Корзина · пересчёт скидки после смены количества товаров",
  "Поиск · подсказки",
  "Отчёты · экспорт",
  "Профиль · аватар",
];
const PHASES: readonly [string, PultDesktopUpdateProgress][] = [
  ["Подготовка", { phase: "preparing", version: VERSION }],
  ["Загрузка", download(41)],
  ["Проверка", { phase: "verifying", version: VERSION }],
  ["Ожидание", waiting(THREADS)],
  ["Перезапуск", { phase: "restarting", version: VERSION }],
  ["Сбой загрузки", { phase: "failed", version: VERSION, step: "downloading" }],
];

function createUpdateSimulation() {
  const listeners = new Set<(progress: PultDesktopUpdateProgress) => void>();
  let timers: ReturnType<typeof setTimeout>[] = [];
  const publish = (progress: PultDesktopUpdateProgress) => {
    for (const listener of listeners) listener(progress);
  };
  const show = (progress: PultDesktopUpdateProgress) => {
    timers.forEach(clearTimeout);
    timers = [];
    publish(progress);
  };
  const run = () => {
    show({ phase: "preparing", version: VERSION });
    const at = (delay: number, progress: PultDesktopUpdateProgress) =>
      timers.push(setTimeout(() => publish(progress), delay));
    for (let percent = 0; percent <= 100; percent += 2)
      at(800 + percent * 50, download(percent));
    at(6200, { phase: "verifying", version: VERSION });
    at(8200, waiting(THREADS));
    at(11200, waiting(THREADS.slice(0, 2)));
    at(13200, waiting(THREADS.slice(0, 1)));
    at(15200, { phase: "restarting", version: VERSION });
  };
  const api: PultDesktopApi = {
    ...createStoryDesktopApi(null),
    version: "0.51.0",
    async installUpdate() {
      run();
      return "started";
    },
    async getUpdateProgress() {
      return null;
    },
    onUpdateProgress(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { api, show };
}

export const Progress = () => {
  const [simulation] = useState(() => {
    const created = createUpdateSimulation();
    window.pultDesktop = created.api;
    return created;
  });
  useEffect(
    () => () => {
      delete window.pultDesktop;
    },
    [],
  );
  return (
    <LanguageContext.Provider value="ru">
      <div className="flex min-h-120 flex-col justify-end">
        <UpdateNoticeStage withToast={false} installKind="desktop" />
        <div className="flex flex-wrap gap-2 px-6 pb-6">
          {PHASES.map(([label, progress]) => (
            <Button
              key={label}
              size="sm"
              variant="outline"
              onClick={() => simulation.show(progress)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
    </LanguageContext.Provider>
  );
};
