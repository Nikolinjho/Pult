import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { JsonWebKey } from "node:crypto";
import {
  countRemoteAccessPasskeys,
  deleteAllRemoteAccessSessions,
  deleteRemoteAccessPasskey,
  deleteRemoteAccessPasskeysForDevice,
  deleteRemoteAccessSession,
  deleteRemoteAccessSessionsForDevice,
  getRemoteAccessDevice,
  getRemoteAccessDeviceByToken,
  getRemoteAccessPasskey,
  getRemoteAccessSession,
  getRemoteAccessSettings,
  insertRemoteAccessAudit,
  insertRemoteAccessDevice,
  insertRemoteAccessPasskey,
  insertRemoteAccessSession,
  listRemoteAccessAudit,
  listRemoteAccessDevices,
  listRemoteAccessDevicesByStatus,
  listRemoteAccessPasskeys,
  pruneExpiredRemoteAccessPending,
  pruneRemoteAccessAudit,
  touchRemoteAccessSession,
  updateRemoteAccessDevice,
  updateRemoteAccessPasskeyUse,
  updateRemoteAccessSettings,
  type DbConnection,
  type RemoteAccessDeviceRow,
} from "@pult/db";
import type {
  RemoteAccessAuditEntry,
  RemoteAccessDevice,
  RemoteAccessPasskey,
  RemoteAccessSignInLink,
  RemoteAccessSignInLinkState,
  RemoteAccessStatus,
} from "@pult/server-contract";
import { hashPassword, passwordProblem, verifyPassword } from "./password.js";
import {
  DEFAULT_SIGN_IN_LIMITS,
  SignInLimiter,
  type SignInLimits,
} from "./rate-limit.js";
import {
  verifyAssertion,
  verifyRegistration,
  WebAuthnError,
  type AssertionInput,
  type RegistrationInput,
} from "./webauthn.js";

export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60_000;
export const SESSION_IDLE_MS = 7 * 24 * 60 * 60_000;
export const PENDING_APPROVAL_MS = 10 * 60_000;
export const SIGN_IN_LINK_MS = 2 * 60_000;
const SIGN_IN_LINK_RETENTION_MS = 10 * 60_000;
const MAX_SIGN_IN_LINKS = 16;
const CHALLENGE_MS = 5 * 60_000;
const AUDIT_RETENTION_MS = 90 * 24 * 60 * 60_000;
const MAX_PENDING_DEVICES = 3;
const TOUCH_INTERVAL_MS = 60_000;
const DENIAL_AUDIT_INTERVAL_MS = 60_000;

export class RemoteAccessError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 429,
    readonly code: string,
    message: string,
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
  }
}

export interface IngressController {
  start(preferredPort: number | null): Promise<number>;
  stop(): Promise<void>;
}

export interface RemoteAccessClient {
  ip: string | null;
  userAgent: string;
}

export type SessionCheck =
  | { ok: true; deviceId: string; tokenHash: string }
  | {
      ok: false;
      reason: "missing" | "unknown" | "expired" | "idle" | "revoked";
    };

export type PasswordSignInResult =
  | { kind: "signed-in"; sessionToken: string; deviceId: string }
  | {
      kind: "pending";
      deviceToken: string;
      deviceId: string;
      approvalCode: string;
    };

export type ApprovalCheck =
  | { status: "pending"; approvalCode: string }
  | { status: "approved"; sessionToken: string; deviceId: string }
  | { status: "denied" | "expired" | "unknown" };

interface SignInLink {
  tokenHash: string;
  origin: string;
  expiresAt: number;
  usedByDeviceId: string | null;
}

interface Challenge {
  value: string;
  purpose: "register" | "authenticate";
  deviceId: string | null;
  origin: string;
  expiresAt: number;
}

export interface RemoteAccessServiceOptions {
  db: DbConnection;
  now?: () => number;
  limits?: SignInLimits;
  onChange?: () => void;
  logWarn?: (message: string, details: Record<string, unknown>) => void;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

function newDeviceId(): string {
  return `rdev_${randomBytes(8).toString("hex")}`;
}

function newApprovalCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function deviceLabelFromUserAgent(userAgent: string): string {
  const device = /iPhone/u.test(userAgent)
    ? "iPhone"
    : /iPad/u.test(userAgent)
      ? "iPad"
      : /Android/u.test(userAgent)
        ? "Android"
        : /Macintosh|Mac OS X/u.test(userAgent)
          ? "Mac"
          : /Windows/u.test(userAgent)
            ? "Windows"
            : /Linux/u.test(userAgent)
              ? "Linux"
              : "Device";
  const browser = /EdgiOS|Edg\//u.test(userAgent)
    ? "Edge"
    : /CriOS|Chrome\//u.test(userAgent)
      ? "Chrome"
      : /FxiOS|Firefox\//u.test(userAgent)
        ? "Firefox"
        : /Safari\//u.test(userAgent)
          ? "Safari"
          : null;
  return browser === null ? device : `${device} (${browser})`;
}

export class RemoteAccessService {
  readonly gateId = randomUUID();
  private readonly db: DbConnection;
  private readonly now: () => number;
  private readonly limiter: SignInLimiter;
  private readonly onChange: () => void;
  private readonly logWarn: RemoteAccessServiceOptions["logWarn"];
  private readonly publicOrigins = new Map<string, string>();
  private readonly challenges = new Map<string, Challenge>();
  private readonly signInLinks = new Map<string, SignInLink>();
  private readonly lastDenialAudit = new Map<string, number>();
  private ingress: IngressController | null = null;
  private ingressPort: number | null = null;
  private readonly ingressPorts = new Set<number>();
  private ingressTransition: Promise<void> = Promise.resolve();

  constructor(options: RemoteAccessServiceOptions) {
    this.db = options.db;
    this.now = options.now ?? Date.now;
    this.limiter = new SignInLimiter(
      options.limits ?? DEFAULT_SIGN_IN_LIMITS,
      this.now,
    );
    this.onChange = options.onChange ?? (() => undefined);
    this.logWarn = options.logWarn;
  }

  isIngressPort(port: number): boolean {
    return this.ingressPorts.has(port);
  }

  async attachIngress(controller: IngressController): Promise<void> {
    this.ingress = controller;
    if (getRemoteAccessSettings(this.db).enabled) {
      await this.syncIngress();
    }
  }

  async detachIngress(): Promise<void> {
    const controller = this.ingress;
    this.ingress = null;
    await this.ingressTransition;
    if (controller !== null && this.ingressPort !== null) {
      this.ingressPort = null;
      await controller.stop();
    }
  }

  private syncIngress(): Promise<void> {
    const next = this.ingressTransition.then(async () => {
      const controller = this.ingress;
      if (controller === null) return;
      const settings = getRemoteAccessSettings(this.db);
      if (settings.enabled && this.ingressPort === null) {
        try {
          const port = await controller.start(settings.ingressPort);
          this.ingressPorts.add(port);
          this.ingressPort = port;
          if (port !== settings.ingressPort) {
            updateRemoteAccessSettings(
              this.db,
              { ingressPort: port },
              this.now(),
            );
          }
        } catch (error) {
          this.logWarn?.("Remote access listener failed to start", {
            err: error,
          });
        }
      } else if (!settings.enabled && this.ingressPort !== null) {
        this.ingressPort = null;
        await controller.stop();
      }
    });
    this.ingressTransition = next.catch(() => undefined);
    return next;
  }

  isEnabled(): boolean {
    return getRemoteAccessSettings(this.db).enabled;
  }

  status(): RemoteAccessStatus {
    const settings = getRemoteAccessSettings(this.db);
    const passkeyCount = countRemoteAccessPasskeys(this.db);
    const signInConfigured = settings.passwordHash !== null || passkeyCount > 0;
    const listening = this.ingressPort !== null;
    return {
      enabled: settings.enabled,
      listening,
      ingressUrl: listening ? `http://127.0.0.1:${this.ingressPort}` : null,
      passwordSet: settings.passwordHash !== null,
      passkeyCount,
      signInConfigured,
      gateActive: settings.enabled && listening,
      gateId: this.gateId,
      publicOrigins: [...this.publicOrigins].map(([providerId, origin]) => ({
        providerId,
        origin,
      })),
      lockedUntil: this.limiter.lockedUntil(),
      pendingCount: this.pendingDevices().length,
    };
  }

  async setEnabled(enabled: boolean): Promise<RemoteAccessStatus> {
    const before = getRemoteAccessSettings(this.db).enabled;
    updateRemoteAccessSettings(this.db, { enabled }, this.now());
    if (!enabled) this.signInLinks.clear();
    if (before !== enabled) {
      this.audit(enabled ? "enabled" : "disabled", null, null, null);
    }
    await this.syncIngress();
    this.onChange();
    return this.status();
  }

  async setPassword(password: string): Promise<RemoteAccessStatus> {
    const problem = passwordProblem(password);
    if (problem !== null) {
      throw new RemoteAccessError(400, "weak_password", problem);
    }
    const passwordHash = await hashPassword(password);
    updateRemoteAccessSettings(this.db, { passwordHash }, this.now());
    this.audit("password-changed", null, null, null);
    this.onChange();
    return this.status();
  }

  clearPassword(): RemoteAccessStatus {
    updateRemoteAccessSettings(this.db, { passwordHash: null }, this.now());
    this.audit("password-cleared", null, null, null);
    this.onChange();
    return this.status();
  }

  setPublicOrigin(providerId: string, origin: string | null): void {
    if (origin === null) {
      if (this.publicOrigins.delete(providerId)) this.onChange();
      return;
    }
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new RemoteAccessError(400, "invalid_origin", "Invalid origin");
    }
    if (url.protocol !== "https:" || url.origin !== origin) {
      throw new RemoteAccessError(
        400,
        "invalid_origin",
        "A public origin must be an https origin without a path",
      );
    }
    if (this.publicOrigins.get(providerId) !== origin) {
      this.publicOrigins.set(providerId, origin);
      this.onChange();
    }
  }

  publicOriginForHost(host: string | undefined): string | null {
    if (host === undefined) return null;
    const normalized = host.toLowerCase();
    for (const origin of this.publicOrigins.values()) {
      if (new URL(origin).host === normalized) return origin;
    }
    return null;
  }

  unlock(): RemoteAccessStatus {
    this.limiter.unlock();
    this.audit("unlocked", null, null, null);
    this.onChange();
    return this.status();
  }

  checkSession(token: string | undefined): SessionCheck {
    if (token === undefined || token.length === 0 || token.length > 128) {
      return { ok: false, reason: "missing" };
    }
    const tokenHash = hashToken(token);
    const session = getRemoteAccessSession(this.db, tokenHash);
    if (session === null) return { ok: false, reason: "unknown" };
    const now = this.now();
    if (session.expiresAt <= now) {
      deleteRemoteAccessSession(this.db, tokenHash);
      return { ok: false, reason: "expired" };
    }
    if (session.lastUsedAt + SESSION_IDLE_MS <= now) {
      deleteRemoteAccessSession(this.db, tokenHash);
      return { ok: false, reason: "idle" };
    }
    const device = getRemoteAccessDevice(this.db, session.deviceId);
    if (device === null || device.status !== "approved") {
      deleteRemoteAccessSession(this.db, tokenHash);
      return { ok: false, reason: "revoked" };
    }
    if (now - session.lastUsedAt >= TOUCH_INTERVAL_MS) {
      touchRemoteAccessSession(this.db, tokenHash, now);
      updateRemoteAccessDevice(this.db, device.id, { lastSeenAt: now });
    }
    return { ok: true, deviceId: device.id, tokenHash };
  }

  recordDenied(client: RemoteAccessClient, reason: string): void {
    const key = `${client.ip ?? "unknown"}:${reason}`;
    const now = this.now();
    const last = this.lastDenialAudit.get(key);
    if (last !== undefined && now - last < DENIAL_AUDIT_INTERVAL_MS) return;
    this.lastDenialAudit.set(key, now);
    if (this.lastDenialAudit.size > 1_000) {
      for (const [entry, at] of this.lastDenialAudit) {
        if (now - at >= DENIAL_AUDIT_INTERVAL_MS) {
          this.lastDenialAudit.delete(entry);
        }
      }
    }
    this.audit("request-denied", null, client.ip, reason);
  }

  signInOptions(): { password: boolean; passkey: boolean } {
    const settings = getRemoteAccessSettings(this.db);
    return {
      password: settings.passwordHash !== null,
      passkey: countRemoteAccessPasskeys(this.db) > 0,
    };
  }

  private limiterKey(client: RemoteAccessClient): string {
    return client.ip ?? "unknown";
  }

  private assertAllowed(client: RemoteAccessClient): void {
    const gate = this.limiter.check(this.limiterKey(client));
    if (!gate.allowed) {
      throw new RemoteAccessError(
        429,
        gate.reason === "locked" ? "sign_in_locked" : "too_many_attempts",
        gate.reason === "locked"
          ? "Sign-in is locked after too many failed attempts. Unlock it from Pult on the Mac."
          : "Too many failed attempts. Try again later.",
        gate.retryAfterMs,
      );
    }
  }

  private recordFailure(
    client: RemoteAccessClient,
    event: string,
    detail: string,
  ): void {
    const { lockedOut } = this.limiter.recordFailure(this.limiterKey(client));
    this.audit(event, null, client.ip, detail);
    if (lockedOut) {
      this.audit("locked-out", null, client.ip, null);
      this.onChange();
    }
  }

  async signInWithPassword(args: {
    password: string;
    deviceToken: string | undefined;
    client: RemoteAccessClient;
  }): Promise<PasswordSignInResult> {
    this.assertAllowed(args.client);
    const settings = getRemoteAccessSettings(this.db);
    if (settings.passwordHash === null) {
      throw new RemoteAccessError(
        403,
        "password_disabled",
        "Password sign-in is not set up",
      );
    }
    if (!(await verifyPassword(args.password, settings.passwordHash))) {
      this.recordFailure(args.client, "sign-in-failed", "password");
      throw new RemoteAccessError(
        401,
        "invalid_credentials",
        "Wrong password",
      );
    }
    this.limiter.recordSuccess(this.limiterKey(args.client));
    const known =
      args.deviceToken === undefined
        ? null
        : getRemoteAccessDeviceByToken(this.db, hashToken(args.deviceToken));
    if (known !== null && known.status === "approved") {
      const sessionToken = this.createSession(known.id, args.client);
      this.audit("signed-in", known.id, args.client.ip, "password");
      return { kind: "signed-in", sessionToken, deviceId: known.id };
    }
    if (known !== null && known.status === "pending") {
      return {
        kind: "pending",
        deviceToken: args.deviceToken as string,
        deviceId: known.id,
        approvalCode: known.approvalCode,
      };
    }
    return this.requestApproval(args.client);
  }

  createSignInLink(providerId: string | null): RemoteAccessSignInLink {
    if (!this.status().gateActive) {
      throw new RemoteAccessError(
        409,
        "remote_access_disabled",
        "Turn on remote access first",
      );
    }
    const origin =
      providerId === null
        ? this.publicOrigins.values().next().value
        : this.publicOrigins.get(providerId);
    if (origin === undefined) {
      throw new RemoteAccessError(
        409,
        "no_public_address",
        "Pult has no public address yet. Turn on a public route, such as Tailscale Funnel.",
      );
    }
    const now = this.now();
    for (const [id, link] of this.signInLinks) {
      if (
        link.expiresAt + SIGN_IN_LINK_RETENTION_MS <= now ||
        this.signInLinks.size >= MAX_SIGN_IN_LINKS
      ) {
        this.signInLinks.delete(id);
      }
    }
    const id = randomUUID();
    const token = newToken();
    const expiresAt = now + SIGN_IN_LINK_MS;
    this.signInLinks.set(id, {
      tokenHash: hashToken(token),
      origin,
      expiresAt,
      usedByDeviceId: null,
    });
    return {
      id,
      url: `${origin}/remote-auth/sign-in#link=${token}`,
      expiresAt,
    };
  }

  signInLinkState(id: string): RemoteAccessSignInLinkState {
    const link = this.signInLinks.get(id);
    if (link !== undefined && link.usedByDeviceId !== null) {
      return {
        status: "used",
        deviceLabel:
          getRemoteAccessDevice(this.db, link.usedByDeviceId)?.label ?? null,
      };
    }
    return {
      status:
        link !== undefined && link.expiresAt > this.now()
          ? "waiting"
          : "expired",
      deviceLabel: null,
    };
  }

  signInWithLink(args: {
    token: string;
    origin: string;
    deviceToken: string | undefined;
    client: RemoteAccessClient;
  }): { sessionToken: string; deviceToken: string } {
    const tokenHash = hashToken(args.token);
    const link = [...this.signInLinks.values()].find(
      (entry) => entry.tokenHash === tokenHash,
    );
    if (
      link === undefined ||
      link.usedByDeviceId !== null ||
      link.expiresAt <= this.now() ||
      link.origin !== args.origin
    ) {
      this.recordDenied(args.client, "expired or used QR code");
      throw new RemoteAccessError(
        401,
        "sign_in_link_expired",
        "This QR code has expired or was already used. Scan a new one.",
      );
    }
    const known =
      args.deviceToken === undefined
        ? null
        : getRemoteAccessDeviceByToken(this.db, hashToken(args.deviceToken));
    let deviceToken: string;
    let deviceId: string;
    if (
      args.deviceToken !== undefined &&
      known !== null &&
      known.status === "approved"
    ) {
      deviceToken = args.deviceToken;
      deviceId = known.id;
    } else {
      const now = this.now();
      deviceToken = newToken();
      deviceId = newDeviceId();
      insertRemoteAccessDevice(this.db, {
        id: deviceId,
        label: deviceLabelFromUserAgent(args.client.userAgent),
        userAgent: args.client.userAgent.slice(0, 512),
        status: "approved",
        approvalCode: newApprovalCode(),
        tokenHash: hashToken(deviceToken),
        createdAt: now,
        decidedAt: now,
        lastSeenAt: null,
        lastIp: args.client.ip,
      });
    }
    link.usedByDeviceId = deviceId;
    const sessionToken = this.createSession(deviceId, args.client);
    this.audit("signed-in", deviceId, args.client.ip, "QR code");
    this.onChange();
    return { sessionToken, deviceToken };
  }

  private pendingDevices(): RemoteAccessDeviceRow[] {
    const now = this.now();
    pruneExpiredRemoteAccessPending(this.db, now - PENDING_APPROVAL_MS);
    return listRemoteAccessDevicesByStatus(this.db, "pending");
  }

  private requestApproval(client: RemoteAccessClient): PasswordSignInResult {
    if (this.pendingDevices().length >= MAX_PENDING_DEVICES) {
      throw new RemoteAccessError(
        429,
        "too_many_pending",
        "Too many devices are waiting for approval. Try again in a few minutes.",
        PENDING_APPROVAL_MS,
      );
    }
    const deviceToken = newToken();
    const id = newDeviceId();
    const approvalCode = newApprovalCode();
    insertRemoteAccessDevice(this.db, {
      id,
      label: deviceLabelFromUserAgent(client.userAgent),
      userAgent: client.userAgent.slice(0, 512),
      status: "pending",
      approvalCode,
      tokenHash: hashToken(deviceToken),
      createdAt: this.now(),
      decidedAt: null,
      lastSeenAt: null,
      lastIp: client.ip,
    });
    this.audit("access-requested", id, client.ip, null);
    this.onChange();
    return { kind: "pending", deviceToken, deviceId: id, approvalCode };
  }

  checkApproval(
    deviceToken: string | undefined,
    client: RemoteAccessClient,
  ): ApprovalCheck {
    if (deviceToken === undefined) return { status: "unknown" };
    const device = getRemoteAccessDeviceByToken(
      this.db,
      hashToken(deviceToken),
    );
    if (device === null) return { status: "unknown" };
    if (device.status === "pending") {
      if (device.createdAt + PENDING_APPROVAL_MS <= this.now()) {
        return { status: "expired" };
      }
      return { status: "pending", approvalCode: device.approvalCode };
    }
    if (device.status === "approved") {
      if (device.lastSeenAt !== null) return { status: "unknown" };
      return {
        status: "approved",
        sessionToken: this.createSession(device.id, client),
        deviceId: device.id,
      };
    }
    return { status: "denied" };
  }

  checkApprovalState(deviceToken: string | undefined): "pending" | null {
    if (deviceToken === undefined) return null;
    const device = getRemoteAccessDeviceByToken(
      this.db,
      hashToken(deviceToken),
    );
    return device !== null &&
      device.status === "pending" &&
      device.createdAt + PENDING_APPROVAL_MS > this.now()
      ? "pending"
      : null;
  }

  deviceSummary(deviceId: string): { label: string; passkeyCount: number } {
    const device = this.requireDevice(deviceId);
    return {
      label: device.label,
      passkeyCount: listRemoteAccessPasskeys(this.db).filter(
        (passkey) => passkey.deviceId === deviceId,
      ).length,
    };
  }

  private createSession(deviceId: string, client: RemoteAccessClient): string {
    const token = newToken();
    const now = this.now();
    insertRemoteAccessSession(this.db, {
      tokenHash: hashToken(token),
      deviceId,
      createdAt: now,
      expiresAt: now + SESSION_ABSOLUTE_MS,
      lastUsedAt: now,
    });
    updateRemoteAccessDevice(this.db, deviceId, {
      lastSeenAt: now,
      lastIp: client.ip,
    });
    return token;
  }

  signOut(tokenHash: string, deviceId: string, client: RemoteAccessClient) {
    deleteRemoteAccessSession(this.db, tokenHash);
    this.audit("signed-out", deviceId, client.ip, null);
  }

  private takeChallenge(
    id: string,
    purpose: Challenge["purpose"],
  ): Challenge | null {
    const challenge = this.challenges.get(id);
    this.challenges.delete(id);
    if (
      challenge === undefined ||
      challenge.purpose !== purpose ||
      challenge.expiresAt <= this.now()
    ) {
      return null;
    }
    return challenge;
  }

  private issueChallenge(
    purpose: Challenge["purpose"],
    deviceId: string | null,
    origin: string,
  ): { challengeId: string; challenge: string } {
    const now = this.now();
    for (const [id, entry] of this.challenges) {
      if (entry.expiresAt <= now) this.challenges.delete(id);
    }
    if (this.challenges.size >= 256) {
      throw new RemoteAccessError(
        429,
        "too_many_attempts",
        "Too many sign-in attempts in progress. Try again later.",
      );
    }
    const challengeId = randomUUID();
    const challenge = randomBytes(32).toString("base64url");
    this.challenges.set(challengeId, {
      value: challenge,
      purpose,
      deviceId,
      origin,
      expiresAt: now + CHALLENGE_MS,
    });
    return { challengeId, challenge };
  }

  passkeyAuthenticationOptions(
    origin: string,
    client: RemoteAccessClient,
  ): {
    challengeId: string;
    challenge: string;
    rpId: string;
    timeout: number;
  } {
    this.assertAllowed(client);
    return {
      ...this.issueChallenge("authenticate", null, origin),
      rpId: new URL(origin).hostname,
      timeout: CHALLENGE_MS,
    };
  }

  signInWithPasskey(args: {
    challengeId: string;
    assertion: AssertionInput;
    origin: string;
    client: RemoteAccessClient;
  }): { sessionToken: string; deviceId: string } {
    this.assertAllowed(args.client);
    const challenge = this.takeChallenge(args.challengeId, "authenticate");
    const fail = (detail: string): never => {
      this.recordFailure(args.client, "sign-in-failed", `passkey: ${detail}`);
      throw new RemoteAccessError(
        401,
        "invalid_credentials",
        "This passkey can't sign in to Pult",
      );
    };
    if (challenge === null || challenge.origin !== args.origin) {
      return fail("stale challenge");
    }
    const passkey = getRemoteAccessPasskey(
      this.db,
      args.assertion.credentialId,
    );
    if (passkey === null) return fail("unknown credential");
    const device = getRemoteAccessDevice(this.db, passkey.deviceId);
    if (device === null || device.status !== "approved") {
      return fail("device not approved");
    }
    let signCount: number;
    try {
      ({ signCount } = verifyAssertion(
        args.assertion,
        {
          publicKeyJwk: JSON.parse(passkey.publicKeyJwk) as JsonWebKey,
          signCount: passkey.signCount,
        },
        {
          challenge: challenge.value,
          origin: args.origin,
          rpId: new URL(args.origin).hostname,
        },
      ));
    } catch (error) {
      return fail(error instanceof WebAuthnError ? error.message : "invalid");
    }
    const now = this.now();
    updateRemoteAccessPasskeyUse(this.db, passkey.credentialId, signCount, now);
    this.limiter.recordSuccess(this.limiterKey(args.client));
    const sessionToken = this.createSession(device.id, args.client);
    this.audit("signed-in", device.id, args.client.ip, "passkey");
    return { sessionToken, deviceId: device.id };
  }

  passkeyRegistrationOptions(
    deviceId: string,
    origin: string,
  ): {
    challengeId: string;
    challenge: string;
    rpId: string;
    rpName: string;
    userId: string;
    userName: string;
    excludeCredentialIds: string[];
    timeout: number;
  } {
    const device = getRemoteAccessDevice(this.db, deviceId);
    if (device === null || device.status !== "approved") {
      throw new RemoteAccessError(403, "device_not_approved", "Sign in first");
    }
    return {
      ...this.issueChallenge("register", deviceId, origin),
      rpId: new URL(origin).hostname,
      rpName: "Pult",
      userId: Buffer.from(deviceId).toString("base64url"),
      userName: `Pult · ${device.label}`,
      excludeCredentialIds: listRemoteAccessPasskeys(this.db)
        .filter((passkey) => passkey.deviceId === deviceId)
        .map((passkey) => passkey.credentialId),
      timeout: CHALLENGE_MS,
    };
  }

  registerPasskey(args: {
    deviceId: string;
    challengeId: string;
    registration: RegistrationInput;
    origin: string;
    client: RemoteAccessClient;
  }): RemoteAccessStatus {
    const challenge = this.takeChallenge(args.challengeId, "register");
    if (
      challenge === null ||
      challenge.deviceId !== args.deviceId ||
      challenge.origin !== args.origin
    ) {
      throw new RemoteAccessError(
        400,
        "stale_challenge",
        "The passkey request expired. Try again.",
      );
    }
    let verified;
    try {
      verified = verifyRegistration(args.registration, {
        challenge: challenge.value,
        origin: args.origin,
        rpId: new URL(args.origin).hostname,
      });
    } catch (error) {
      throw new RemoteAccessError(
        400,
        "invalid_passkey",
        error instanceof WebAuthnError
          ? error.message
          : "The passkey could not be verified",
      );
    }
    if (getRemoteAccessPasskey(this.db, verified.credentialId) !== null) {
      throw new RemoteAccessError(
        409,
        "passkey_exists",
        "This passkey is already registered",
      );
    }
    insertRemoteAccessPasskey(this.db, {
      credentialId: verified.credentialId,
      deviceId: args.deviceId,
      publicKeyJwk: JSON.stringify(verified.publicKeyJwk),
      signCount: verified.signCount,
      createdAt: this.now(),
      lastUsedAt: null,
    });
    this.audit("passkey-added", args.deviceId, args.client.ip, null);
    this.onChange();
    return this.status();
  }

  devices(): RemoteAccessDevice[] {
    this.pendingDevices();
    const passkeys = listRemoteAccessPasskeys(this.db);
    return listRemoteAccessDevices(this.db).map((row) =>
      this.toDevice(row, passkeys),
    );
  }

  private toDevice(
    row: RemoteAccessDeviceRow,
    passkeys = listRemoteAccessPasskeys(this.db),
  ): RemoteAccessDevice {
    return {
      id: row.id,
      label: row.label,
      userAgent: row.userAgent,
      status: row.status,
      approvalCode: row.status === "pending" ? row.approvalCode : null,
      createdAt: row.createdAt,
      decidedAt: row.decidedAt,
      lastSeenAt: row.lastSeenAt,
      lastIp: row.lastIp,
      passkeyCount: passkeys.filter((passkey) => passkey.deviceId === row.id)
        .length,
    };
  }

  private requireDevice(deviceId: string): RemoteAccessDeviceRow {
    const device = getRemoteAccessDevice(this.db, deviceId);
    if (device === null) {
      throw new RemoteAccessError(404, "device_not_found", "Unknown device");
    }
    return device;
  }

  decide(deviceId: string, decision: "approve" | "deny"): RemoteAccessDevice {
    this.pendingDevices();
    const device = this.requireDevice(deviceId);
    if (device.status !== "pending") {
      throw new RemoteAccessError(
        409,
        "device_not_pending",
        "This device is not waiting for approval",
      );
    }
    const status = decision === "approve" ? "approved" : "denied";
    updateRemoteAccessDevice(this.db, deviceId, {
      status,
      decidedAt: this.now(),
    });
    this.audit(decision === "approve" ? "approved" : "denied", deviceId, null, null);
    this.onChange();
    return this.toDevice(this.requireDevice(deviceId));
  }

  revoke(deviceId: string): RemoteAccessDevice {
    this.requireDevice(deviceId);
    updateRemoteAccessDevice(this.db, deviceId, {
      status: "revoked",
      decidedAt: this.now(),
      tokenHash: null,
    });
    deleteRemoteAccessSessionsForDevice(this.db, deviceId);
    deleteRemoteAccessPasskeysForDevice(this.db, deviceId);
    this.audit("revoked", deviceId, null, null);
    this.onChange();
    return this.toDevice(this.requireDevice(deviceId));
  }

  revokeAllSessions(): void {
    deleteAllRemoteAccessSessions(this.db);
  }

  passkeys(): RemoteAccessPasskey[] {
    const labels = new Map(
      listRemoteAccessDevices(this.db).map((device) => [device.id, device.label]),
    );
    return listRemoteAccessPasskeys(this.db).map((passkey) => ({
      credentialId: passkey.credentialId,
      deviceId: passkey.deviceId,
      deviceLabel: labels.get(passkey.deviceId) ?? "Device",
      createdAt: passkey.createdAt,
      lastUsedAt: passkey.lastUsedAt,
    }));
  }

  removePasskey(credentialId: string): RemoteAccessStatus {
    if (!deleteRemoteAccessPasskey(this.db, credentialId)) {
      throw new RemoteAccessError(404, "passkey_not_found", "Unknown passkey");
    }
    this.audit("passkey-removed", null, null, null);
    this.onChange();
    return this.status();
  }

  auditLog(limit: number): RemoteAccessAuditEntry[] {
    pruneRemoteAccessAudit(this.db, this.now() - AUDIT_RETENTION_MS);
    return listRemoteAccessAudit(this.db, limit);
  }

  private audit(
    event: string,
    deviceId: string | null,
    ip: string | null,
    detail: string | null,
  ): void {
    insertRemoteAccessAudit(this.db, {
      at: this.now(),
      event,
      deviceId,
      ip,
      detail,
    });
  }
}
