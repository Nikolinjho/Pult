import { useEffect } from "react";
import { useAtom } from "jotai";
import { appToast } from "@/components/ui/app-toast";
import { copyToClipboardWithToast } from "@/lib/clipboard";
import { openUrlInExternalBrowser } from "@/lib/url-open-routing";
import {
  appUpdateToastId,
  type AppUpdateNotice,
} from "./app-update-notice-model";
import { appUpdateToastShownVersionAtom } from "./app-update-notice-preferences";
import { useAppUpdateNotice } from "./useAppUpdateNotice";

export const APP_UPDATE_COPIED_MESSAGE = "Команда скопирована";

function AppUpdateToastDescription({ notice }: { notice: AppUpdateNotice }) {
  const { releaseUrl } = notice;
  return (
    <span>
      {`У тебя ${notice.currentVersion}. `}
      {releaseUrl === null ? null : (
        <button
          type="button"
          className="cursor-pointer underline underline-offset-2"
          onClick={() => openUrlInExternalBrowser(releaseUrl)}
        >
          Что нового
        </button>
      )}
    </span>
  );
}

export function AppUpdateToastHost() {
  const { notice, skip } = useAppUpdateNotice();
  const [shownVersion, setShownVersion] = useAtom(
    appUpdateToastShownVersionAtom,
  );
  const version = notice?.version ?? null;
  const alreadyShown = shownVersion === version;

  useEffect(() => {
    if (notice === null || alreadyShown) return;
    setShownVersion(notice.version);
    appToast.message(`Вышел Pult ${notice.version}`, {
      id: appUpdateToastId(notice.version),
      duration: Infinity,
      description: <AppUpdateToastDescription notice={notice} />,
      action:
        notice.upgradeCommand === ""
          ? undefined
          : {
              label: "Скопировать команду",
              onClick: () => {
                void copyToClipboardWithToast(notice.upgradeCommand, {
                  successMessage: APP_UPDATE_COPIED_MESSAGE,
                });
              },
            },
      cancel: { label: "Пропустить версию", onClick: skip },
    });
  }, [notice, alreadyShown, setShownVersion, skip]);

  return null;
}
