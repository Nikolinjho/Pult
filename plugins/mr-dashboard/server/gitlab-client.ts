import { z } from "zod";
import type { SourceErrorKind } from "../contract.js";

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const DEFAULT_PAGE_SIZE = 100;
export const DEFAULT_MAX_PAGES = 3;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export class SourceRequestError extends Error {
  readonly kind: SourceErrorKind;
  readonly status: number | null;

  constructor(kind: SourceErrorKind, message: string, status: number | null) {
    super(message);
    this.name = "SourceRequestError";
    this.kind = kind;
    this.status = status;
  }
}

export function isSourceRequestError(
  error: unknown,
): error is SourceRequestError {
  return error instanceof SourceRequestError;
}

const gitlabErrorBodySchema = z
  .object({
    message: z.unknown().optional(),
    error: z.string().optional(),
    error_description: z.string().optional(),
    scope: z.string().optional(),
  })
  .passthrough();

function describeGitlabMessage(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(String).join("; ");
  if (typeof value === "object" && value !== null) {
    return Object.entries(value)
      .map(([field, detail]) =>
        `${field} ${Array.isArray(detail) ? detail.join(", ") : String(detail)}`.trim(),
      )
      .join("; ");
  }
  return null;
}

function gitlabErrorText(raw: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const trimmed = raw.trim();
    return trimmed.length > 0 && trimmed.length <= 300 ? trimmed : null;
  }
  const body = gitlabErrorBodySchema.safeParse(parsed);
  if (!body.success) return null;
  const parts = [
    body.data.error_description ?? null,
    describeGitlabMessage(body.data.message),
    body.data.error ?? null,
    body.data.scope === undefined
      ? null
      : `Required scope: ${body.data.scope}.`,
  ].filter((part): part is string => part !== null && part.length > 0);
  return parts.length > 0 ? parts.join(" ") : null;
}

function hostLabel(host: string): string {
  try {
    return new URL(host).host;
  } catch {
    return host;
  }
}

function classifyStatus(
  status: number,
  host: string,
  detail: string | null,
): SourceRequestError {
  const suffix = detail === null ? "" : ` ${detail}`;
  if (status === 401)
    return new SourceRequestError(
      "unauthorized",
      `${hostLabel(host)} rejected the token (401). Check that it is valid and not expired.${suffix}`,
      status,
    );
  if (status === 403)
    return new SourceRequestError(
      "forbidden",
      `${hostLabel(host)} refused the request (403). The token may lack the api scope.${suffix}`,
      status,
    );
  if (status === 404)
    return new SourceRequestError(
      "not_found",
      `Not found on ${hostLabel(host)} (404).${suffix}`,
      status,
    );
  return new SourceRequestError(
    "other",
    `${hostLabel(host)} answered ${status}.${suffix}`,
    status,
  );
}

export interface GitlabClientOptions {
  host: string;
  token: string;
  fetch: FetchLike;
  timeoutMs?: number;
  signal?: AbortSignal;
}

type QueryValue = string | number | boolean;

export interface GitlabRequest {
  method?: "GET" | "POST" | "PUT";
  query?: Record<string, QueryValue>;
  body?: Record<string, unknown>;
}

export interface GitlabClient {
  readonly host: string;
  json<T>(
    path: string,
    schema: z.ZodType<T>,
    request?: GitlabRequest,
  ): Promise<T>;
  paginate<T>(
    path: string,
    schema: z.ZodType<T>,
    options?: {
      query?: Record<string, QueryValue>;
      perPage?: number;
      maxPages?: number;
    },
  ): Promise<{ items: T[]; complete: boolean }>;
  textTail(
    path: string,
    maxBytes: number,
  ): Promise<{ text: string; truncated: boolean }>;
  download(
    path: string,
    options: GitlabDownloadOptions,
  ): Promise<GitlabDownload>;
}

export interface GitlabDownloadOptions {
  api: boolean;
  maxBytes: number;
  accept: (contentType: string) => boolean;
}

export interface GitlabDownload {
  contentType: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export const DOWNLOAD_MAX_REDIRECTS = 3;

export class DownloadRejectedError extends Error {
  readonly reason: "too_large" | "unsupported_type";

  constructor(reason: "too_large" | "unsupported_type", message: string) {
    super(message);
    this.name = "DownloadRejectedError";
    this.reason = reason;
  }
}

export function normalizeHost(raw: string): string {
  const trimmed = raw.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  const url = new URL(withScheme);
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error("Use an http or https address");
  const pathname = url.pathname.replace(/\/+$/, "");
  return `${url.protocol}//${url.host}${pathname}`;
}

export function encodeProjectPath(projectPath: string): string {
  return encodeURIComponent(projectPath);
}

export function createGitlabClient(options: GitlabClientOptions): GitlabClient {
  const host = options.host.replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

  function url(path: string, query: Record<string, QueryValue> | undefined) {
    const target = new URL(`${host}/api/v4${path}`);
    for (const [name, value] of Object.entries(query ?? {}))
      target.searchParams.set(name, String(value));
    return target.toString();
  }

  async function send(path: string, request: GitlabRequest): Promise<Response> {
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (options.signal !== undefined) signals.push(options.signal);
    const headers: Record<string, string> = {
      "private-token": options.token,
      accept: "application/json",
    };
    if (request.body !== undefined)
      headers["content-type"] = "application/json";
    let response: Response;
    try {
      response = await options.fetch(url(path, request.query), {
        method: request.method ?? "GET",
        headers,
        ...(request.body === undefined
          ? {}
          : { body: JSON.stringify(request.body) }),
        signal: AbortSignal.any(signals),
        redirect: "manual",
      });
    } catch (error) {
      if (options.signal?.aborted === true) throw error;
      const timedOut =
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      throw new SourceRequestError(
        "unreachable",
        timedOut
          ? `Can't reach ${hostLabel(host)}: no answer within ${Math.round(timeoutMs / 1000)} seconds. Check the VPN or network.`
          : `Can't reach ${hostLabel(host)}. Check the address, VPN or network.`,
        null,
      );
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      throw new SourceRequestError(
        "other",
        `${hostLabel(host)} redirected the request${location === null ? "" : ` to ${location}`}. Use the final address of the GitLab server.`,
        response.status,
      );
    }
    if (!response.ok) {
      let detail: string | null = null;
      try {
        detail = gitlabErrorText(await response.text());
      } catch {}
      throw classifyStatus(response.status, host, detail);
    }
    return response;
  }

  async function fetchRedirecting(
    start: URL,
    accept: string,
  ): Promise<Response> {
    const origin = new URL(host).origin;
    let target = start;
    for (let hop = 0; hop <= DOWNLOAD_MAX_REDIRECTS; hop += 1) {
      const signals = [AbortSignal.timeout(timeoutMs)];
      if (options.signal !== undefined) signals.push(options.signal);
      const headers: Record<string, string> = { accept };
      if (target.origin === origin) headers["private-token"] = options.token;
      let response: Response;
      try {
        response = await options.fetch(target.toString(), {
          method: "GET",
          headers,
          signal: AbortSignal.any(signals),
          redirect: "manual",
        });
      } catch (error) {
        if (options.signal?.aborted === true) throw error;
        throw new SourceRequestError(
          "unreachable",
          `Can't reach ${hostLabel(target.toString())}.`,
          null,
        );
      }
      if (response.status < 300 || response.status >= 400) return response;
      const location = response.headers.get("location");
      if (location === null) return response;
      const next = new URL(location, target);
      if (next.protocol !== "https:" && next.protocol !== "http:")
        throw new SourceRequestError(
          "other",
          `${hostLabel(host)} redirected to an unsupported address.`,
          response.status,
        );
      await response.body?.cancel();
      target = next;
    }
    throw new SourceRequestError(
      "other",
      `${hostLabel(host)} redirected too many times.`,
      null,
    );
  }

  async function readJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new SourceRequestError(
        "other",
        `${hostLabel(host)} returned a response that is not JSON. Check that the address points to GitLab.`,
        response.status,
      );
    }
  }

  function parse<T>(schema: z.ZodType<T>, value: unknown, path: string): T {
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    throw new SourceRequestError(
      "other",
      `${hostLabel(host)} returned an unexpected response for ${path.split("?")[0]}.`,
      null,
    );
  }

  return {
    host,
    async json(path, schema, request = {}) {
      const response = await send(path, request);
      return parse(schema, await readJson(response), path);
    },
    async paginate(path, schema, paging = {}) {
      const perPage = paging.perPage ?? DEFAULT_PAGE_SIZE;
      const maxPages = paging.maxPages ?? DEFAULT_MAX_PAGES;
      const items: z.infer<typeof schema>[] = [];
      let page = 1;
      for (let count = 0; count < maxPages; count += 1) {
        const response = await send(path, {
          query: { ...paging.query, per_page: perPage, page },
        });
        const body = parse(
          z.array(z.unknown()),
          await readJson(response),
          path,
        );
        for (const entry of body) items.push(parse(schema, entry, path));
        const next = Number(response.headers.get("x-next-page") ?? "");
        if (!Number.isInteger(next) || next <= page)
          return { items, complete: true };
        page = next;
      }
      return { items, complete: false };
    },
    async textTail(path, maxBytes) {
      const response = await send(path, {});
      if (response.body === null) return { text: "", truncated: false };
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let kept = 0;
      let dropped = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        kept += value.byteLength;
        while (chunks.length > 1 && kept - chunks[0]!.byteLength >= maxBytes) {
          kept -= chunks.shift()!.byteLength;
          dropped = true;
        }
      }
      const all = Buffer.concat(chunks);
      const truncated = dropped || all.byteLength > maxBytes;
      const tail = truncated ? all.subarray(all.byteLength - maxBytes) : all;
      let text = tail.toString("utf8");
      if (truncated) {
        const newline = text.indexOf("\n");
        if (newline >= 0) text = text.slice(newline + 1);
      }
      return { text, truncated };
    },
    async download(path, download) {
      const start = new URL(
        download.api ? `${host}/api/v4${path}` : `${host}${path}`,
      );
      const response = await fetchRedirecting(start, "image/*");
      if (!response.ok) {
        await response.body?.cancel();
        throw classifyStatus(response.status, host, null);
      }
      const contentType = (response.headers.get("content-type") ?? "")
        .split(";")[0]!
        .trim()
        .toLowerCase();
      if (!download.accept(contentType)) {
        await response.body?.cancel();
        throw new DownloadRejectedError(
          "unsupported_type",
          `Not an image (${contentType || "no content type"}).`,
        );
      }
      const declared = Number(response.headers.get("content-length") ?? "");
      if (Number.isFinite(declared) && declared > download.maxBytes) {
        await response.body?.cancel();
        throw new DownloadRejectedError(
          "too_large",
          `The file is larger than ${download.maxBytes} bytes.`,
        );
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (response.body !== null) {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > download.maxBytes) {
            await reader.cancel();
            throw new DownloadRejectedError(
              "too_large",
              `The file is larger than ${download.maxBytes} bytes.`,
            );
          }
          chunks.push(value);
        }
      }
      return { contentType, bytes: new Uint8Array(Buffer.concat(chunks)) };
    },
  };
}
