import { lazy, Suspense, useEffect } from "react";
import { useAtom } from "jotai";
import { Button } from "@pult/shared-ui/button";
import { COARSE_POINTER_HEADER_ICON_BUTTON_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import { Icon } from "@pult/shared-ui/icon";
import { appToast } from "@/components/ui/app-toast";
import { rawStringLocalStorage } from "@/lib/browser-storage";
import { useTranslate } from "@/lib/i18n";
import { installedChangesOpenAtom } from "./app-update-notice-preferences";

const TOAST_STORAGE_KEY = "pult.appUpdate.installedToast";

const InstalledReleaseList = lazy(() => import("./InstalledReleaseList"));

export function InstalledUpdateNotice({
  previousVersion,
  currentVersion,
}: {
  previousVersion: string;
  currentVersion: string;
}) {
  const t = useTranslate();
  const [open, setOpen] = useAtom(installedChangesOpenAtom);
  const range = `${previousVersion} → ${currentVersion}`;

  useEffect(() => {
    if (rawStringLocalStorage.getItem(TOAST_STORAGE_KEY, "") === range) return;
    rawStringLocalStorage.setItem(TOAST_STORAGE_KEY, range);
    appToast.success(t("Pult updated"), {
      id: `installed-update-${currentVersion}`,
      description: range,
      action: { label: t("What's new"), onClick: () => setOpen(true) },
    });
  }, [range, currentVersion, setOpen, t]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        hideCloseButton
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <div className="flex items-center justify-between gap-2">
            <DialogTitle>{t("What's new")}</DialogTitle>
            <DialogClose asChild>
              <Button
                variant="ghost"
                size="icon"
                className={COARSE_POINTER_HEADER_ICON_BUTTON_CLASS}
                aria-label={t("Close")}
              >
                <Icon name="X" />
              </Button>
            </DialogClose>
          </div>
          <DialogDescription className="flex flex-wrap items-center gap-2">
            <Icon
              name="CircleCheck"
              className="size-4 text-success-foreground"
              aria-hidden
            />
            <span className="font-medium text-foreground">
              {t("Pult updated")}
            </span>
            <span className="ml-auto rounded-md bg-muted px-2 py-1 text-xs tabular-nums">
              {range}
            </span>
          </DialogDescription>
        </DialogHeader>
        <Suspense fallback={<p role="status">{t("Loading release notes…")}</p>}>
          <InstalledReleaseList
            open={open}
            previousVersion={previousVersion}
            currentVersion={currentVersion}
          />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}
