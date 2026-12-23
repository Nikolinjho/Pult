import { randomBytes } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { z } from "zod";
import {
  classifyRequestOrigin,
  forwardedClientAddress,
  requestSocketInfo,
  type RequestOrigin,
} from "./request-origin.js";
import {
  RemoteAccessError,
  SESSION_ABSOLUTE_MS,
  type RemoteAccessClient,
  type RemoteAccessService,
} from "./service.js";
import { renderSignInPage } from "./sign-in-page.js";

export const SESSION_COOKIE = "__Host-pult_session";
export const DEVICE_COOKIE = "__Host-pult_device";
const DEVICE_COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;
const MAX_AUTH_BODY_BYTES = 64 * 1024;
export const GATE_HEADER = "x-pult-gate";
export const REMOTE_REQUEST_CONTEXT_KEY = "pultRemoteRequest";

export interface RemoteRequest {
  deviceId: string;
  publicOrigin: string;
}

declare module "hono" {
  interface ContextVariableMap {
    [REMOTE_REQUEST_CONTEXT_KEY]: RemoteRequest | undefined;
  }
}

interface RemoteRequestReader {
  get(key: typeof REMOTE_REQUEST_CONTEXT_KEY): RemoteRequest | undefined;
}

export function getRemoteRequest(
  context: RemoteRequestReader,
): RemoteRequest | null {
  return context.get(REMOTE_REQUEST_CONTEXT_KEY) ?? null;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
function isBlockedRemotePath(path: string): boolean {
  return (
    path === "/internal" ||
    path.startsWith("/internal/") ||
    path.startsWith("/install") ||
    path === "/api/v1/remote-access" ||
    path.startsWith("/api/v1/remote-access/")
  );
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      const value = part.slice(index + 1).trim();
      return /^[A-Za-z0-9_-]{1,128}$/u.test(value) ? value : undefined;
    }
  }
  return undefined;
}

function cookie(name: string, value: string, maxAgeSeconds: number): string {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}

function clearCookie(name: string): string {
  return cookie(name, "", 0);
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ code, message }), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

function wantsHtml(context: Context): boolean {
  return (
    context.req.method === "GET" &&
    context.req.header("upgrade") === undefined &&
    (context.req.header("accept") ?? "").includes("text/html")
  );
}

function signInPageResponse(status: number, gateId: string): Response {
  const nonce = randomBytes(16).toString("base64");
  return new Response(renderSignInPage(nonce), {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      [GATE_HEADER]: gateId,
    },
  });
}

function crossSiteProblem(context: Context, publicOrigin: string): string | null {
  const origin = context.req.header("origin");
  const fetchSite = context.req.header("sec-fetch-site");
  const isMutation =
    !SAFE_METHODS.has(context.req.method.toUpperCase()) ||
    context.req.header("upgrade")?.toLowerCase() === "websocket";
  if (origin !== undefined && origin !== publicOrigin) {
    return `Origin ${origin} may not use this Pult`;
  }
  if (isMutation && origin === undefined) {
    return "State-changing requests must carry an Origin header";
  }
  if (
    isMutation &&
    fetchSite !== undefined &&
    fetchSite !== "same-origin"
  ) {
    return "Cross-site requests are not allowed";
  }
  return null;
}

const passwordBodySchema = z
  .object({ password: z.string().min(1).max(1024) })
  .strict();
const linkBodySchema = z
  .object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u) })
  .strict();
const passkeyVerifyBodySchema = z
  .object({
    challengeId: z.string().uuid(),
    credentialId: z.string().regex(/^[A-Za-z0-9_-]{1,1024}$/u),
    clientDataJson: z.string().max(8192),
    authenticatorData: z.string().max(8192),
    signature: z.string().max(4096),
  })
  .strict();
const passkeyRegisterBodySchema = z
  .object({
    challengeId: z.string().uuid(),
    credentialId: z.string().regex(/^[A-Za-z0-9_-]{1,1024}$/u),
    clientDataJson: z.string().max(8192),
    attestationObject: z.string().max(32768),
  })
  .strict();

async function readBody<T>(context: Context, schema: z.ZodType<T>): Promise<T> {
  const length = Number(context.req.header("content-length") ?? "0");
  if (length > MAX_AUTH_BODY_BYTES) {
    throw new RemoteAccessError(400, "invalid_request", "Request is too large");
  }
  const text = await context.req.text();
  if (text.length > MAX_AUTH_BODY_BYTES) {
    throw new RemoteAccessError(400, "invalid_request", "Request is too large");
  }
  let raw: unknown = {};
  if (text.trim() !== "") {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new RemoteAccessError(400, "invalid_request", "Invalid JSON");
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new RemoteAccessError(400, "invalid_request", "Invalid request");
  }
  return parsed.data;
}

function json(body: unknown, cookies: string[] = [], status = 200): Response {
  const headers = new Headers({
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  for (const value of cookies) headers.append("set-cookie", value);
  return new Response(JSON.stringify(body), { status, headers });
}

interface AuthRouteArgs {
  context: Context;
  service: RemoteAccessService;
  client: RemoteAccessClient;
  publicOrigin: string;
  path: string;
}

async function handleAuthRoute(args: AuthRouteArgs): Promise<Response> {
  const { context, service, client, publicOrigin, path } = args;
  const method = context.req.method.toUpperCase();
  const cookies = context.req.header("cookie");
  const session = service.checkSession(readCookie(cookies, SESSION_COOKIE));
  const deviceToken = readCookie(cookies, DEVICE_COOKIE);
  const sessionCookie = (token: string) =>
    cookie(SESSION_COOKIE, token, Math.floor(SESSION_ABSOLUTE_MS / 1000));

  if (method === "GET" && path === "/remote-auth/sign-in") {
    return signInPageResponse(200, service.gateId);
  }
  if (method === "GET" && path === "/remote-auth/state") {
    const options = service.signInOptions();
    const approval = session.ok
      ? null
      : service.checkApprovalState(deviceToken);
    const device = session.ok ? service.deviceSummary(session.deviceId) : null;
    return json({
      password: options.password,
      passkey: options.passkey,
      signedIn: session.ok,
      pending: approval === "pending",
      device,
    });
  }
  if (method === "POST" && path === "/remote-auth/password") {
    const body = await readBody(context, passwordBodySchema);
    const result = await service.signInWithPassword({
      password: body.password,
      deviceToken,
      client,
    });
    if (result.kind === "signed-in") {
      return json({ status: "signed-in" }, [sessionCookie(result.sessionToken)]);
    }
    return json({ status: "pending", approvalCode: result.approvalCode }, [
      cookie(DEVICE_COOKIE, result.deviceToken, DEVICE_COOKIE_MAX_AGE_S),
    ]);
  }
  if (method === "POST" && path === "/remote-auth/link") {
    const body = await readBody(context, linkBodySchema);
    const result = service.signInWithLink({
      token: body.token,
      origin: publicOrigin,
      deviceToken,
      client,
    });
    return json({ status: "signed-in" }, [
      sessionCookie(result.sessionToken),
      cookie(DEVICE_COOKIE, result.deviceToken, DEVICE_COOKIE_MAX_AGE_S),
    ]);
  }
  if (method === "GET" && path === "/remote-auth/approval") {
    const result = service.checkApproval(deviceToken, client);
    if (result.status === "approved") {
      return json({ status: "approved" }, [sessionCookie(result.sessionToken)]);
    }
    if (result.status === "pending") {
      return json({ status: "pending", approvalCode: result.approvalCode });
    }
    return json(
      { status: result.status },
      result.status === "denied" ? [clearCookie(DEVICE_COOKIE)] : [],
    );
  }
  if (method === "POST" && path === "/remote-auth/passkey/options") {
    return json(service.passkeyAuthenticationOptions(publicOrigin, client));
  }
  if (method === "POST" && path === "/remote-auth/passkey/verify") {
    const body = await readBody(context, passkeyVerifyBodySchema);
    const result = service.signInWithPasskey({
      challengeId: body.challengeId,
      assertion: body,
      origin: publicOrigin,
      client,
    });
    return json({ status: "signed-in" }, [sessionCookie(result.sessionToken)]);
  }
  if (!session.ok) {
    return errorResponse(401, "remote_sign_in_required", "Sign in to Pult", {
      [GATE_HEADER]: service.gateId,
    });
  }
  if (method === "POST" && path === "/remote-auth/passkey/register/options") {
    return json(service.passkeyRegistrationOptions(session.deviceId, publicOrigin));
  }
  if (method === "POST" && path === "/remote-auth/passkey/register/verify") {
    const body = await readBody(context, passkeyRegisterBodySchema);
    service.registerPasskey({
      deviceId: session.deviceId,
      challengeId: body.challengeId,
      registration: body,
      origin: publicOrigin,
      client,
    });
    return json({ status: "registered" });
  }
  if (method === "POST" && path === "/remote-auth/sign-out") {
    service.signOut(session.tokenHash, session.deviceId, client);
    return json({ status: "signed-out" }, [clearCookie(SESSION_COOKIE)]);
  }
  return errorResponse(404, "not_found", "Not found");
}

export function remoteRequestOrigin(
  context: Context,
  service: RemoteAccessService,
): RequestOrigin {
  return classifyRequestOrigin({
    socket: requestSocketInfo(context.env),
    isIngressPort: (port) => service.isIngressPort(port),
    header: (name) => context.req.header(name),
  });
}

export function createRemoteAccessGate(
  service: RemoteAccessService,
): MiddlewareHandler {
  return async (context, next) => {
    const origin = remoteRequestOrigin(context, service);
    if (origin.kind === "local") {
      if (context.req.path.startsWith("/remote-auth/")) {
        return errorResponse(404, "not_found", "Not found");
      }
      return next();
    }
    const socket = requestSocketInfo(context.env);
    const client: RemoteAccessClient = {
      ip: forwardedClientAddress(
        (name) => context.req.header(name),
        socket?.remoteAddress ?? null,
      ),
      userAgent: context.req.header("user-agent") ?? "",
    };
    if (origin.via === "funnel-header") {
      service.recordDenied(client, "funnel to main listener");
      return errorResponse(
        403,
        "remote_route_misconfigured",
        "Public traffic must reach Pult through its remote access listener",
      );
    }
    if (!service.isEnabled()) {
      return errorResponse(403, "remote_access_disabled", "Remote access is off");
    }
    const publicOrigin = service.publicOriginForHost(context.req.header("host"));
    if (publicOrigin === null) {
      service.recordDenied(client, "unknown host");
      return errorResponse(
        421,
        "unknown_host",
        "This address is not registered for remote access",
      );
    }
    const path = context.req.path;
    if (isBlockedRemotePath(path)) {
      return errorResponse(404, "not_found", "Not found");
    }
    const crossSite = crossSiteProblem(context, publicOrigin);
    if (crossSite !== null) {
      service.recordDenied(client, "cross-site request");
      return errorResponse(403, "forbidden_origin", crossSite);
    }
    if (path.startsWith("/remote-auth/")) {
      try {
        return await handleAuthRoute({
          context,
          service,
          client,
          publicOrigin,
          path,
        });
      } catch (error) {
        if (error instanceof RemoteAccessError) {
          return errorResponse(
            error.status,
            error.code,
            error.message,
            error.retryAfterMs === null
              ? {}
              : {
                  "retry-after": String(
                    Math.max(1, Math.ceil(error.retryAfterMs / 1000)),
                  ),
                },
          );
        }
        throw error;
      }
    }
    const session = service.checkSession(
      readCookie(context.req.header("cookie"), SESSION_COOKIE),
    );
    if (!session.ok) {
      service.recordDenied(client, `session ${session.reason}`);
      if (wantsHtml(context)) {
        return signInPageResponse(401, service.gateId);
      }
      return errorResponse(401, "remote_sign_in_required", "Sign in to Pult", {
        [GATE_HEADER]: service.gateId,
        ...(session.reason === "missing"
          ? {}
          : { "set-cookie": clearCookie(SESSION_COOKIE) }),
      });
    }
    context.set(REMOTE_REQUEST_CONTEXT_KEY, {
      deviceId: session.deviceId,
      publicOrigin,
    });
    await next();
    try {
      context.res.headers.set("referrer-policy", "no-referrer");
      context.res.headers.set("x-content-type-options", "nosniff");
    } catch {
      return;
    }
  };
}
