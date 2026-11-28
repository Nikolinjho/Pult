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
export const LEGACY_PLUGIN_MANIFEST_KEY = "bb";
export const LEGACY_PLUGIN_SOURCE_FILTERS: ReadonlyMap<string, string> =
  new Map([["publisher:BB Official", "publisher:Bundled with Pult"]]);
const PLUGIN_MANIFEST_KEY = "pult";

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function withLegacyPluginManifestKeys(packageJson: unknown): unknown {
  if (!isPlainObject(packageJson)) {
    return packageJson;
  }
  const result: Record<string, unknown> = { ...packageJson };
  if (
    result[PLUGIN_MANIFEST_KEY] === undefined &&
    result[LEGACY_PLUGIN_MANIFEST_KEY] !== undefined
  ) {
    result[PLUGIN_MANIFEST_KEY] = result[LEGACY_PLUGIN_MANIFEST_KEY];
  }
  const engines = result.engines;
  if (
    isPlainObject(engines) &&
    engines[PLUGIN_MANIFEST_KEY] === undefined &&
    engines[LEGACY_PLUGIN_MANIFEST_KEY] !== undefined
  ) {
    result.engines = {
      ...engines,
      [PLUGIN_MANIFEST_KEY]: engines[LEGACY_PLUGIN_MANIFEST_KEY],
    };
  }
  return result;
}
