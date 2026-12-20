import type { SystemVersionResponse } from "@pult/server-contract";
import semver from "semver";
import { z } from "zod";
import type { ServerLogger } from "../../types.js";
import type { GithubRepository } from "./app-repository.js";

export type PublishedChanges = NonNullable<SystemVersionResponse["changes"]>;

const MAX_PAGES = 5;
const releaseSchema = z.object({
  tag_name: z.string(),
  name: z.string().nullish(),
  body: z.string().nullish(),
  draft: z.boolean(),
  prerelease: z.boolean(),
});

export async function fetchPublishedChanges(args: {
  repository: GithubRepository;
  from: string;
  to: string;
  fetchImpl: typeof fetch;
  signal: AbortSignal;
  logger: ServerLogger;
  onHttpError: (response: Response) => void;
}): Promise<PublishedChanges> {
  const { owner, name } = args.repository;
  const url = `https://api.github.com/repos/${owner}/${name}/releases`;
  const releases = new Map<string, PublishedChanges["releases"][number]>();
  let complete = false;
  let invalidRow = false;
  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const response = await args.fetchImpl(
        `${url}?per_page=100&page=${page}`,
        {
          headers: { accept: "application/vnd.github+json" },
          signal: args.signal,
        },
      );
      if (!response.ok) {
        args.onHttpError(response);
        await response.body?.cancel();
        args.logger.warn(
          { url, status: response.status },
          "Failed to fetch published releases",
        );
        break;
      }
      const rows = z.array(z.unknown()).parse(await response.json());
      for (const row of rows) {
        const parsed = releaseSchema.safeParse(row);
        if (!parsed.success) {
          invalidRow = true;
          continue;
        }
        const { tag_name: tag, draft, prerelease, name, body } = parsed.data;
        if (draft || prerelease || !/^v?\d+\.\d+\.\d+$/u.test(tag)) continue;
        const version = semver.valid(tag);
        if (
          !version ||
          semver.lte(version, args.from) ||
          semver.gt(version, args.to) ||
          releases.has(version)
        )
          continue;
        const title = name?.trim() ?? "";
        releases.set(version, {
          version,
          title: title === version || title === `v${version}` ? "" : title,
          body: body?.trim() ?? "",
        });
      }
      if (!response.headers.get("link")?.includes('rel="next"')) {
        complete = !invalidRow;
        break;
      }
    }
  } catch (error) {
    args.logger.warn({ url, error }, "Published release lookup failed");
  }
  return {
    complete,
    releases: [...releases.values()].sort((a, b) =>
      semver.rcompare(a.version, b.version),
    ),
  };
}
