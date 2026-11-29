import { join } from "node:path";
import { providerNativeSkillRootsSchema } from "@pult/domain";
import { z } from "zod";
import { LEGACY_ENV_PREFIX } from "./legacy-names.js";

const BUNDLED_PROVIDER_IDS = ["codex", "claude-code"] as const;

const PULT_APP_CONFIG_FILE_NAME = "config.json";
const PULT_APP_ENV_FILE_NAME = "env.json";

export type PultAppManagedConfigKey = "PULT_APP_URL" | "PULT_LOG_LEVEL";

export const PULT_APP_MANAGED_CONFIG_KEYS: PultAppManagedConfigKey[] = [
  "PULT_APP_URL",
  "PULT_LOG_LEVEL",
];

export const REMOVED_AI_SERVICE_CONFIG_KEYS: readonly string[] = [
  "PULT_INFERENCE",
  "PULT_INFERENCE_FALLBACK",
  "PULT_TRANSCRIPTION",
];

export const REMOVED_AI_SERVICE_CONFIG_MESSAGE =
  "PULT_INFERENCE, PULT_INFERENCE_FALLBACK, and PULT_TRANSCRIPTION were removed. Choose AI services in Settings → AI services or with `pult settings ai-services set <task> <automatic|off|service>`.";

export const PORTABLE_ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const REMOVED_CUSTOM_ACP_AGENTS_CONFIG_KEY = "customAcpAgents";
const REMOVED_CUSTOM_ACP_AGENTS_MESSAGE =
  "customAcpAgents in config.json is no longer read. Pult bundles Claude Code and Codex.";
const LEGACY_CONFIG_VALUE_KEYS_MESSAGE = `config.json keys with the ${LEGACY_ENV_PREFIX} prefix are no longer read. Rename them to PULT_, for example PULT_APP_URL.`;

interface PultAppManagedConfigWarningLogger {
  warn(fields: Record<string, unknown>, message: string): void;
}

interface ParsePultAppManagedConfigOptions {
  logger?: PultAppManagedConfigWarningLogger;
}

const pultAppManagedConfigValuesSchema = z
  .object({
    PULT_APP_URL: z.string().optional(),
    PULT_LOG_LEVEL: z.string().optional(),
  })
  .strict();

export const customProviderModelSchema = z
  .object({
    providerId: z.enum(BUNDLED_PROVIDER_IDS),
    model: z.string().min(1),
    displayName: z.string().min(1).optional(),
  })
  .strict();

const pultAppManagedEnvNameSchema = z.string().regex(PORTABLE_ENV_NAME_PATTERN);

const pultAppManagedEnvConfigSchema = z.record(
  pultAppManagedEnvNameSchema,
  z.string(),
);

const pultAppManagedConfigBoundarySchema = z
  .object({
    config: pultAppManagedConfigValuesSchema.optional(),
    customModels: z.array(z.unknown()).optional(),
    sharedSkillRoots: providerNativeSkillRootsSchema.optional(),
    serverHeaders: z.record(z.string(), z.string()).optional(),
    machineCredential: z.string().min(1).optional(),
    connectMachineId: z.string().min(1).optional(),
    serverUrl: z.string().min(1).optional(),
  })
  .strict();

export const pultAppManagedEnvFileSchema = z
  .object({
    env: pultAppManagedEnvConfigSchema.optional(),
  })
  .strict();

export type PultAppManagedConfigValues = z.infer<
  typeof pultAppManagedConfigValuesSchema
>;
export type CustomProviderModel = z.infer<typeof customProviderModelSchema>;
export type PultAppManagedConfig = Omit<
  z.infer<typeof pultAppManagedConfigBoundarySchema>,
  "customModels"
> & {
  customModels?: CustomProviderModel[];
};
export type PultAppManagedEnvConfig = z.infer<
  typeof pultAppManagedEnvConfigSchema
>;
export type PultAppManagedEnvFile = z.infer<typeof pultAppManagedEnvFileSchema>;

function parseCustomModels(
  entries: readonly unknown[] | undefined,
  options: ParsePultAppManagedConfigOptions,
): CustomProviderModel[] | undefined {
  if (entries === undefined) {
    return undefined;
  }

  const customModels: CustomProviderModel[] = [];
  for (const [index, entry] of entries.entries()) {
    const result = customProviderModelSchema.safeParse(entry);
    if (!result.success) {
      options.logger?.warn(
        { error: result.error.message, index },
        "Ignoring invalid custom model config entry",
      );
      continue;
    }
    customModels.push(result.data);
  }

  return customModels;
}

function withoutRemovedAiServiceConfig(
  rawConfig: unknown,
  options: ParsePultAppManagedConfigOptions,
): unknown {
  if (typeof rawConfig !== "object" || rawConfig === null) return rawConfig;
  const values: unknown = Reflect.get(rawConfig, "config");
  if (typeof values !== "object" || values === null) return rawConfig;
  const removed = Object.keys(values).filter((key) =>
    REMOVED_AI_SERVICE_CONFIG_KEYS.includes(key),
  );
  if (removed.length === 0) return rawConfig;
  options.logger?.warn({ keys: removed }, REMOVED_AI_SERVICE_CONFIG_MESSAGE);
  return {
    ...rawConfig,
    config: Object.fromEntries(
      Object.entries(values).filter(([key]) => !removed.includes(key)),
    ),
  };
}

function withoutLegacyConfigValueNames(
  rawConfig: unknown,
  options: ParsePultAppManagedConfigOptions,
): unknown {
  if (typeof rawConfig !== "object" || rawConfig === null) return rawConfig;
  const values: unknown = Reflect.get(rawConfig, "config");
  if (typeof values !== "object" || values === null || Array.isArray(values)) {
    return rawConfig;
  }
  const legacy = Object.keys(values).filter((key) =>
    key.startsWith(LEGACY_ENV_PREFIX),
  );
  if (legacy.length === 0) return rawConfig;
  options.logger?.warn({ keys: legacy }, LEGACY_CONFIG_VALUE_KEYS_MESSAGE);
  return {
    ...rawConfig,
    config: Object.fromEntries(
      Object.entries(values).filter(([key]) => !legacy.includes(key)),
    ),
  };
}

function withoutRemovedCustomAcpAgents(
  rawConfig: unknown,
  options: ParsePultAppManagedConfigOptions,
): unknown {
  if (
    typeof rawConfig !== "object" ||
    rawConfig === null ||
    !Object.hasOwn(rawConfig, REMOVED_CUSTOM_ACP_AGENTS_CONFIG_KEY)
  ) {
    return rawConfig;
  }
  options.logger?.warn(
    { key: REMOVED_CUSTOM_ACP_AGENTS_CONFIG_KEY },
    REMOVED_CUSTOM_ACP_AGENTS_MESSAGE,
  );
  return Object.fromEntries(
    Object.entries(rawConfig).filter(
      ([key]) => key !== REMOVED_CUSTOM_ACP_AGENTS_CONFIG_KEY,
    ),
  );
}

export function parsePultAppManagedConfig(
  rawConfig: unknown,
  options: ParsePultAppManagedConfigOptions = {},
): PultAppManagedConfig {
  const parsed = pultAppManagedConfigBoundarySchema.parse(
    withoutRemovedCustomAcpAgents(
      withoutRemovedAiServiceConfig(
        withoutLegacyConfigValueNames(rawConfig, options),
        options,
      ),
      options,
    ),
  );
  const customModels = parseCustomModels(parsed.customModels, options);
  const config: PultAppManagedConfig = {};
  if (parsed.config !== undefined) {
    config.config = parsed.config;
  }
  if (customModels !== undefined) {
    config.customModels = customModels;
  }
  if (parsed.sharedSkillRoots !== undefined) {
    config.sharedSkillRoots = parsed.sharedSkillRoots;
  }
  if (parsed.serverUrl !== undefined) {
    config.serverUrl = parsed.serverUrl;
  }
  if (parsed.serverHeaders !== undefined) {
    config.serverHeaders = parsed.serverHeaders;
  }
  if (parsed.machineCredential !== undefined) {
    config.machineCredential = parsed.machineCredential;
  }
  if (parsed.connectMachineId !== undefined) {
    config.connectMachineId = parsed.connectMachineId;
  }
  return config;
}

export function formatPultAppConfigPath(dataDir: string): string {
  return join(dataDir, PULT_APP_CONFIG_FILE_NAME);
}

export function formatPultAppEnvPath(dataDir: string): string {
  return join(dataDir, PULT_APP_ENV_FILE_NAME);
}
