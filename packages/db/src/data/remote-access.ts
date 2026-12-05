import { and, desc, eq, lt, sql } from "drizzle-orm";
import type { DbConnection } from "../connection.js";
import {
  remoteAccessAudit,
  remoteAccessDevices,
  remoteAccessPasskeys,
  remoteAccessSessions,
  remoteAccessSettings,
} from "../schema.js";

const SETTINGS_ROW_ID = "current";

export type RemoteAccessDeviceStatus =
  | "pending"
  | "approved"
  | "denied"
  | "revoked";

export interface RemoteAccessSettingsRow {
  enabled: boolean;
  passwordHash: string | null;
  ingressPort: number | null;
}

export type RemoteAccessDeviceRow = typeof remoteAccessDevices.$inferSelect;
export type RemoteAccessSessionRow = typeof remoteAccessSessions.$inferSelect;
export type RemoteAccessPasskeyRow = typeof remoteAccessPasskeys.$inferSelect;
export type RemoteAccessAuditRow = typeof remoteAccessAudit.$inferSelect;

export function getRemoteAccessSettings(
  db: DbConnection,
): RemoteAccessSettingsRow {
  const row = db
    .select({
      enabled: remoteAccessSettings.enabled,
      passwordHash: remoteAccessSettings.passwordHash,
      ingressPort: remoteAccessSettings.ingressPort,
    })
    .from(remoteAccessSettings)
    .where(eq(remoteAccessSettings.id, SETTINGS_ROW_ID))
    .get();
  return row ?? { enabled: false, passwordHash: null, ingressPort: null };
}

export function updateRemoteAccessSettings(
  db: DbConnection,
  patch: Partial<RemoteAccessSettingsRow>,
  now: number,
): RemoteAccessSettingsRow {
  const next = { ...getRemoteAccessSettings(db), ...patch };
  db.insert(remoteAccessSettings)
    .values({ id: SETTINGS_ROW_ID, ...next, updatedAt: now })
    .onConflictDoUpdate({
      target: remoteAccessSettings.id,
      set: { ...next, updatedAt: now },
    })
    .run();
  return next;
}

export function insertRemoteAccessDevice(
  db: DbConnection,
  row: typeof remoteAccessDevices.$inferInsert,
): void {
  db.insert(remoteAccessDevices).values(row).run();
}

export function getRemoteAccessDevice(
  db: DbConnection,
  id: string,
): RemoteAccessDeviceRow | null {
  return (
    db
      .select()
      .from(remoteAccessDevices)
      .where(eq(remoteAccessDevices.id, id))
      .get() ?? null
  );
}

export function getRemoteAccessDeviceByToken(
  db: DbConnection,
  tokenHash: string,
): RemoteAccessDeviceRow | null {
  return (
    db
      .select()
      .from(remoteAccessDevices)
      .where(eq(remoteAccessDevices.tokenHash, tokenHash))
      .get() ?? null
  );
}

export function listRemoteAccessDevices(
  db: DbConnection,
): RemoteAccessDeviceRow[] {
  return db
    .select()
    .from(remoteAccessDevices)
    .orderBy(desc(remoteAccessDevices.createdAt))
    .all();
}

export function listRemoteAccessDevicesByStatus(
  db: DbConnection,
  status: RemoteAccessDeviceStatus,
): RemoteAccessDeviceRow[] {
  return db
    .select()
    .from(remoteAccessDevices)
    .where(eq(remoteAccessDevices.status, status))
    .all();
}

export function updateRemoteAccessDevice(
  db: DbConnection,
  id: string,
  patch: Partial<Omit<RemoteAccessDeviceRow, "id">>,
): void {
  db.update(remoteAccessDevices)
    .set(patch)
    .where(eq(remoteAccessDevices.id, id))
    .run();
}

export function deleteRemoteAccessDevice(db: DbConnection, id: string): void {
  db.delete(remoteAccessDevices).where(eq(remoteAccessDevices.id, id)).run();
}

export function insertRemoteAccessSession(
  db: DbConnection,
  row: RemoteAccessSessionRow,
): void {
  db.insert(remoteAccessSessions).values(row).run();
}

export function getRemoteAccessSession(
  db: DbConnection,
  tokenHash: string,
): RemoteAccessSessionRow | null {
  return (
    db
      .select()
      .from(remoteAccessSessions)
      .where(eq(remoteAccessSessions.tokenHash, tokenHash))
      .get() ?? null
  );
}

export function touchRemoteAccessSession(
  db: DbConnection,
  tokenHash: string,
  now: number,
): void {
  db.update(remoteAccessSessions)
    .set({ lastUsedAt: now })
    .where(eq(remoteAccessSessions.tokenHash, tokenHash))
    .run();
}

export function deleteRemoteAccessSession(
  db: DbConnection,
  tokenHash: string,
): void {
  db.delete(remoteAccessSessions)
    .where(eq(remoteAccessSessions.tokenHash, tokenHash))
    .run();
}

export function deleteRemoteAccessSessionsForDevice(
  db: DbConnection,
  deviceId: string,
): void {
  db.delete(remoteAccessSessions)
    .where(eq(remoteAccessSessions.deviceId, deviceId))
    .run();
}

export function deleteAllRemoteAccessSessions(db: DbConnection): void {
  db.delete(remoteAccessSessions).run();
}

export function insertRemoteAccessPasskey(
  db: DbConnection,
  row: RemoteAccessPasskeyRow,
): void {
  db.insert(remoteAccessPasskeys).values(row).run();
}

export function getRemoteAccessPasskey(
  db: DbConnection,
  credentialId: string,
): RemoteAccessPasskeyRow | null {
  return (
    db
      .select()
      .from(remoteAccessPasskeys)
      .where(eq(remoteAccessPasskeys.credentialId, credentialId))
      .get() ?? null
  );
}

export function listRemoteAccessPasskeys(
  db: DbConnection,
): RemoteAccessPasskeyRow[] {
  return db
    .select()
    .from(remoteAccessPasskeys)
    .orderBy(desc(remoteAccessPasskeys.createdAt))
    .all();
}

export function countRemoteAccessPasskeys(db: DbConnection): number {
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(remoteAccessPasskeys)
    .get();
  return row?.count ?? 0;
}

export function updateRemoteAccessPasskeyUse(
  db: DbConnection,
  credentialId: string,
  signCount: number,
  now: number,
): void {
  db.update(remoteAccessPasskeys)
    .set({ signCount, lastUsedAt: now })
    .where(eq(remoteAccessPasskeys.credentialId, credentialId))
    .run();
}

export function deleteRemoteAccessPasskey(
  db: DbConnection,
  credentialId: string,
): boolean {
  return (
    db
      .delete(remoteAccessPasskeys)
      .where(eq(remoteAccessPasskeys.credentialId, credentialId))
      .run().changes > 0
  );
}

export function deleteRemoteAccessPasskeysForDevice(
  db: DbConnection,
  deviceId: string,
): void {
  db.delete(remoteAccessPasskeys)
    .where(eq(remoteAccessPasskeys.deviceId, deviceId))
    .run();
}

export function insertRemoteAccessAudit(
  db: DbConnection,
  row: Omit<typeof remoteAccessAudit.$inferInsert, "id">,
): void {
  db.insert(remoteAccessAudit).values(row).run();
}

export function listRemoteAccessAudit(
  db: DbConnection,
  limit: number,
): RemoteAccessAuditRow[] {
  return db
    .select()
    .from(remoteAccessAudit)
    .orderBy(desc(remoteAccessAudit.at), desc(remoteAccessAudit.id))
    .limit(limit)
    .all();
}

export function pruneRemoteAccessAudit(db: DbConnection, before: number): void {
  db.delete(remoteAccessAudit).where(lt(remoteAccessAudit.at, before)).run();
}

export function pruneExpiredRemoteAccessPending(
  db: DbConnection,
  createdBefore: number,
): void {
  db.delete(remoteAccessDevices)
    .where(
      and(
        eq(remoteAccessDevices.status, "pending"),
        lt(remoteAccessDevices.createdAt, createdBefore),
      ),
    )
    .run();
}
