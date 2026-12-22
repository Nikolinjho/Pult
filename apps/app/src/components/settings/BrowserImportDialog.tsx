import { useEffect, useRef, useState } from "react";
import type { PultDesktopBrowserApi } from "@pult/desktop-contract";
import {
  DESKTOP_BROWSER_IMPORT_FAILURE_COPY,
  isRetryableDesktopBrowserImportReason,
  type DesktopBrowserImportOutcome,
  type DesktopBrowserImportSource,
} from "@pult/host-daemon-contract";
import { Button } from "@pult/shared-ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import { cn } from "@pult/shared-ui/lib/utils";
import { BrowserSourceIcon } from "./BrowserSourceIcon";
import {
  canCloseDialog,
  failedDialogStep,
  formatCookieCount,
  initialDialogStep,
  preferredSourceProfileDirectory,
  refreshedDialogStep,
  type BrowserImportDialogStep,
} from "./browser-import-wizard";
import { fillTemplate, useLanguage, useTranslate } from "@/lib/i18n";

export interface BrowserImportDialogProps {
  source: DesktopBrowserImportSource;
  desktopBrowser: PultDesktopBrowserApi;
  onClose: () => void;
  onImported: (
    source: DesktopBrowserImportSource,
    profileName: string,
    outcome: DesktopBrowserImportOutcome & { ok: true },
  ) => void;
}

const TILE_CLASS =
  "flex w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-state-hover";
const TILE_SELECTED_CLASS =
  "border-surface-selected-border bg-surface-selected";
const TILE_IDLE_CLASS = "border-border";

export function BrowserImportDialog({
  source: initialSource,
  desktopBrowser,
  onClose,
  onImported,
}: BrowserImportDialogProps) {
  const t = useTranslate();
  const language = useLanguage();
  const [source, setSource] = useState(initialSource);
  const [step, setStep] = useState<BrowserImportDialogStep>(() =>
    initialDialogStep(initialSource),
  );
  const [sourceProfileDirectory, setSourceProfileDirectory] = useState<
    string | null
  >(() => preferredSourceProfileDirectory(null, initialSource));
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const selectedProfile = source.profiles.find(
    (profile) => profile.directory === sourceProfileDirectory,
  );

  const runImport = () => {
    if (
      sourceProfileDirectory === null ||
      selectedProfile === undefined ||
      !desktopBrowser.importCookies
    ) {
      setStep({ step: "blocked", reason: "unknownSourceProfile" });
      return;
    }
    const profileName = selectedProfile.name;
    setStep({ step: "importing" });
    desktopBrowser
      .importCookies({
        sourceId: source.id,
        sourceProfileDirectory,
      })
      .then((outcome) => {
        if (!mounted.current) return;
        if (outcome.ok) {
          onImported(source, profileName, outcome);
          onClose();
          return;
        }
        setStep(failedDialogStep(outcome.reason));
      })
      .catch(() => {
        if (mounted.current) setStep({ step: "blocked", reason: "readFailed" });
      });
  };

  const recheck = () => {
    if (!desktopBrowser.listImportSources) return;
    const previous = step;
    setStep({ step: "checking" });
    desktopBrowser
      .listImportSources()
      .then((result) => {
        if (!mounted.current) return;
        const refreshed = result.sources.find(
          (candidate) => candidate.id === source.id,
        );
        if (refreshed) {
          setSource(refreshed);
          setSourceProfileDirectory((current) =>
            preferredSourceProfileDirectory(current, refreshed),
          );
        }
        setStep(refreshedDialogStep(refreshed, previous));
      })
      .catch(() => {
        if (mounted.current) setStep({ step: "blocked", reason: "readFailed" });
      });
  };

  const closable = canCloseDialog(step);
  const title = (text: string) => (
    <DialogTitle className="flex items-center gap-2.5">
      <BrowserSourceIcon source={source} className="size-5 rounded-[5px]" />
      {text}
    </DialogTitle>
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && closable) onClose();
      }}
    >
      <DialogContent
        hideCloseButton={!closable}
        onEscapeKeyDown={(event) => {
          if (!closable) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (!closable) event.preventDefault();
        }}
      >
        {step.step === "fullDiskAccess" ? (
          <>
            <DialogHeader>
              {title(
                fillTemplate(t("Allow Full Disk Access for {name}"), {
                  name: source.name,
                }),
              )}
              <DialogDescription>
                {fillTemplate(
                  t(
                    "{name} keeps its cookies in a protected folder. Turn on Full Disk Access for Pult in System Settings → Privacy & Security, then come back. You can turn it off again after the import.",
                  ),
                  { name: source.name },
                )}
              </DialogDescription>
            </DialogHeader>
            {step.checked ? (
              <p className="text-xs text-destructive-text">
                {t(
                  "Full Disk Access is still off. macOS may require quitting and reopening Pult before the grant applies.",
                )}
              </p>
            ) : null}
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                {t("Cancel")}
              </Button>
              {desktopBrowser.openFullDiskAccessSettings ? (
                <Button
                  variant="outline"
                  onClick={() => desktopBrowser.openFullDiskAccessSettings?.()}
                >
                  {t("Open System Settings")}
                </Button>
              ) : null}
              <Button onClick={recheck}>{t("I've turned it on")}</Button>
            </DialogFooter>
          </>
        ) : step.step === "checking" ? (
          <DialogHeader>
            {title(fillTemplate(t("Checking {name}…"), { name: source.name }))}
            <DialogDescription>
              {t("This only takes a moment.")}
            </DialogDescription>
          </DialogHeader>
        ) : step.step === "importing" ? (
          <DialogHeader>
            {title(
              fillTemplate(t("Importing from {name}…"), { name: source.name }),
            )}
            <DialogDescription>
              {t(
                "Reading and decrypting cookies. macOS may ask for Keychain access.",
              )}
            </DialogDescription>
          </DialogHeader>
        ) : step.step === "blocked" ? (
          <>
            <DialogHeader>
              {title(
                fillTemplate(t("Can't import from {name}"), {
                  name: source.name,
                }),
              )}
              <DialogDescription>
                {t(DESKTOP_BROWSER_IMPORT_FAILURE_COPY[step.reason])}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                {t("Close")}
              </Button>
              {isRetryableDesktopBrowserImportReason(step.reason) ? (
                <Button onClick={recheck}>
                  {t(
                    step.reason === "browserRunning"
                      ? "I've quit it"
                      : "Try again",
                  )}
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              {title(
                fillTemplate(t("Import from {name}"), { name: source.name }),
              )}
              <DialogDescription>
                {t(
                  "Which profile's cookies should be copied into the Pult browser?",
                )}
              </DialogDescription>
            </DialogHeader>
            <div
              role="radiogroup"
              aria-label={t("Source profile")}
              className="flex flex-col gap-1.5"
            >
              {source.profiles.map((profile) => {
                const selected = profile.directory === sourceProfileDirectory;
                return (
                  <button
                    key={profile.directory}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={cn(
                      TILE_CLASS,
                      selected ? TILE_SELECTED_CLASS : TILE_IDLE_CLASS,
                    )}
                    onClick={() => setSourceProfileDirectory(profile.directory)}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-3.5 shrink-0 items-center justify-center rounded-full border",
                        selected ? "border-foreground" : "border-border",
                      )}
                    >
                      {selected ? (
                        <span className="size-1.5 rounded-full bg-foreground" />
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-foreground">
                        {profile.name}
                      </span>
                      {profile.cookieCount !== undefined ? (
                        <span className="block text-xs text-subtle-foreground">
                          {formatCookieCount(profile.cookieCount, language)}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-subtle-foreground">
              {fillTemplate(
                t(
                  "{name} must stay closed during the import. macOS may ask for Keychain access to its encryption key; choose Allow.",
                ),
                { name: source.name },
              )}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                {t("Cancel")}
              </Button>
              <Button
                onClick={runImport}
                disabled={sourceProfileDirectory === null}
              >
                {selectedProfile?.cookieCount !== undefined
                  ? fillTemplate(t("Import {cookies}"), {
                      cookies: formatCookieCount(
                        selectedProfile.cookieCount,
                        language,
                      ),
                    })
                  : t("Import")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
