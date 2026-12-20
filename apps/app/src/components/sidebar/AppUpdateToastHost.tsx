import { useEffect, useRef } from "react";
import { useAtom } from "jotai";
import { appToast } from "@/components/ui/app-toast";
import { copyToClipboardWithToast } from "@/lib/clipboard";
import { useTranslate, type Translate } from "@/lib/i18n";
import { openUrlInExternalBrowser } from "@/lib/url-open-routing";
import { appUpdateToastId } from "./app-update-notice-model";
import { appUpdateToastShownVersionAtom } from "./app-update-notice-preferences";
import { useAppUpdateNotice } from "./useAppUpdateNotice";
import { InstalledUpdateNotice } from "./InstalledUpdateNotice";

function AppUpdateToastDescription({
  currentVersion,
  releaseUrl,
  t,
}: {
  currentVersion: string;
  releaseUrl: string | null;
  t: Translate;
}) {
  return (
    <span>
      {t("You have {version}.").replace("{version}", currentVersion)}{" "}
      {releaseUrl === null ? null : (
        <button
          type="button"
          className="cursor-pointer underline underline-offset-2"
          onClick={() => openUrlInExternalBrowser(releaseUrl)}
        >
          {t("What's new")}
        </button>
      )}
    </span>
  );
}

export function AppUpdateToastHost() {
  const { notice, skip, systemVersion } = useAppUpdateNotice(true);
  const t = useTranslate();
  const desktop = notice?.desktop ?? false;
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
    if (
      version === toastedVersionRef.current ||
      toastedVersionRef.current === null
    ) {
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
    const showRelease = desktop && releaseUrl !== null;
    toastedVersionRef.current = version;
    setShownVersion(version);
    appToast.message(
      t("Pult {version} is available").replace("{version}", version),
      {
        id: appUpdateToastId(version),
        duration: Infinity,
        description: (
          <AppUpdateToastDescription
            currentVersion={currentVersion}
            releaseUrl={showRelease ? null : releaseUrl}
            t={t}
          />
        ),
        action: showRelease
          ? {
              label: t("Open release"),
              onClick: () => {
                void openUrlInExternalBrowser(releaseUrl);
              },
            }
          : upgradeCommand === ""
            ? undefined
            : {
                label: t("Copy command"),
                onClick: () => {
                  void copyToClipboardWithToast(upgradeCommand, {
                    successMessage: t("Command copied"),
                  });
                },
              },
        cancel: { label: t("Skip version"), onClick: skip },
      },
    );
  }, [
    version,
    currentVersion,
    releaseUrl,
    upgradeCommand,
    alreadyShown,
    setShownVersion,
    skip,
    desktop,
    t,
  ]);

  return systemVersion?.previousVersion ? (
    <InstalledUpdateNotice
      previousVersion={systemVersion.previousVersion}
      currentVersion={systemVersion.currentVersion}
    />
  ) : null;
}
