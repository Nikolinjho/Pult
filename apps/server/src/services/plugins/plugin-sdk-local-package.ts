import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LEGACY_SDK_SPECIFIERS } from "@pult/config/legacy-names";
import { CORE_PLUGIN_DIRECTORIES, PLUGIN_SDK_VERSION } from "@pult/domain";
import { runInstallCommand } from "./install-sources.js";

const PULT_PLUGIN_SDK_PACKAGE_NAME = "@pult/plugin-sdk";

const PLUGIN_SDK_PACKAGE_NAMES: readonly string[] = [
  PULT_PLUGIN_SDK_PACKAGE_NAME,
  ...LEGACY_SDK_SPECIFIERS,
];
const SDK_DEPENDENCY_FIELDS = [
  "dependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

const serverRuntimeDir = dirname(fileURLToPath(import.meta.url));
const bundledPluginSdkRuntimePath = join(
  serverRuntimeDir,
  "plugin-sdk-runtime.js",
);

export const pluginSdkRuntimeEntry = existsSync(bundledPluginSdkRuntimePath)
  ? bundledPluginSdkRuntimePath
  : createRequire(import.meta.url).resolve(PULT_PLUGIN_SDK_PACKAGE_NAME);

function localPluginSdkTarballPath(
  dataDir: string,
  runtimeEntryUrl: string,
): string {
  const entryKey = createHash("sha256")
    .update(runtimeEntryUrl)
    .digest("hex")
    .slice(0, 16);
  return join(
    dataDir,
    "plugins",
    CORE_PLUGIN_DIRECTORIES.cache,
    "plugin-sdk",
    `plugin-sdk-${PLUGIN_SDK_VERSION}-${entryKey}.tgz`,
  );
}

const pendingTarballs = new Map<string, Promise<string>>();

export function ensureLocalPluginSdkTarball(dataDir: string): Promise<string> {
  return ensureLocalPluginSdkTarballFor({
    dataDir,
    runtimeEntry: pluginSdkRuntimeEntry,
  });
}

export async function ensureLocalPluginSdkTarballFor(args: {
  dataDir: string;
  runtimeEntry: string;
}): Promise<string> {
  const runtimeEntryUrl = pathToFileURL(args.runtimeEntry).href;
  const target = localPluginSdkTarballPath(args.dataDir, runtimeEntryUrl);
  const existing = await stat(target).catch(() => null);
  if (existing?.isFile()) return target;
  const pending = pendingTarballs.get(target);
  if (pending !== undefined) return pending;
  const building = buildLocalPluginSdkTarball(target, runtimeEntryUrl).finally(
    () => {
      pendingTarballs.delete(target);
    },
  );
  pendingTarballs.set(target, building);
  return building;
}

async function buildLocalPluginSdkTarball(
  target: string,
  runtimeEntryUrl: string,
): Promise<string> {
  const cacheDir = dirname(target);
  await mkdir(cacheDir, { recursive: true });
  const workDir = await mkdtemp(join(cacheDir, "plugin-sdk-build-"));
  try {
    const packageDir = join(workDir, "package");
    await mkdir(packageDir);
    await writeFile(
      join(packageDir, "package.json"),
      `${JSON.stringify(
        {
          name: PULT_PLUGIN_SDK_PACKAGE_NAME,
          version: PLUGIN_SDK_VERSION,
          type: "module",
          main: "./index.js",
          exports: { ".": "./index.js" },
        },
        null,
        2,
      )}\n`,
    );
    await writeFile(
      join(packageDir, "index.js"),
      `export * from ${JSON.stringify(runtimeEntryUrl)};\n`,
    );
    const packed = await packNpmDirectory(packageDir, join(workDir, "out"));
    await rename(packed, target);
    return target;
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

export async function packNpmDirectory(
  packageDir: string,
  destination: string,
): Promise<string> {
  await mkdir(destination, { recursive: true });
  await runInstallCommand("npm", [
    "pack",
    "--ignore-scripts",
    "--pack-destination",
    destination,
    "--",
    packageDir,
  ]);
  return singleTarballIn(destination);
}

export async function singleTarballIn(directory: string): Promise<string> {
  const tarballs = (await readdir(directory)).filter((name) =>
    name.endsWith(".tgz"),
  );
  const [tarball] = tarballs;
  if (tarball === undefined || tarballs.length !== 1) {
    throw new Error(
      `npm pack left ${tarballs.length} tarballs in ${directory}, expected 1`,
    );
  }
  return join(directory, tarball);
}

export function withLocalPluginSdk(
  manifest: Record<string, unknown>,
  sdkTarball: string,
): Record<string, unknown> {
  const sdkSpec = `file:${sdkTarball}`;
  const result: Record<string, unknown> = { ...manifest };
  for (const field of SDK_DEPENDENCY_FIELDS) {
    const dependencies = manifest[field];
    if (typeof dependencies !== "object" || dependencies === null) continue;
    const entries = Object.entries(dependencies);
    if (!entries.some(([name]) => PLUGIN_SDK_PACKAGE_NAMES.includes(name))) {
      continue;
    }
    result[field] = {
      ...Object.fromEntries(
        entries.filter(([name]) => !PLUGIN_SDK_PACKAGE_NAMES.includes(name)),
      ),
      [PULT_PLUGIN_SDK_PACKAGE_NAME]: sdkSpec,
    };
  }
  return result;
}

export function localPluginSdkOverrides(
  sdkTarball: string,
): Record<string, string> {
  return Object.fromEntries(
    PLUGIN_SDK_PACKAGE_NAMES.map((name) => [name, `file:${sdkTarball}`]),
  );
}
