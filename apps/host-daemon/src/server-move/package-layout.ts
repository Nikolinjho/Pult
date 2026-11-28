import { readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import { LEGACY_APP_PACKAGE_NAME } from "@pult/config/legacy-names";
import { pathExists } from "./fs.js";

const PULT_APP_VERSION_DEV_FALLBACK = "0.0.0-dev";
const PULT_APP_PACKAGE_NAME = "pult-app";

const packageJsonVersionSchema = z.object({ version: z.string().min(1) });

export function resolvePackagedPultAppRoot(
  daemonEntryPath: string | null,
): string | null {
  if (daemonEntryPath === null) {
    return null;
  }
  const distDir = dirname(resolve(daemonEntryPath));
  const hostDaemonDir = dirname(distDir);
  if (
    basename(daemonEntryPath) !== "daemon-bundle.mjs" ||
    basename(distDir) !== "dist" ||
    basename(hostDaemonDir) !== "host-daemon"
  ) {
    return null;
  }
  return dirname(hostDaemonDir);
}

export function npmPrefixPultAppRoots(npmPrefix: string): string[] {
  return [PULT_APP_PACKAGE_NAME, LEGACY_APP_PACKAGE_NAME].map((name) =>
    join(npmPrefix, "lib", "node_modules", name),
  );
}

export async function resolvePultServerEntry(
  packageRoot: string,
): Promise<string | null> {
  const serverEntry = join(packageRoot, "dist", "pult-server.js");
  const required = [
    join(packageRoot, "dist", "pult-app.js"),
    serverEntry,
    join(packageRoot, "server", "dist", "index.js"),
    join(packageRoot, "app", "dist", "index.html"),
  ];
  for (const path of required) {
    if (!(await pathExists(path))) {
      return null;
    }
  }
  return serverEntry;
}

export async function resolvePultAppLauncherEntry(
  packageRoot: string,
): Promise<string | null> {
  const entry = join(packageRoot, "dist", "pult-app.js");
  return (await pathExists(entry)) ? entry : null;
}

export async function readPultAppVersion(args: {
  env: NodeJS.ProcessEnv;
  packageRoot: string | null;
}): Promise<string> {
  const configured = args.env.PULT_APP_VERSION?.trim();
  if (configured !== undefined && configured !== "") {
    return configured;
  }
  if (args.packageRoot === null) {
    return PULT_APP_VERSION_DEV_FALLBACK;
  }
  try {
    return packageJsonVersionSchema.parse(
      JSON.parse(
        await readFile(join(args.packageRoot, "package.json"), "utf8"),
      ),
    ).version;
  } catch {
    return PULT_APP_VERSION_DEV_FALLBACK;
  }
}
