import {
  publicApiRoutes,
  typedRoutes,
  type PublicApiSchema,
} from "@pult/server-contract";
import type { Hono, MiddlewareHandler } from "hono";
import { ApiError } from "../errors.js";
import { getRemoteRequest } from "../services/remote-access/gate.js";
import {
  RemoteAccessError,
  type RemoteAccessService,
} from "../services/remote-access/service.js";

const localOnly: MiddlewareHandler = async (context, next) => {
  if (getRemoteRequest(context) !== null) {
    throw new ApiError(
      403,
      "remote_access_local_only",
      "Manage remote access from Pult on the server's machine",
    );
  }
  return next();
};

async function run<T>(work: () => T | Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RemoteAccessError) {
      throw new ApiError(error.status, error.code, error.message);
    }
    throw error;
  }
}

export function registerRemoteAccessRoutes(
  app: Hono,
  service: RemoteAccessService,
): void {
  const { del, get, post, put } = typedRoutes<PublicApiSchema>(app, {
    onValidationError: (message) =>
      new ApiError(400, "invalid_request", message),
  });
  const routes = publicApiRoutes.remoteAccess;
  app.use("/remote-access", localOnly);
  app.use("/remote-access/*", localOnly);

  get(routes.status, (context) => {
    return context.json(service.status());
  });
  put(routes.update, async (context, payload) => {
    return context.json(await run(() => service.setEnabled(payload.enabled)));
  });
  put(routes.setPassword, async (context, payload) => {
    return context.json(await run(() => service.setPassword(payload.password)));
  });
  del(routes.clearPassword, async (context) => {
    return context.json(await run(() => service.clearPassword()));
  });
  put(routes.setPublicOrigin, async (context, payload) => {
    const providerId = context.req.param("providerId");
    await run(() => service.setPublicOrigin(providerId, payload.origin));
    return context.json(service.status());
  });
  post(routes.createSignInLink, async (context, payload) => {
    return context.json(
      await run(() => service.createSignInLink(payload.providerId)),
    );
  });
  get(routes.signInLinkState, (context) => {
    return context.json(service.signInLinkState(context.req.param("linkId")));
  });
  get(routes.devices, (context) => {
    return context.json({ devices: service.devices() });
  });
  post(routes.approveDevice, async (context) => {
    const deviceId = context.req.param("deviceId");
    return context.json(await run(() => service.decide(deviceId, "approve")));
  });
  post(routes.denyDevice, async (context) => {
    const deviceId = context.req.param("deviceId");
    return context.json(await run(() => service.decide(deviceId, "deny")));
  });
  post(routes.revokeDevice, async (context) => {
    const deviceId = context.req.param("deviceId");
    return context.json(await run(() => service.revoke(deviceId)));
  });
  get(routes.passkeys, (context) => {
    return context.json({ passkeys: service.passkeys() });
  });
  del(routes.removePasskey, async (context) => {
    const credentialId = context.req.param("credentialId");
    return context.json(await run(() => service.removePasskey(credentialId)));
  });
  get(routes.audit, (context, query) => {
    return context.json({ entries: service.auditLog(query.limit ?? 100) });
  });
  post(routes.unlock, (context) => {
    return context.json(service.unlock());
  });
}
