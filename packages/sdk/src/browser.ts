import {
  createPultSdk,
  createBuiltinPlanCommandTextInput,
  type PultSdk,
  type PultSdkAreas,
} from "./core.js";
import { createHttpTransport } from "./transport-http.js";
import type {
  PultRealtimeSocketFactory,
  PultSdkContext,
  PultSdkTransport,
} from "./transport.js";

export interface CreateBrowserTransportArgs {
  baseUrl?: string;
  fetch?: typeof fetch;
  realtimeUrl?: string;
  websocket?: PultRealtimeSocketFactory;
}

export interface CreateBrowserPultSdkArgs extends CreateBrowserTransportArgs {
  context?: PultSdkContext;
}

export type BrowserPultSdk = PultSdkAreas;

export function createBrowserTransport(
  args: CreateBrowserTransportArgs = {},
): PultSdkTransport {
  return createHttpTransport({
    baseUrl: args.baseUrl,
    fetch: args.fetch,
    realtimeUrl: args.realtimeUrl,
    runtime: "browser",
    websocket: args.websocket,
  });
}

export function createBrowserPultSdk(
  args: CreateBrowserPultSdkArgs = {},
): BrowserPultSdk {
  return createPultSdk({
    context: args.context,
    transport: createBrowserTransport(args),
  });
}

export { PultHttpError } from "./http-error.js";
export { PultRequestTimeoutError } from "./response.js";
export type { PultHttpErrorArgs } from "./http-error.js";
export { createPultSdk, createBuiltinPlanCommandTextInput, createHttpTransport };
export type { PultSdk, PultSdkAreas, PultSdkContext, PultSdkTransport };
export type * from "./areas/skills.js";
export type * from "./public-types.js";
