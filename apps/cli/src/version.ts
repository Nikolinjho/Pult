import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PULT_APP_VERSION_FALLBACK = "0.0.0-dev";
const PARENT_LOOKUP_MAX_DEPTH = 8;

interface ResolvePultAppVersionArgs {
  env: NodeJS.ProcessEnv;
  fromDir: string;
}

interface PultAppPackageJson {
  name: string;
  version: string;
}

const APP_PACKAGE_NAMES: ReadonlySet<string> = new Set(["pult-app", "bb-app"]);
const SOURCE_PACKAGE_DIRS = [
  join("packages", "pult-app"),
  join("packages", "bb-app"),
];

function isPultAppPackageJson(value: unknown): value is PultAppPackageJson {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string" &&
    "version" in value &&
    typeof value.version === "string" &&
    value.version.length > 0
  );
}

function readPultAppVersionAt(packageJsonPath: string): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(packageJsonPath, "utf8"));
    if (!isPultAppPackageJson(parsed) || !APP_PACKAGE_NAMES.has(parsed.name)) {
      return null;
    }
    return parsed.version;
  } catch {
    return null;
  }
}

function trimEnvValue(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function resolvePultAppVersion(args: ResolvePultAppVersionArgs): string {
  const envValue = trimEnvValue(args.env.PULT_APP_VERSION);
  if (envValue !== undefined) {
    return envValue;
  }

  let currentDir = resolve(args.fromDir);
  for (let depth = 0; depth < PARENT_LOOKUP_MAX_DEPTH; depth += 1) {
    const candidatePath = join(currentDir, "package.json");
    const candidateVersion = readPultAppVersionAt(candidatePath);
    if (candidateVersion !== null) {
      return candidateVersion;
    }
    for (const sourcePackageDir of SOURCE_PACKAGE_DIRS) {
      const workspaceCandidateVersion = readPultAppVersionAt(
        join(currentDir, sourcePackageDir, "package.json"),
      );
      if (workspaceCandidateVersion !== null) {
        return workspaceCandidateVersion;
      }
    }
    const parentDir = dirname(currentDir);
    if (parentDir === currentDir) {
      break;
    }
    currentDir = parentDir;
  }

  return PULT_APP_VERSION_FALLBACK;
}

export function resolvePultCliVersion(): string {
  return resolvePultAppVersion({
    env: process.env,
    fromDir: dirname(fileURLToPath(import.meta.url)),
  });
}
