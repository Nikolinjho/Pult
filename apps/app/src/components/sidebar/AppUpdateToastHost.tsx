import { useEffect, useRef } from "react";
import { useAtom } from "jotai";
import { appToast } from "@/components/ui/app-toast";
import { copyToClipboardWithToast } from "@/lib/clipboard";
import { openUrlInExternalBrowser } from "@/lib/url-open-routing";
import {
  appUpdateFingerprint,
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
  const toastedVersionRef = useRef<string | null>(null);
  const version = notice?.version ?? null;
  const currentVersion = notice?.currentVersion ?? null;
  const releaseUrl = notice?.releaseUrl ?? null;
  const upgradeCommand = notice?.upgradeCommand ?? null;
  const alreadyShown = shownVersion === version;

  useEffect(() => {
    if (version !== null || toastedVersionRef.current === null) {
      return;
    }
    appToast.dismiss(appUpdateToastId(toastedVersionRef.current));
    toastedVersionRef.current = null;
  }, [version]);

  useEffect(() => {
    if (
      version === null ||
      currentVersion === null ||
      upgradeCommand === null ||
      alreadyShown
    ) {
      return;
    }
    const notice: AppUpdateNotice = {
      version,
      currentVersion,
      releaseUrl,
      upgradeCommand,
      fingerprint: appUpdateFingerprint(version),
    };
    toastedVersionRef.current = version;
    setShownVersion(version);
    appToast.message(`Вышел Pult ${version}`, {
      id: appUpdateToastId(version),
      duration: Infinity,
      description: <AppUpdateToastDescription notice={notice} />,
      action:
        upgradeCommand === ""
          ? undefined
          : {
              label: "Скопировать команду",
              onClick: () => {
                void copyToClipboardWithToast(upgradeCommand, {
                  successMessage: APP_UPDATE_COPIED_MESSAGE,
                });
              },
            },
      cancel: { label: "Пропустить версию", onClick: skip },
    });
  }, [
    version,
    currentVersion,
    releaseUrl,
    upgradeCommand,
    alreadyShown,
    setShownVersion,
    skip,
  ]);

  return null;
}
