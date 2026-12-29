import { useId, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@pult/shared-ui/popover";
import { Switch } from "@pult/shared-ui/switch";
import {
  SIDEBAR_FOOTER_ACTION_CLASS,
  SIDEBAR_SUCCESS_STATUS_DOT_CLASS,
} from "@pult/shared-ui/sidebar-row-classes";
import { CopyButton } from "@/components/ui/copy-button";
import { EventCodeBlock } from "@/components/ui/event-code-block";
import { SidebarMenuButton } from "@/components/ui/sidebar.js";
import { useUpdateGeneralSettings } from "@/hooks/mutations/settings-mutations";
import { useSystemConfig } from "@/hooks/queries/system-queries";
import { useLanguage, useTranslate } from "@/lib/i18n";
import { getPultDesktopInfo } from "@/lib/pult-desktop";
import { openUrlInExternalBrowser } from "@/lib/url-open-routing";
import { resolveAppUpdateNotice } from "./app-update-notice-model";
import { installedChangesOpenAtom } from "./app-update-notice-preferences";
import {
  UpdateProgressIndicator,
  UpdateProgressSteps,
  updateProgressStatus,
} from "./SidebarUpdateProgress";
import { useDesktopUpdateProgress } from "./useDesktopUpdateProgress";
import {
  useAppUpdateNotice,
  useCheckForAppUpdates,
} from "./useAppUpdateNotice";

export function SidebarUpdateNotice() {
  const { notice, skip, systemVersion, checking, failed } =
    useAppUpdateNotice();
  const check = useCheckForAppUpdates();
  const setChangesOpen = useSetAtom(installedChangesOpenAtom);
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const candidatesId = useId();
  const generalSettings = useSystemConfig().data?.generalSettings;
  const updateSettings = useUpdateGeneralSettings();
  const t = useTranslate();
  const language = useLanguage();
  const desktop = getPultDesktopInfo();
  const current = systemVersion?.currentVersion ?? desktop?.version;
  const available = notice ?? resolveAppUpdateNotice(systemVersion, []);
  const releaseUrl = systemVersion?.releaseUrl;
  const progress = useDesktopUpdateProgress();
  const updating =
    progress !== null && progress.phase !== "failed" ? progress : null;
  const failure =
    progress?.phase === "failed" && progress.version === available?.version
      ? progress
      : null;
  const shown = updating ?? failure;
  const label = shown
    ? updateProgressStatus(shown, t)
    : notice
      ? t("Update {version}").replace("{version}", notice.version)
      : t("Updates");
  const busy = checking || check.isPending || updateSettings.isPending;
  const checkFailed =
    failed ||
    check.isError ||
    (check.isSuccess && check.data.latestVersion === null) ||
    systemVersion?.latestVersion == null;
  const canInstall =
    available?.desktop &&
    desktop?.platform === "macos" &&
    desktop.version === current;
  const install = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async () => {
      if (!desktop || !available)
        throw new Error(
          t("Update failed. Open the release to install it manually."),
        );
      return desktop.installUpdate(available.version, language);
    },
  });
  const installing = install.isPending || updating !== null;
  const installFailed = install.isError || failure !== null;
  function status() {
    if (systemVersion?.isDevelopment)
      return t("Update checks are disabled in development builds.");
    if (updating) return updateProgressStatus(updating, t);
    if (install.isPending) return t("Preparing update…");
    if (busy) return t("Checking for updates…");
    if (failure) return updateProgressStatus(failure, t);
    if (install.isError)
      return t("Update failed. Open the release to install it manually.");
    if (checkFailed) return t("Could not check for updates. Try again.");
    if (available)
      return t("Pult {version} is available").replace(
        "{version}",
        available.version,
      );
    return t("No updates available");
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <SidebarMenuButton
          aria-label={label}
          tooltip={{ children: label, hidden: false, side: "top" }}
          data-testid="sidebar-update-badge"
          data-update-available={notice !== null}
          className={cn(
            SIDEBAR_FOOTER_ACTION_CLASS,
            "relative",
            (progress?.phase === "downloading" ||
              progress?.phase === "waiting") &&
              "w-14! justify-center gap-1 px-1",
            (notice || shown) &&
              "bg-sidebar-accent text-sidebar-foreground [&>[data-icon-root]]:opacity-100",
          )}
        >
          {shown ? (
            <UpdateProgressIndicator progress={shown} />
          ) : (
            <Icon name="Download" />
          )}
          {notice && !shown && (
            <span
              data-testid="sidebar-update-dot"
              aria-hidden="true"
              className={cn(
                SIDEBAR_SUCCESS_STATUS_DOT_CLASS,
                "pointer-events-none absolute top-0.5 right-0.5 size-2 bg-attention ring-1 ring-sidebar max-md:pointer-coarse:size-2",
              )}
            />
          )}
          <span className="sr-only">{label}</span>
        </SidebarMenuButton>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        mobileTitle={t("Pult updates")}
        autoFocusRef={cardRef}
        data-testid="sidebar-update-card"
        className="w-76 p-3 text-xs max-md:pointer-coarse:px-4 max-md:pointer-coarse:pb-4"
      >
        <div
          ref={cardRef}
          tabIndex={-1}
          className="flex flex-col gap-2 outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">
              {current ? `Pult ${current}` : "Pult"}
            </span>
            {releaseUrl && (
              <button
                type="button"
                className="cursor-pointer underline decoration-muted-foreground/60 underline-offset-3 hover:decoration-current max-md:pointer-coarse:py-2"
                onClick={() => openUrlInExternalBrowser(releaseUrl)}
              >
                {systemVersion?.installKind === "desktop" ||
                systemVersion?.previousVersion
                  ? t("Open release")
                  : t("What's new")}
              </button>
            )}
          </div>
          {systemVersion?.previousVersion && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setOpen(false);
                setChangesOpen(true);
              }}
            >
              {t("What's new")}
              <span className="truncate text-muted-foreground">
                {systemVersion.previousVersion} → {systemVersion.currentVersion}
              </span>
            </Button>
          )}
          <p role="status" className="text-muted-foreground">
            {status()}
          </p>
          {updating && <UpdateProgressSteps progress={updating} />}
          {available?.desktop &&
            releaseUrl &&
            !updating &&
            (!canInstall || installFailed) && (
              <p className="text-muted-foreground">
                {t(
                  "Download the DMG from the release. Wait for threads to finish, quit Pult, then replace the app.",
                )}
              </p>
            )}
          {available &&
            !available.desktop &&
            available.upgradeCommand !== "" && (
              <div className="relative">
                <EventCodeBlock className="pr-9">
                  {available.upgradeCommand}
                </EventCodeBlock>
                <CopyButton
                  text={available.upgradeCommand}
                  successMessage={t("Command copied")}
                  label={t("Copy command")}
                  className="absolute top-1 right-1"
                />
              </div>
            )}
          {canInstall && !updating && (
            <Button
              size="sm"
              disabled={busy || installing}
              onClick={() => install.mutate()}
            >
              {installFailed ? t("Try again") : t("Update Pult")}
            </Button>
          )}
          {!systemVersion?.isDevelopment && !updating && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || installing}
              onClick={() => {
                install.reset();
                check.mutate();
              }}
            >
              {t("Check for updates")}
            </Button>
          )}
          {notice && !updating && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || installing}
              onClick={() => {
                setOpen(false);
                skip();
              }}
            >
              {t("Skip version")}
            </Button>
          )}
          {!systemVersion?.isDevelopment && !updating && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="min-w-0">
                <span id={candidatesId}>{t("Get release candidates")}</span>
                <p
                  id={`${candidatesId}-hint`}
                  className="text-muted-foreground"
                >
                  {t("Test builds that come out before a regular release.")}
                </p>
              </div>
              <Switch
                aria-labelledby={candidatesId}
                aria-describedby={`${candidatesId}-hint`}
                checked={generalSettings?.releaseCandidates ?? false}
                disabled={generalSettings === undefined || busy || installing}
                onCheckedChange={(releaseCandidates) => {
                  install.reset();
                  updateSettings.mutate(
                    { releaseCandidates },
                    { onSuccess: () => check.mutate() },
                  );
                }}
              />
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
