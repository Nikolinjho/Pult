import {
  deriveConnectBaseUrl,
  type ConnectCredential,
} from "@pult/connect-client";
import type { ConnectServerProfile } from "@/lib/profiles/profile";
import type { ProfileStore } from "@/lib/profiles/profile-store";
import { httpOrigin, type EnrollmentTarget } from "./connect-payload";
import { redeemEnrollment } from "./enrollment";

interface Addresses {
  serverUrl: string;
  apexUrl: string;
}

export interface AddressChange {
  saved: Addresses;
  proposed: Addresses;
  source: "qr" | "form" | "relay";
}

interface PairDeviceOptions {
  target: Extract<EnrollmentTarget, { ok: true }>;
  source: "qr" | "form";
  profile: ConnectServerProfile | null;
  deviceName: string;
  store: Pick<
    ProfileStore,
    "listProfiles" | "addProfile" | "updateProfile" | "setActiveProfile"
  >;
  confirm(change: AddressChange): Promise<boolean>;
  onProgress(step: "redeeming" | "saving"): void;
  signal: AbortSignal;
}

export async function pairDevice(
  {
    target,
    source,
    profile,
    deviceName,
    store,
    confirm,
    onProgress,
    signal,
  }: PairDeviceOptions,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{
  profileId: string;
  label: string;
  credential: ConnectCredential;
} | null> {
  const savedServer = httpOrigin(profile?.serverUrl);
  const saved = savedServer
    ? { serverUrl: savedServer, apexUrl: deriveConnectBaseUrl(savedServer) }
    : null;
  if (profile && !saved) throw new Error("Invalid saved server");

  const proposedServer = target.serverUrl ?? savedServer;
  if (
    saved &&
    proposedServer &&
    (proposedServer !== saved.serverUrl || target.apexUrl !== saved.apexUrl)
  ) {
    const accepted = await confirm({
      saved,
      proposed: { serverUrl: proposedServer, apexUrl: target.apexUrl },
      source,
    });
    if (!accepted) return null;
  }

  const canContinue = () =>
    !signal.aborted && (!profile || store.listProfiles().includes(profile));
  if (!canContinue()) return null;
  onProgress("redeeming");
  const { profile: next, credential } = await redeemEnrollment(
    {
      apexUrl: target.apexUrl,
      code: target.code,
      deviceName,
      label: profile?.label,
    },
    fetchImpl,
  );
  if (!canContinue()) return null;

  if (
    saved &&
    next.serverUrl !== proposedServer &&
    next.serverUrl !== saved.serverUrl
  ) {
    const accepted = await confirm({
      saved,
      proposed: { serverUrl: next.serverUrl, apexUrl: target.apexUrl },
      source: "relay",
    });
    if (!accepted || !canContinue()) return null;
  }
  onProgress("saving");
  const result = profile
    ? await store.updateProfile(profile.id, {
        serverUrl: next.serverUrl,
        handle: next.handle,
        credential: next.credential,
      })
    : await store.addProfile(next);
  await store.setActiveProfile(result.id);
  return { profileId: result.id, label: result.label, credential };
}
