import { z } from "zod";

export interface RemoteAccessPublicOrigin {
  providerId: string;
  origin: string;
}

export interface RemoteAccessStatus {
  enabled: boolean;
  listening: boolean;
  ingressUrl: string | null;
  passwordSet: boolean;
  passkeyCount: number;
  signInConfigured: boolean;
  gateActive: boolean;
  gateId: string;
  publicOrigins: RemoteAccessPublicOrigin[];
  lockedUntil: number | null;
  pendingCount: number;
}

export type RemoteAccessDeviceStatus =
  | "pending"
  | "approved"
  | "denied"
  | "revoked";

export interface RemoteAccessDevice {
  id: string;
  label: string;
  userAgent: string;
  status: RemoteAccessDeviceStatus;
  approvalCode: string | null;
  createdAt: number;
  decidedAt: number | null;
  lastSeenAt: number | null;
  lastIp: string | null;
  passkeyCount: number;
}

export interface RemoteAccessDevicesResponse {
  devices: RemoteAccessDevice[];
}

export interface RemoteAccessPasskey {
  credentialId: string;
  deviceId: string;
  deviceLabel: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface RemoteAccessPasskeysResponse {
  passkeys: RemoteAccessPasskey[];
}

export interface RemoteAccessAuditEntry {
  id: number;
  at: number;
  event: string;
  deviceId: string | null;
  ip: string | null;
  detail: string | null;
}

export interface RemoteAccessAuditResponse {
  entries: RemoteAccessAuditEntry[];
}

export interface RemoteAccessSignInLink {
  id: string;
  url: string;
  expiresAt: number;
}

export interface RemoteAccessSignInLinkState {
  status: "waiting" | "used" | "expired";
  deviceLabel: string | null;
}

export const remoteAccessSignInLinkRequestSchema = z
  .object({ providerId: z.string().min(1).nullable() })
  .strict();
export type RemoteAccessSignInLinkRequest = z.infer<
  typeof remoteAccessSignInLinkRequestSchema
>;

export const remoteAccessUpdateRequestSchema = z
  .object({ enabled: z.boolean() })
  .strict();
export type RemoteAccessUpdateRequest = z.infer<
  typeof remoteAccessUpdateRequestSchema
>;

export const remoteAccessPasswordRequestSchema = z
  .object({ password: z.string().min(1).max(1024) })
  .strict();
export type RemoteAccessPasswordRequest = z.infer<
  typeof remoteAccessPasswordRequestSchema
>;

export const remoteAccessPublicOriginRequestSchema = z
  .object({ origin: z.string().url().nullable() })
  .strict();
export type RemoteAccessPublicOriginRequest = z.infer<
  typeof remoteAccessPublicOriginRequestSchema
>;

export type PathRemoteAccessDeviceId = { param: { deviceId: string } };
export type PathRemoteAccessLinkId = { param: { linkId: string } };
export type PathRemoteAccessProviderId = { param: { providerId: string } };
export type PathRemoteAccessCredentialId = {
  param: { credentialId: string };
};
export const remoteAccessAuditQuerySchema = z
  .object({ limit: z.coerce.number().int().min(1).max(500).optional() })
  .strict();
export type RemoteAccessAuditQuery = z.infer<
  typeof remoteAccessAuditQuerySchema
>;
