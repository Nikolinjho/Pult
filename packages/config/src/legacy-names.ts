export const ENV_PREFIX = "PULT_";
export const LEGACY_ENV_PREFIX = "BB_";

export const LEGACY_WORKSPACE_DIR = ".bb";
export const LEGACY_DB_FILE_NAMES = ["bb.db", "bb.db-wal", "bb.db-shm"] as const;
export const LEGACY_RUNTIME_FILE_NAME = "bb-app-runtime.json";
export const LEGACY_BUILTIN_PLUGIN_PREFIX = "bb--";
export const LEGACY_EXTENSION_KIND_PREFIX = "bb/";
export const LEGACY_PLUGIN_PACKAGE_PREFIX = "bb-plugin-";
export const LEGACY_SDK_SPECIFIERS = [
  "@get-bb/plugin-sdk",
  "@bb/plugin-sdk",
] as const;
export const LEGACY_APP_PACKAGE_NAME = "bb-app";
export const LEGACY_CLI_SHIM_MARKER =
  "Written by bb: runs the bb command of the bb installed on this computer.";
export const LEGACY_LOCAL_STORAGE_PREFIXES = ["bb.", "bb:"] as const;

export function legacyEnvName(name: string): string | null {
  if (!name.startsWith(ENV_PREFIX)) {
    return null;
  }
  return `${LEGACY_ENV_PREFIX}${name.slice(ENV_PREFIX.length)}`;
}

export function readEnvWithLegacy(
  env: NodeJS.ProcessEnv,
  name: string,
): string | undefined {
  const current = env[name];
  if (current !== undefined) {
    return current;
  }
  const legacyName = legacyEnvName(name);
  return legacyName === null ? undefined : env[legacyName];
}

export function withLegacyEnvTwins(
  env: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const result = { ...env };
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) {
      continue;
    }
    const legacyName = legacyEnvName(name);
    if (legacyName === null || result[legacyName] !== undefined) {
      continue;
    }
    result[legacyName] = value;
  }
  return result;
}
