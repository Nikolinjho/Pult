import { readFile } from "node:fs/promises";
import {
  pultAppManagedEnvFileSchema,
  formatPultAppConfigPath,
  formatPultAppEnvPath,
  parsePultAppManagedConfig,
  type PultAppManagedConfig,
  type PultAppManagedEnvConfig,
  type PultAppManagedEnvFile,
} from "@pult/config/pult-app-managed-config";
import { validateOptionalUrl } from "@pult/config/public-url";
import type { ServerLogger, ServerRuntimeConfig } from "../../types.js";
import type { NotificationHub } from "../../ws/hub.js";

interface ApplyPultAppManagedConfigArgs {
  baseConfig: ServerRuntimeConfig;
  managedConfig: PultAppManagedConfig;
  targetConfig: ServerRuntimeConfig;
}

interface ReadPultAppManagedConfigArgs {
  configPath: string;
  logger?: ServerLogger;
}

interface ReadPultAppManagedEnvArgs {
  envPath: string;
}

interface CreatePultAppManagedConfigReloaderArgs {
  config: ServerRuntimeConfig;
  hub: NotificationHub;
  logger: ServerLogger;
}

interface ReloadPultAppManagedConfigArgs {
  notify: boolean;
}

export interface PultAppManagedConfigReloader {
  reload(args: ReloadPultAppManagedConfigArgs): Promise<void>;
}

interface ApplyManagedProcessEnvArgs {
  baseEnv: NodeJS.ProcessEnv;
  managedEnv: PultAppManagedEnvConfig;
  managedKeys: Set<string>;
}

function cloneRuntimeConfig(config: ServerRuntimeConfig): ServerRuntimeConfig {
  return { ...config };
}

function replaceRuntimeConfig(
  targetConfig: ServerRuntimeConfig,
  nextConfig: ServerRuntimeConfig,
): void {
  if (nextConfig.appUrl === undefined) {
    delete targetConfig.appUrl;
  }
  Object.assign(targetConfig, nextConfig);
}

function setOptionalAppUrl(
  config: ServerRuntimeConfig,
  value: string | undefined,
): void {
  if (value === undefined) {
    delete config.appUrl;
    return;
  }
  config.appUrl = value;
}

function applyManagedProcessEnv(args: ApplyManagedProcessEnvArgs): void {
  for (const key of args.managedKeys) {
    const baseValue = args.baseEnv[key];
    if (baseValue === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = baseValue;
    }
  }

  args.managedKeys.clear();
  for (const [key, value] of Object.entries(args.managedEnv)) {
    process.env[key] = value;
    args.managedKeys.add(key);
  }
}

export function applyPultAppManagedConfig(
  args: ApplyPultAppManagedConfigArgs,
): void {
  const managedConfig = args.managedConfig.config ?? {};

  args.targetConfig.customModels =
    args.managedConfig.customModels ?? args.baseConfig.customModels;
  args.targetConfig.sharedSkillRoots =
    args.managedConfig.sharedSkillRoots ?? args.baseConfig.sharedSkillRoots;

  setOptionalAppUrl(
    args.targetConfig,
    managedConfig.PULT_APP_URL !== undefined
      ? validateOptionalUrl("PULT_APP_URL", managedConfig.PULT_APP_URL)
      : args.baseConfig.appUrl,
  );
}

async function readPultAppManagedConfig(
  args: ReadPultAppManagedConfigArgs,
): Promise<PultAppManagedConfig> {
  try {
    const rawConfig = await readFile(args.configPath, "utf8");
    return parsePultAppManagedConfig(JSON.parse(rawConfig), {
      logger: args.logger,
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

async function readPultAppManagedEnv(
  args: ReadPultAppManagedEnvArgs,
): Promise<PultAppManagedEnvFile> {
  try {
    const rawConfig = await readFile(args.envPath, "utf8");
    return pultAppManagedEnvFileSchema.parse(JSON.parse(rawConfig));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

export async function createPultAppManagedConfigReloader(
  args: CreatePultAppManagedConfigReloaderArgs,
): Promise<PultAppManagedConfigReloader> {
  const baseConfig = cloneRuntimeConfig(args.config);
  const baseEnv = { ...process.env };
  const configPath = formatPultAppConfigPath(args.config.dataDir);
  const envPath = formatPultAppEnvPath(args.config.dataDir);
  const managedEnvKeys = new Set<string>();

  async function reload(
    reloadArgs: ReloadPultAppManagedConfigArgs,
  ): Promise<void> {
    const managedConfig = await readPultAppManagedConfig({
      configPath,
      logger: args.logger,
    });
    const managedEnvFile = await readPultAppManagedEnv({ envPath });
    const nextConfig = cloneRuntimeConfig(args.config);
    applyPultAppManagedConfig({
      baseConfig,
      managedConfig,
      targetConfig: nextConfig,
    });
    applyManagedProcessEnv({
      baseEnv,
      managedEnv: managedEnvFile.env ?? {},
      managedKeys: managedEnvKeys,
    });
    replaceRuntimeConfig(args.config, nextConfig);
    if (reloadArgs.notify) {
      args.hub.notifySystem(["config-changed"]);
    }
  }

  try {
    await reload({ notify: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    args.logger.warn(
      { configPath, error: message },
      "Ignoring invalid pult-app managed config during startup",
    );
  }

  return {
    reload,
  };
}
