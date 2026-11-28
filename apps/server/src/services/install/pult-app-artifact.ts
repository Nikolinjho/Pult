import { isAppPackageName } from "@pult/config/legacy-names";
import {
  execHostFile,
  hostToolchain,
  omitNpmScriptPolicyEnv,
} from "@pult/process-utils";
import { createHash } from "node:crypto";
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HOST_DAEMON_PROTOCOL_VERSION } from "@pult/host-daemon-contract";

const execFileAsync = execHostFile;
const HOST_DEPENDENCIES = [
  "@parcel/watcher",
  "fs-native-extensions",
  "node-pty",
  "pino",
  "pino-pretty",
  "pino-roll",
] as const;
const HOST_DAEMON_FILES = [
  "pult",
  "pult.cmd",
  "pult-parcel-watcher-child.mjs",
  "pult-plugin-host-worker.mjs",
  "pult-provider-bridge-worker.mjs",
  "daemon-bundle.mjs",
] as const;

export interface PultAppArtifact {
  digest: string;
  path: string;
  size: number;
}

export interface PultAppArtifactService {
  getArtifact(): Promise<PultAppArtifact>;
  getVersion(): Promise<string>;
}

export interface PultAppArtifactCommandRunner {
  (command: string, args: readonly string[], cwd: string): Promise<string>;
}

const HOST_PACKAGE_NAME = "pult-app";

interface CreatePultAppArtifactServiceOptions {
  dataDir: string;
  commandRunner?: PultAppArtifactCommandRunner;
  protocolVersion?: number;
  serverEntryUrl: string;
}

interface PultAppPackageJson {
  dependencies: Record<string, string>;
  engines: { node: string };
  os: string[];
  version: string;
}

export async function defaultCommandRunner(
  command: string,
  args: readonly string[],
  cwd: string,
): Promise<string> {
  const npmCliPath = command === "npm" ? hostToolchain.bundledNpmCli() : null;
  const result = await execFileAsync(
    npmCliPath === null ? command : process.execPath,
    npmCliPath === null ? [...args] : [npmCliPath, ...args],
    {
      cwd,
      env: omitNpmScriptPolicyEnv(process.env),
      maxBuffer: 10 * 1024 * 1024,
    },
  );
  return result.stdout;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    value !== null &&
    typeof value === "object" &&
    Object.values(value).every((entry) => typeof entry === "string")
  );
}

async function readPultAppPackageJson(
  packageRoot: string,
): Promise<PultAppPackageJson> {
  const parsed: unknown = JSON.parse(
    await readFile(join(packageRoot, "package.json"), "utf8"),
  );
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    !("name" in parsed) ||
    typeof parsed.name !== "string" ||
    !isAppPackageName(parsed.name) ||
    !("version" in parsed) ||
    typeof parsed.version !== "string" ||
    !("dependencies" in parsed) ||
    !isStringRecord(parsed.dependencies) ||
    !("engines" in parsed) ||
    parsed.engines === null ||
    typeof parsed.engines !== "object" ||
    !("node" in parsed.engines) ||
    typeof parsed.engines.node !== "string" ||
    !("os" in parsed) ||
    !Array.isArray(parsed.os) ||
    !parsed.os.every((entry) => typeof entry === "string")
  ) {
    throw new Error(`Expected a pult-app package at ${packageRoot}`);
  }
  return {
    dependencies: parsed.dependencies,
    engines: { node: parsed.engines.node },
    os: parsed.os,
    version: parsed.version,
  };
}

interface ResolvedPultAppPackage {
  layout: "packaged" | "repo";
  packageJson: PultAppPackageJson;
  root: string;
}

export async function resolvePultAppPackage(
  serverEntryUrl: string,
): Promise<ResolvedPultAppPackage> {
  const serverEntryDir = dirname(fileURLToPath(serverEntryUrl));
  const candidates: readonly { layout: "packaged" | "repo"; root: string }[] = [
    { layout: "packaged", root: resolve(serverEntryDir, "../..") },
    {
      layout: "repo",
      root: resolve(serverEntryDir, "../../../packages/pult-app"),
    },
  ];
  for (const candidate of candidates) {
    try {
      const packageJson = await readPultAppPackageJson(candidate.root);
      return { ...candidate, packageJson };
    } catch {}
  }
  throw new Error(
    `Unable to locate the pult-app package from ${serverEntryDir}; tried ${candidates
      .map((candidate) => candidate.root)
      .join(", ")}`,
  );
}

function hostPackageJson(packageJson: PultAppPackageJson): object {
  const dependencies = Object.fromEntries(
    HOST_DEPENDENCIES.map((name) => {
      const version = packageJson.dependencies[name];
      if (version === undefined) {
        throw new Error(`pult-app is missing host dependency ${name}`);
      }
      return [name, version];
    }),
  );
  return {
    name: HOST_PACKAGE_NAME,
    version: packageJson.version,
    description: "Pult enrolled host runtime",
    type: "module",
    os: [...new Set([...packageJson.os, "win32"])],
    bin: {
      pult: "dist/pult.js",
      "pult-app": "dist/pult-app.js",
      "pult-host-daemon": "dist/pult-host-daemon.js",
    },
    files: ["dist", "host-daemon", "README.md"],
    engines: packageJson.engines,
    dependencies,
  };
}

async function makeDirectoriesOwnerWritable(directory: string): Promise<void> {
  await chmod(directory, (await stat(directory)).mode | 0o700);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      await makeDirectoriesOwnerWritable(join(directory, entry.name));
    }
  }
}

async function materializePackagedHostPackage(
  packageRoot: string,
  packageJson: PultAppPackageJson,
  cacheDir: string,
): Promise<string> {
  const hostPackageRoot = await mkdtemp(join(cacheDir, "host-package-"));
  const distDir = join(hostPackageRoot, "dist");
  const hostDaemonSource = join(packageRoot, "host-daemon", "dist");
  const hostDaemonTarget = join(hostPackageRoot, "host-daemon", "dist");
  await mkdir(hostDaemonTarget, { recursive: true });
  await mkdir(distDir, { recursive: true });
  for (const fileName of ["pult-app.js", "pult-host-daemon.js", "pult.js"]) {
    await copyFile(
      join(packageRoot, "dist", fileName),
      join(distDir, fileName),
    );
    await chmod(join(distDir, fileName), 0o755);
  }
  for (const fileName of HOST_DAEMON_FILES) {
    await copyFile(
      join(hostDaemonSource, fileName),
      join(hostDaemonTarget, fileName),
    );
  }
  await chmod(join(hostDaemonTarget, "pult"), 0o755);
  await cp(
    join(hostDaemonSource, "pult-chunks"),
    join(hostDaemonTarget, "pult-chunks"),
    { recursive: true },
  );
  await makeDirectoriesOwnerWritable(join(hostDaemonTarget, "pult-chunks"));
  try {
    await copyFile(
      join(packageRoot, "README.md"),
      join(hostPackageRoot, "README.md"),
    );
  } catch (error) {
    if (
      !(error instanceof Error && "code" in error && error.code === "ENOENT")
    ) {
      throw error;
    }
  }
  await writeFile(
    join(hostPackageRoot, "package.json"),
    `${JSON.stringify(hostPackageJson(packageJson), null, 2)}\n`,
  );
  return hostPackageRoot;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function createPultAppArtifactService(
  options: CreatePultAppArtifactServiceOptions,
): PultAppArtifactService {
  const commandRunner = options.commandRunner ?? defaultCommandRunner;
  const cacheDir = join(options.dataDir, "install-cache");
  const protocolVersion =
    options.protocolVersion ?? HOST_DAEMON_PROTOCOL_VERSION;
  let resolvedPackagePromise: Promise<ResolvedPultAppPackage> | undefined;
  let artifactPromise: Promise<PultAppArtifact> | undefined;

  function getResolvedPackage(): Promise<ResolvedPultAppPackage> {
    resolvedPackagePromise ??= resolvePultAppPackage(options.serverEntryUrl);
    return resolvedPackagePromise;
  }

  async function buildArtifact(): Promise<PultAppArtifact> {
    const resolved = await getResolvedPackage();
    const { packageJson, root: packageRoot } = resolved;
    await mkdir(cacheDir, { recursive: true });
    let temporaryHostPackageRoot: string | undefined;
    let hostPackageRoot: string;
    if (resolved.layout === "repo") {
      const repoRoot = resolve(packageRoot, "../..");
      await commandRunner(
        "pnpm",
        ["exec", "turbo", "run", "build:host", "--filter=pult-app", "--only"],
        repoRoot,
      );
      hostPackageRoot = join(packageRoot, "host-package");
    } else {
      temporaryHostPackageRoot = await materializePackagedHostPackage(
        packageRoot,
        packageJson,
        cacheDir,
      );
      hostPackageRoot = temporaryHostPackageRoot;
    }

    try {
      const stdout = await commandRunner(
        "npm",
        ["pack", "--pack-destination", cacheDir],
        hostPackageRoot,
      );
      const packedName = stdout.trim().split(/\r?\n/u).at(-1);
      if (!packedName) {
        throw new Error("npm pack did not report a tarball name");
      }
      const packedPath = join(cacheDir, packedName);
      const bytes = await readFile(packedPath);
      const digest = sha256(bytes);
      const artifactPath = join(
        cacheDir,
        `pult-app-host-${packageJson.version}-protocol-${protocolVersion}-${digest}.tgz`,
      );
      await rename(packedPath, artifactPath);
      const artifactStats = await stat(artifactPath);
      return { digest, path: artifactPath, size: artifactStats.size };
    } finally {
      if (temporaryHostPackageRoot !== undefined) {
        await rm(temporaryHostPackageRoot, { force: true, recursive: true });
      }
    }
  }

  return {
    getArtifact(): Promise<PultAppArtifact> {
      artifactPromise ??= buildArtifact().catch((error: unknown) => {
        artifactPromise = undefined;
        throw error;
      });
      return artifactPromise;
    },
    async getVersion(): Promise<string> {
      return (await getResolvedPackage()).packageJson.version;
    },
  };
}
