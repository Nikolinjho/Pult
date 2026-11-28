import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import {
  defaultCommandRunner,
  resolvePultAppPackage,
  type PultAppArtifactCommandRunner,
} from "../install/pult-app-artifact.js";

const REQUIRED_PACKAGE_PATHS = [
  "dist/pult-server.js",
  "dist/pult-app.js",
  "server/dist",
  "app/dist",
] as const;
const PACKAGE_SIZE_SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([
  "node_modules",
]);

export interface FullPultAppArtifact {
  path: string;
  sha256: string;
  sizeBytes: number;
  version: string;
}

export type FullPultAppArtifactAvailability =
  | { available: true; unpackedSizeBytes: number; version: string }
  | { available: false; reason: string };

export interface FullPultAppArtifactService {
  availability(): Promise<FullPultAppArtifactAvailability>;
  build(): Promise<FullPultAppArtifact>;
}

export interface CreateFullPultAppArtifactServiceArgs {
  commandRunner?: PultAppArtifactCommandRunner;
  dataDir: string;
  serverEntryUrl: string;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

async function packageSizeBytes(root: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      if (!PACKAGE_SIZE_SKIPPED_DIRECTORIES.has(entry.name)) {
        total += await packageSizeBytes(path);
      }
      continue;
    }
    if (entry.isFile()) {
      total += (await stat(path)).size;
    }
  }
  return total;
}

export function createFullPultAppArtifactService(
  args: CreateFullPultAppArtifactServiceArgs,
): FullPultAppArtifactService {
  const cacheDir = join(args.dataDir, "install-cache");
  let artifactPromise: Promise<FullPultAppArtifact> | undefined;
  let packageSize:
    | { root: string; version: string; sizeBytes: number }
    | undefined;

  async function packagedSizeBytes(
    root: string,
    version: string,
  ): Promise<number> {
    if (packageSize?.root !== root || packageSize.version !== version) {
      packageSize = { root, version, sizeBytes: await packageSizeBytes(root) };
    }
    return packageSize.sizeBytes;
  }

  async function resolvePackagedRoot(): Promise<
    | { available: true; root: string; version: string }
    | { available: false; reason: string }
  > {
    let resolved: Awaited<ReturnType<typeof resolvePultAppPackage>>;
    try {
      resolved = await resolvePultAppPackage(args.serverEntryUrl);
    } catch (error) {
      return {
        available: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    if (resolved.layout === "repo") {
      return {
        available: false,
        reason:
          "This server runs from a source checkout, so it can't send its full pult-app package.",
      };
    }
    for (const relativePath of REQUIRED_PACKAGE_PATHS) {
      if (!(await pathExists(join(resolved.root, relativePath)))) {
        return {
          available: false,
          reason: `The installed pult-app package is missing ${relativePath}.`,
        };
      }
    }
    return {
      available: true,
      root: resolved.root,
      version: resolved.packageJson.version,
    };
  }

  async function buildArtifact(): Promise<FullPultAppArtifact> {
    const resolved = await resolvePackagedRoot();
    if (!resolved.available) {
      throw new Error(resolved.reason);
    }
    await mkdir(cacheDir, { recursive: true });
    const stdout = await (args.commandRunner ?? defaultCommandRunner)(
      "npm",
      ["pack", "--ignore-scripts", "--pack-destination", cacheDir],
      resolved.root,
    );
    const packedName = stdout.trim().split(/\r?\n/u).at(-1);
    if (!packedName) {
      throw new Error("npm pack did not report a tarball name");
    }
    const packedPath = join(cacheDir, packedName);
    const sha256 = await sha256File(packedPath);
    const artifactPath = join(
      cacheDir,
      `pult-app-full-${resolved.version}-${sha256}.tgz`,
    );
    await rename(packedPath, artifactPath);
    const artifactStats = await stat(artifactPath);
    return {
      path: artifactPath,
      sha256,
      sizeBytes: artifactStats.size,
      version: resolved.version,
    };
  }

  return {
    async availability() {
      const resolved = await resolvePackagedRoot();
      if (!resolved.available) {
        return resolved;
      }
      return {
        available: true,
        unpackedSizeBytes: await packagedSizeBytes(
          resolved.root,
          resolved.version,
        ),
        version: resolved.version,
      };
    },
    build() {
      artifactPromise ??= buildArtifact().catch((error: unknown) => {
        artifactPromise = undefined;
        throw error;
      });
      return artifactPromise;
    },
  };
}
