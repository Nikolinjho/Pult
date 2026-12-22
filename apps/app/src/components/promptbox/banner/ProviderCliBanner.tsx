import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { ProviderRequirementBanner } from "./ProviderRequirementBanner";
import { fillTemplate, type Translate, useTranslate } from "@/lib/i18n";

interface ProviderCliBannerProps {
  displayName: string;
  installed: boolean;
  currentVersion: string | null;
  minimumSupportedVersion: string | null;
  canRunAction: boolean;
  actionRunning: boolean;
  onAction: () => void;
}

function versionRequirementCopy(
  currentVersion: string | null,
  minimumSupportedVersion: string | null,
  t: Translate,
): string {
  if (currentVersion !== null && minimumSupportedVersion !== null) {
    return fillTemplate(
      t("Installed {current}; version {minimum} or newer is required."),
      { current: currentVersion, minimum: minimumSupportedVersion },
    );
  }
  if (currentVersion !== null) {
    return fillTemplate(
      t("Installed {current}; a newer version is required."),
      { current: currentVersion },
    );
  }
  if (minimumSupportedVersion !== null) {
    return fillTemplate(t("Version {minimum} or newer is required."), {
      minimum: minimumSupportedVersion,
    });
  }
  return t("A newer version is required.");
}

export function providerCliBlockedReason(
  {
    displayName,
    installed,
  }: {
    displayName: string;
    installed: boolean;
  },
  t: Translate,
): string {
  return fillTemplate(
    t(
      installed
        ? "Update {name} before starting a thread."
        : "Install {name} before starting a thread.",
    ),
    { name: displayName },
  );
}

export function ProviderCliBanner({
  displayName,
  installed,
  currentVersion,
  minimumSupportedVersion,
  canRunAction,
  actionRunning,
  onAction,
}: ProviderCliBannerProps) {
  const t = useTranslate();
  const blockedReason = providerCliBlockedReason({ displayName, installed }, t);
  return (
    <ProviderRequirementBanner
      title={fillTemplate(
        t(installed ? "{name} update required" : "{name} not installed"),
        { name: displayName },
      )}
      description={
        installed ? (
          <>
            {blockedReason}{" "}
            {versionRequirementCopy(currentVersion, minimumSupportedVersion, t)}
          </>
        ) : (
          blockedReason
        )
      }
      action={
        canRunAction ? (
          <Button
            type="button"
            size="sm"
            className="h-8 shrink-0 px-3"
            disabled={actionRunning}
            onClick={onAction}
          >
            {actionRunning ? (
              <>
                <Icon name="Spinner" className="motion-safe:animate-spin" />
                {t(installed ? "Updating…" : "Installing…")}
              </>
            ) : (
              `${t(installed ? "Update" : "Install")} ${displayName}`
            )}
          </Button>
        ) : null
      }
    />
  );
}
