import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  isAppPackageName,
  LEGACY_APP_SOURCE_PACKAGE_DIR,
} from "@pult/config/legacy-names";

export interface GithubRepository {
  owner: string;
  name: string;
}

const SOURCE_PACKAGE_RELATIVE_DIRS = [
  join("packages", "pult-app"),
  LEGACY_APP_SOURCE_PACKAGE_DIR,
];
const MAX_ANCESTOR_DEPTH = 8;

const appPackageRepositorySchema = z
  .object({
    name: z.string(),
    repository: z.object({ url: z.string() }).passthrough(),
  })
  .passthrough();

export function parseGithubRepository(url: string): GithubRepository | null {
  const withoutPrefix = url.trim().replace(/^git\+/u, "");
  let parsed: URL;
  try {
    parsed = new URL(withoutPrefix);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "github.com") {
    return null;
  }
  const segments = parsed.pathname.split("/").filter((part) => part !== "");
  if (segments.length !== 2) return null;
  const [owner, rawName] = segments;
  const name = rawName.replace(/\.git$/u, "");
  if (owner === "" || name === "") return null;
  return { owner, name };
}

export function readAppRepository(packageDir: string): GithubRepository | null {
  try {
    const parsed = appPackageRepositorySchema.safeParse(
      JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")),
    );
    if (!parsed.success || !isAppPackageName(parsed.data.name)) return null;
    return parseGithubRepository(parsed.data.repository.url);
  } catch {
    return null;
  }
}

export function resolveAppRepository(
  startDir: string = dirname(fileURLToPath(import.meta.url)),
): GithubRepository | null {
  let current = resolve(startDir);
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH; depth += 1) {
    const repository = [
      current,
      ...SOURCE_PACKAGE_RELATIVE_DIRS.map((dir) => join(current, dir)),
    ].reduce<GithubRepository | null>(
      (found, dir) => found ?? readAppRepository(dir),
      null,
    );
    if (repository !== null) return repository;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
  return null;
}
