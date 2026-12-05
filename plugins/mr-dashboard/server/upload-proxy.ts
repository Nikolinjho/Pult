import {
  parseUploadProxyQuery,
  type UploadProxyTarget,
} from "../gitlab-markdown.js";
import {
  DownloadRejectedError,
  isSourceRequestError,
  type GitlabClient,
  type GitlabDownload,
} from "./gitlab-client.js";

export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const UPLOAD_CACHE_MAX_BYTES = 48 * 1024 * 1024;
export const UPLOAD_CACHE_MAX_ENTRIES = 200;
export const UPLOAD_CACHE_TTL_MS = 60 * 60 * 1000;
export const UPLOAD_MISS_TTL_MS = 60 * 1000;

const IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/apng",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);

export function isProxiedImageType(contentType: string): boolean {
  return IMAGE_TYPES.has(contentType);
}

const RESPONSE_HEADERS = {
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "no-referrer",
};

export interface UploadProxyOptions {
  client: (sourceId: string) => Promise<GitlabClient>;
  isKnownProject: (sourceId: string, projectPath: string) => Promise<boolean>;
  now: () => number;
  maxBytes?: number;
  cacheMaxBytes?: number;
}

type CacheEntry =
  | { kind: "hit"; download: GitlabDownload; expiresAt: number }
  | { kind: "miss"; status: number; expiresAt: number };

type Outcome =
  | { kind: "hit"; download: GitlabDownload }
  | { kind: "miss"; status: number; cache: boolean };

function cacheKey(target: UploadProxyTarget): string {
  return [
    target.sourceId,
    target.projectPath.toLowerCase(),
    target.upload.secret,
    target.upload.filename,
  ].join("\n");
}

function failure(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: {
      ...RESPONSE_HEADERS,
      "content-type": "text/plain; charset=utf-8",
    },
  });
}

export interface UploadProxy {
  handle(url: URL): Promise<Response>;
  clear(): void;
}

export function createUploadProxy(options: UploadProxyOptions): UploadProxy {
  const maxBytes = options.maxBytes ?? UPLOAD_MAX_BYTES;
  const cacheMaxBytes = options.cacheMaxBytes ?? UPLOAD_CACHE_MAX_BYTES;
  const cache = new Map<string, CacheEntry>();
  const pending = new Map<string, Promise<Outcome>>();
  let cachedBytes = 0;

  function drop(key: string) {
    const entry = cache.get(key);
    if (entry?.kind === "hit") cachedBytes -= entry.download.bytes.byteLength;
    cache.delete(key);
  }

  function remember(key: string, entry: CacheEntry) {
    drop(key);
    if (entry.kind === "hit" && entry.download.bytes.byteLength > cacheMaxBytes)
      return;
    cache.set(key, entry);
    if (entry.kind === "hit") cachedBytes += entry.download.bytes.byteLength;
    for (const oldest of cache.keys()) {
      if (
        cachedBytes <= cacheMaxBytes &&
        cache.size <= UPLOAD_CACHE_MAX_ENTRIES
      )
        break;
      drop(oldest);
    }
  }

  function lookup(key: string): CacheEntry | null {
    const entry = cache.get(key);
    if (entry === undefined) return null;
    if (entry.expiresAt <= options.now()) {
      drop(key);
      return null;
    }
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  }

  async function fetchUpload(target: UploadProxyTarget): Promise<Outcome> {
    const client = await options.client(target.sourceId);
    const project = encodeURIComponent(target.projectPath);
    const secret = target.upload.secret;
    const file = encodeURIComponent(target.upload.filename);
    const download = {
      maxBytes,
      accept: isProxiedImageType,
    };
    try {
      return {
        kind: "hit",
        download: await client.download(
          `/projects/${project}/uploads/${secret}/${file}`,
          { ...download, api: true },
        ),
      };
    } catch (error) {
      if (!isSourceRequestError(error) || error.kind !== "not_found")
        throw error;
    }
    return {
      kind: "hit",
      download: await client.download(
        `/${target.projectPath.split("/").map(encodeURIComponent).join("/")}/uploads/${secret}/${file}`,
        { ...download, api: false },
      ),
    };
  }

  async function resolve(target: UploadProxyTarget): Promise<Outcome> {
    try {
      return await fetchUpload(target);
    } catch (error) {
      if (error instanceof DownloadRejectedError)
        return {
          kind: "miss",
          status: error.reason === "too_large" ? 413 : 415,
          cache: true,
        };
      if (isSourceRequestError(error) && error.kind === "not_found")
        return { kind: "miss", status: 404, cache: true };
      return { kind: "miss", status: 502, cache: false };
    }
  }

  function respond(outcome: Outcome): Response {
    if (outcome.kind === "miss")
      return failure(
        outcome.status,
        outcome.status === 413
          ? "The image is too large."
          : outcome.status === 415
            ? "The upload is not an image."
            : outcome.status === 404
              ? "Upload not found."
              : "Can't load the upload from the source.",
      );
    const { bytes, contentType } = outcome.download;
    return new Response(bytes, {
      status: 200,
      headers: {
        ...RESPONSE_HEADERS,
        "content-type": contentType,
        "content-length": String(bytes.byteLength),
        "cache-control": "private, max-age=3600",
        "content-disposition": "inline",
      },
    });
  }

  return {
    async handle(url) {
      const target = parseUploadProxyQuery(url.searchParams);
      if (target === null) return failure(400, "Invalid upload reference.");
      if (!(await options.isKnownProject(target.sourceId, target.projectPath)))
        return failure(404, "Unknown project.");
      const key = cacheKey(target);
      const cached = lookup(key);
      if (cached !== null)
        return respond(
          cached.kind === "hit"
            ? { kind: "hit", download: cached.download }
            : { kind: "miss", status: cached.status, cache: true },
        );
      let request = pending.get(key);
      if (request === undefined) {
        request = resolve(target).then((outcome) => {
          if (outcome.kind === "hit")
            remember(key, {
              kind: "hit",
              download: outcome.download,
              expiresAt: options.now() + UPLOAD_CACHE_TTL_MS,
            });
          else if (outcome.cache)
            remember(key, {
              kind: "miss",
              status: outcome.status,
              expiresAt: options.now() + UPLOAD_MISS_TTL_MS,
            });
          return outcome;
        });
        pending.set(key, request);
        void request.finally(() => pending.delete(key)).catch(() => {});
      }
      return respond(await request);
    },
    clear() {
      cache.clear();
      cachedBytes = 0;
    },
  };
}
