export const ENV_PREFIX = "PULT_";
export const LEGACY_ENV_PREFIX = "BB_";

export const LEGACY_WORKSPACE_DIR = ".bb";
export const LEGACY_DB_FILE_NAMES = [
  "bb.db",
  "bb.db-wal",
  "bb.db-shm",
] as const;
export const LEGACY_RUNTIME_FILE_NAME = "bb-app-runtime.json";
export const LEGACY_PLUGIN_TOOLCHAIN_MARKER_FILE_NAME = ".bb-toolchain.json";
export const LEGACY_REGISTRY_SKILL_PROVENANCE_FILE_NAME =
  ".bb-registry-skill.json";
export const LEGACY_ENV_SETUP_SCRIPT_NAME = ".bb-env-setup.sh";
export const LEGACY_ENV_TEARDOWN_SCRIPT_NAME = ".bb-env-teardown.sh";
export const LEGACY_KEPT_OWNED_BRANCH_CONFIG_SUFFIX = "bbOwned";
export const LEGACY_DOCS_SYNC_STATE_FILE_NAME = ".bb-docs-state.json";
export const LEGACY_BUILTIN_PLUGIN_PREFIX = "bb--";
export const LEGACY_EXTENSION_KIND_PREFIX = "bb/";
export const LEGACY_GUIDE_PLUGIN_ID = "bb-guide";
export const LEGACY_OFFICIAL_MARKETPLACE_NAME = "bb-official";
export const LEGACY_PLUGIN_PACKAGE_PREFIX = "bb-plugin-";
export const LEGACY_SDK_SPECIFIERS = [
  "@get-bb/plugin-sdk",
  "@bb/plugin-sdk",
] as const;
export const LEGACY_VENDORED_SDK_DECLARATIONS = [
  "bb-plugin-sdk.d.ts",
  "bb-plugin-sdk-app.d.ts",
] as const;
export const LEGACY_APP_PACKAGE_NAME = "bb-app";
export const LEGACY_CLI_COMMAND_NAME = "bb";
export const LEGACY_CLI_SHIM_MARKER =
  "Written by bb: runs the bb command of the bb installed on this computer.";
export const LEGACY_LOCAL_STORAGE_PREFIXES = ["bb.", "bb:"] as const;
export const LEGACY_PLUGIN_MANIFEST_KEY = "bb";
export const LEGACY_PLUGIN_SOURCE_FILTERS: ReadonlyMap<string, string> =
  new Map([["publisher:BB Official", "publisher:Bundled with Pult"]]);
export const LEGACY_THREAD_NAME_PREFIX = "[bb] ";
export const LEGACY_MESSAGE_MARKER_TAG = "bb";
export const LEGACY_PLUGIN_TOKEN_HEADER = "x-bb-plugin-token";
export const LEGACY_PLUGIN_SDK_APP_SPECIFIERS = LEGACY_SDK_SPECIFIERS.map(
  (specifier) => `${specifier}/app`,
);
export const LEGACY_APP_SOURCE_PACKAGE_DIR = "packages/bb-app";
const PLUGIN_MANIFEST_KEY = "pult";
const WORKSPACE_DIR = ".pult";
const BUILTIN_PLUGIN_PREFIX = "pult--";
const GUIDE_PLUGIN_ID = "pult-guide";

export const WORKSPACE_DIR_CANDIDATES = [
  WORKSPACE_DIR,
  LEGACY_WORKSPACE_DIR,
] as const;

export type LegacyNameUsageListener = (legacyName: string) => void;

const reportedLegacyNames = new Set<string>();
let legacyNameUsageListener: LegacyNameUsageListener | null = null;

export function setLegacyNameUsageListener(
  listener: LegacyNameUsageListener | null,
): void {
  legacyNameUsageListener = listener;
  if (listener === null) {
    return;
  }
  for (const name of reportedLegacyNames) {
    listener(name);
  }
}

export function reportLegacyNameUsed(legacyName: string): void {
  if (reportedLegacyNames.has(legacyName)) {
    return;
  }
  reportedLegacyNames.add(legacyName);
  legacyNameUsageListener?.(legacyName);
}

export function currentBuiltinPluginId(pluginId: string): string {
  return pluginId.startsWith(LEGACY_BUILTIN_PLUGIN_PREFIX)
    ? `${BUILTIN_PLUGIN_PREFIX}${pluginId.slice(LEGACY_BUILTIN_PLUGIN_PREFIX.length)}`
    : pluginId;
}

export function currentPluginIdForLegacy(pluginId: string): string | null {
  if (pluginId === LEGACY_GUIDE_PLUGIN_ID) {
    return GUIDE_PLUGIN_ID;
  }
  return pluginId.startsWith(LEGACY_BUILTIN_PLUGIN_PREFIX)
    ? currentBuiltinPluginId(pluginId)
    : null;
}

export function isOwnCliShim(content: string, currentMarker: string): boolean {
  return (
    content.includes(currentMarker) || content.includes(LEGACY_CLI_SHIM_MARKER)
  );
}

export function isAppPackageName(name: string): boolean {
  return name === "pult-app" || name === LEGACY_APP_PACKAGE_NAME;
}

export function messageMarkerPattern(body: string, flags = ""): RegExp {
  return new RegExp(`^\\[(?:pult|${LEGACY_MESSAGE_MARKER_TAG}) ${body}`, flags);
}

export function legacyEnvName(name: string): string | null {
  if (!name.startsWith(ENV_PREFIX)) {
    return null;
  }
  return `${LEGACY_ENV_PREFIX}${name.slice(ENV_PREFIX.length)}`;
}

export function currentEnvNameForLegacy(name: string): string | null {
  if (!name.startsWith(LEGACY_ENV_PREFIX)) {
    return null;
  }
  return `${ENV_PREFIX}${name.slice(LEGACY_ENV_PREFIX.length)}`;
}

export function withLegacyEnvNamesRenamed<TValue>(
  values: Readonly<Record<string, TValue>>,
): Record<string, TValue> {
  const result: Record<string, TValue> = {};
  for (const [name, value] of Object.entries(values)) {
    const currentName = currentEnvNameForLegacy(name);
    if (currentName === null) {
      result[name] = value;
      continue;
    }
    reportLegacyNameUsed(name);
    if (!Object.hasOwn(values, currentName)) {
      result[currentName] = value;
    }
  }
  return result;
}

export function withCurrentEnvTwinsForLegacy<TValue>(
  values: Readonly<Record<string, TValue>>,
): Record<string, TValue> {
  const result: Record<string, TValue> = { ...values };
  for (const [name, value] of Object.entries(values)) {
    const currentName = currentEnvNameForLegacy(name);
    if (currentName === null) {
      continue;
    }
    reportLegacyNameUsed(name);
    if (!Object.hasOwn(values, currentName)) {
      result[currentName] = value;
    }
  }
  return result;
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
  if (legacyName === null) {
    return undefined;
  }
  const legacyValue = env[legacyName];
  if (legacyValue !== undefined) {
    reportLegacyNameUsed(legacyName);
  }
  return legacyValue;
}

export function withLegacyEnvTwins<TValue extends string | undefined>(
  env: Readonly<Record<string, TValue>>,
): Record<string, TValue> {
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

export function mergeEnvWithLegacyTwins<TValue extends string | undefined>(
  base: Readonly<Record<string, TValue>>,
  overrides: Readonly<Record<string, TValue>>,
): Record<string, TValue> {
  return withLegacyEnvTwins({ ...base, ...withLegacyEnvTwins(overrides) });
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
