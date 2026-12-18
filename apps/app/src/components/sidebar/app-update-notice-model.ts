import type { SystemVersionResponse } from "@pult/server-contract";

export interface AppUpdateNotice {
  version: string;
  currentVersion: string;
  desktop: boolean;
  releaseUrl: string | null;
  upgradeCommand: string;
  fingerprint: string;
}

export function appUpdateFingerprint(version: string): string {
  return `pult:${version}`;
}

export function appUpdateToastId(version: string): string {
  return `app-update-${version}`;
}

export function resolveAppUpdateNotice(
  systemVersion: SystemVersionResponse | undefined,
  skippedFingerprints: readonly string[],
): AppUpdateNotice | null {
  if (
    systemVersion === undefined ||
    systemVersion.isDevelopment ||
    !systemVersion.updateAvailable ||
    systemVersion.latestVersion === null
  ) {
    return null;
  }
  const fingerprint = appUpdateFingerprint(systemVersion.latestVersion);
  if (skippedFingerprints.includes(fingerprint)) return null;
  return {
    version: systemVersion.latestVersion,
    currentVersion: systemVersion.currentVersion,
    desktop: systemVersion.installKind === "desktop",
    releaseUrl: systemVersion.releaseUrl,
    upgradeCommand: systemVersion.upgradeCommand.trim(),
    fingerprint,
  };
}
