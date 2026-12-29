import type { AppInstallKind } from "@pult/config/app-install";
import { recordInstalledAppVersion, type DbConnection } from "@pult/db";
import semver from "semver";
import { z } from "zod";
import type { SystemVersionResponse } from "@pult/server-contract";
import type { GithubRepository } from "./app-repository.js";
import {
  fetchPublishedChanges,
  type PublishedChanges,
} from "./app-version-changes.js";
import type { ServerLogger, ServerRuntimeConfig } from "../../types.js";

const RELEASE_TIMEOUT_MS = 5_000;
const RELEASE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const githubReleaseResponseSchema = z
  .object({
    tag_name: z.string().min(1),
    html_url: z.string().min(1),
  })
  .passthrough();

const githubReleaseListSchema = z.array(
  githubReleaseResponseSchema.extend({ draft: z.boolean() }),
);

const CHANNEL_TAG_PATTERN = /^v?\d+\.\d+\.\d+(?:-rc\.\d+)?$/u;

export interface AppVersionService {
  getSystemVersion(
    args?: AppVersionGetSystemVersionArgs,
  ): Promise<SystemVersionResponse>;
}

interface AppVersionGetSystemVersionArgs {
  includeChanges?: boolean;
  forceRefresh?: boolean;
}

interface CreateAppVersionServiceArgs {
  db?: DbConnection;
  installKind: AppInstallKind | null;
  sourceCommit: string | null;
  config: Pick<ServerRuntimeConfig, "appVersion" | "isDevelopment">;
  fetchImpl?: typeof fetch;
  logger: ServerLogger;
  cacheTtlMs?: number;
  now?: () => number;
  repository: GithubRepository | null;
  includeCandidates?: () => boolean;
}

interface LatestRelease {
  version: string;
  url: string;
}

interface LatestReleaseCacheEntry extends LatestRelease {
  cachedAt: number;
  candidates: boolean;
}

function newestChannelRelease(
  releases: z.infer<typeof githubReleaseListSchema>,
): z.infer<typeof githubReleaseResponseSchema> | null {
  return releases
    .filter(
      ({ draft, tag_name }) => !draft && CHANNEL_TAG_PATTERN.test(tag_name),
    )
    .reduce<z.infer<typeof githubReleaseResponseSchema> | null>(
      (newest, release) =>
        newest === null || semver.gt(release.tag_name, newest.tag_name)
          ? release
          : newest,
      null,
    );
}

function rateLimitReset(response: Response, now: number): number | null {
  const { status, headers } = response;
  const exhausted = headers.get("x-ratelimit-remaining") === "0";
  const retryAfter = headers.get("retry-after");
  if (status !== 429 && !(status === 403 && (exhausted || retryAfter !== null)))
    return null;

  const delay = Number(retryAfter) * 1000;
  if (Number.isFinite(delay) && delay > 0) return now + delay;
  const reset = Number(headers.get("x-ratelimit-reset")) * 1000;
  return exhausted && Number.isFinite(reset) && reset > now
    ? reset
    : now + 60_000;
}

export function createAppVersionService(
  args: CreateAppVersionServiceArgs,
): AppVersionService {
  const fetchImpl = args.fetchImpl ?? fetch;
  const cacheTtlMs =
    args.cacheTtlMs ??
    (args.installKind === "desktop" ? 10 * 60 * 1000 : RELEASE_CACHE_TTL_MS);
  const now = args.now ?? (() => Date.now());
  const logger = args.logger;
  const config = args.config;
  const installKind = args.installKind;
  const sourceCommit = args.sourceCommit;
  const repository = args.repository;
  const installed = semver.valid(config.appVersion);
  const previous =
    !config.isDevelopment &&
    args.db &&
    installed &&
    !semver.prerelease(installed)
      ? semver.valid(recordInstalledAppVersion(args.db, installed))
      : null;
  const previousVersion =
    previous && installed && semver.lt(previous, installed) ? previous : null;

  let cache: LatestReleaseCacheEntry | null = null;
  let inflight: {
    candidates: boolean;
    request: Promise<LatestRelease | null>;
  } | null = null;
  let apiLimitedUntil = 0;
  let changesCache: { data: PublishedChanges; cachedAt: number } | null = null;
  let changesRequest: Promise<PublishedChanges> | null = null;

  async function getChanges(
    target: GithubRepository,
    from: string,
    force: boolean,
  ): Promise<PublishedChanges> {
    if (
      !force &&
      changesCache?.data.complete &&
      now() - changesCache.cachedAt < cacheTtlMs
    )
      return changesCache.data;
    if (changesRequest) return changesRequest;
    if (now() < apiLimitedUntil)
      return { complete: false, releases: changesCache?.data.releases ?? [] };
    changesRequest = fetchPublishedChanges({
      repository: target,
      from,
      to: config.appVersion,
      fetchImpl,
      signal: AbortSignal.timeout(RELEASE_TIMEOUT_MS),
      logger,
      onHttpError(response) {
        const reset = rateLimitReset(response, now());
        if (reset !== null) apiLimitedUntil = reset;
      },
    });
    try {
      const data = await changesRequest;
      if (data.complete || data.releases.length > 0)
        changesCache = { data, cachedAt: now() };
      return data;
    } finally {
      changesRequest = null;
    }
  }

  async function fetchReleaseRedirect(
    target: GithubRepository,
    signal: AbortSignal,
  ): Promise<LatestRelease | null> {
    const releases = `https://github.com/${target.owner}/${target.name}/releases`;
    const response = await fetchImpl(`${releases}/latest`, {
      method: "HEAD",
      redirect: "manual",
      signal,
    });
    const url = response.headers.get("location");
    const prefix = `${releases}/tag/`;
    if (response.status === 302 && url?.startsWith(prefix)) {
      const tag = url.slice(prefix.length);
      const version = semver.valid(tag);
      if (version && /^v?\d+\.\d+\.\d+$/u.test(tag)) return { version, url };
    }
    logger.warn(
      { status: response.status, url: `${releases}/latest` },
      "GitHub did not redirect to a stable release of this repository",
    );
    return null;
  }

  async function fetchLatestRelease(
    target: GithubRepository,
    candidates: boolean,
  ): Promise<LatestRelease | null> {
    const releases = `https://api.github.com/repos/${target.owner}/${target.name}/releases`;
    const releaseUrl = candidates
      ? `${releases}?per_page=100`
      : `${releases}/latest`;
    const controller = new AbortController();
    const timeoutHandle = setTimeout(
      () => controller.abort(),
      RELEASE_TIMEOUT_MS,
    );
    try {
      if (now() < apiLimitedUntil)
        return await fetchReleaseRedirect(target, controller.signal);
      const response = await fetchImpl(releaseUrl, {
        headers: { accept: "application/vnd.github+json" },
        signal: controller.signal,
      });
      if (!response.ok) {
        const reset = rateLimitReset(response, now());
        if (reset !== null) {
          apiLimitedUntil = reset;
          await response.body?.cancel();
          return await fetchReleaseRedirect(target, controller.signal);
        }
        logger.warn(
          { status: response.status, url: releaseUrl },
          "Failed to fetch the latest GitHub release",
        );
        return null;
      }
      const body: unknown = await response.json();
      const parsed = candidates
        ? githubReleaseListSchema
            .transform(newestChannelRelease)
            .safeParse(body)
        : githubReleaseResponseSchema.safeParse(body);
      if (!parsed.success) {
        logger.warn(
          { url: releaseUrl, issue: parsed.error.message },
          "GitHub release response did not match expected shape",
        );
        return null;
      }
      if (parsed.data === null) {
        logger.warn({ url: releaseUrl }, "GitHub has no published releases");
        return null;
      }
      const version = parsed.data.tag_name.replace(/^v/u, "");
      if (semver.valid(version) === null) {
        logger.warn(
          { url: releaseUrl, tag: parsed.data.tag_name },
          "GitHub release tag is not a valid semver version",
        );
        return null;
      }
      return { version, url: parsed.data.html_url };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn(
        { url: releaseUrl, error: message },
        "GitHub release lookup failed",
      );
      return null;
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  async function getLatestRelease(
    target: GithubRepository,
    options?: { forceRefresh?: boolean },
  ): Promise<LatestRelease | null> {
    const currentTime = now();
    const candidates = args.includeCandidates?.() ?? false;
    if (
      options?.forceRefresh !== true &&
      cache !== null &&
      cache.candidates === candidates &&
      currentTime - cache.cachedAt < cacheTtlMs
    ) {
      return cache;
    }
    if (inflight?.candidates === candidates) {
      return inflight.request;
    }
    const request = (async () => {
      const result = await fetchLatestRelease(target, candidates);
      if (result !== null) {
        cache = { ...result, candidates, cachedAt: now() };
      }
      return result;
    })();
    inflight = { candidates, request };
    try {
      return await request;
    } finally {
      if (inflight?.request === request) {
        inflight = null;
      }
    }
  }

  return {
    async getSystemVersion(
      args: AppVersionGetSystemVersionArgs = {},
    ): Promise<SystemVersionResponse> {
      const baseResponse: SystemVersionResponse = {
        currentCommit: installKind === "source" ? sourceCommit : null,
        installKind,
        currentVersion: config.appVersion,
        latestVersion: null,
        source: "github",
        releaseUrl: null,
        updateAvailable: false,
        isDevelopment: config.isDevelopment,
        upgradeCommand: "",
      };

      if (config.isDevelopment || repository === null) {
        return baseResponse;
      }

      const release = await getLatestRelease(repository, {
        forceRefresh: args.forceRefresh,
      });
      if (previousVersion) {
        baseResponse.previousVersion = previousVersion;
        if (args.includeChanges)
          baseResponse.changes = await getChanges(
            repository,
            previousVersion,
            args.forceRefresh === true,
          );
      }
      if (release === null) {
        return baseResponse;
      }
      const latestVersion = release.version;
      const releaseResponse: SystemVersionResponse = {
        ...baseResponse,
        latestVersion,
        releaseUrl: release.url,
        upgradeCommand:
          installKind === "desktop"
            ? ""
            : `git fetch --tags && git checkout v${latestVersion} && node scripts/reinstall-pult.mjs`,
      };

      const parsedCurrent = semver.parse(config.appVersion);
      const parsedLatest = semver.parse(latestVersion);
      if (parsedCurrent === null || parsedLatest === null) {
        logger.warn(
          {
            currentVersion: config.appVersion,
            latestVersion,
          },
          "Skipping update check because a version is not valid semver",
        );
        return releaseResponse;
      }

      return {
        ...releaseResponse,
        updateAvailable: semver.gt(parsedLatest, parsedCurrent),
      };
    },
  };
}
