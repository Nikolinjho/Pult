import { createNodePultSdk, type PultSdk } from "@pult/sdk/node";
import {
  CALLER_THREAD_HEADER_NAME,
  CLI_REQUEST_HEADER_NAME,
} from "@pult/config/app-surface";
import type { Dispatcher } from "undici";
import { resolveContextThreadId } from "./context-env.js";

type CliRequestInit = RequestInit & { dispatcher?: Dispatcher };

export function cliFetch(
  input: RequestInfo | URL,
  init?: CliRequestInit,
): Promise<Response> {
  return fetch(input, init);
}

function cliSdkFetch(
  timeoutMs: number | undefined,
  dispatcher: Dispatcher | undefined,
): typeof cliFetch {
  return (input, init) => {
    const base = dispatcher === undefined ? init : { ...init, dispatcher };
    const headers = new Headers(base?.headers);
    headers.set(CLI_REQUEST_HEADER_NAME, "1");
    const callerThreadId = resolveContextThreadId();
    if (callerThreadId !== undefined) {
      headers.set(CALLER_THREAD_HEADER_NAME, callerThreadId);
    }
    if (timeoutMs === undefined) return cliFetch(input, { ...base, headers });
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    return cliFetch(input, {
      ...base,
      headers,
      signal: base?.signal
        ? AbortSignal.any([base.signal, timeoutSignal])
        : timeoutSignal,
    });
  };
}

export function createCliPultSdk(
  baseUrl: string,
  timeoutMs?: number,
  dispatcher?: Dispatcher,
): PultSdk {
  return createNodePultSdk({
    baseUrl,
    fetch: cliSdkFetch(timeoutMs, dispatcher),
  });
}
