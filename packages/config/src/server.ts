import type { FeatureFlags } from "@pult/domain";
import type { AppInstallKind, AppSourceOrigin } from "./app-install.js";
import type { AppSurface } from "./app-surface.js";
import type { AppUpdateMode } from "./app-update.js";
import {
  loadCommonConfig,
  type CommonConfig,
  type LoadCommonConfigArgs,
} from "./common.js";
import { loadDatabaseConfig, type DatabaseConfig } from "./database.js";
import { loadDevAppConfig } from "./dev-app.js";
import {
  readEnvVarWithDefault,
  readOptionalEnvVar,
  resolveEnvLoader,
} from "./env.js";
import {
  PULT_APP_INSTALL_KIND_ENV,
  PULT_APP_SOURCE_COMMIT_ENV,
  PULT_APP_SOURCE_ORIGIN_ENV,
  PULT_APP_URL_ENV,
  PULT_APP_SURFACE_ENV,
  PULT_APP_VERSION_ENV,
  PULT_EXTERNAL_URL_ENV,
  PULT_INHERITED_SKILLS_ROOTS_ENV,
  PULT_MARKETPLACE_URL_ENV,
  PULT_POSTHOG_API_KEY_ENV,
  PULT_SERVER_BIND_HOST_ENV,
  PULT_SERVER_LAUNCH_ID_ENV,
  PULT_APP_UPDATE_MODE_ENV,
  PULT_CLI_LAUNCHER_ENV,
  PULT_TELEMETRY_ENV,
  PULT_PERF_DIAGNOSTICS_ENV,
  PULT_QUERY_PLAN_AUDIT_ENV,
  PULT_SKIP_ONBOARDING_ENV,
  DEFAULT_PULT_APP_URL,
  DEFAULT_PULT_APP_SURFACE,
  DEFAULT_PULT_APP_VERSION,
  DEFAULT_PULT_EXTERNAL_URL,
  DEFAULT_PULT_MARKETPLACE_URL,
  DEFAULT_PULT_POSTHOG_API_KEY,
  DEFAULT_PULT_SERVER_BIND_HOST,
  DEFAULT_PULT_TELEMETRY,
  parseServerBindHost,
  type ServerBindHost,
} from "./env-vars.js";
import { loadFeatureFlags } from "./feature-flags.js";
import { assignIfDefined } from "./objects.js";
import { loadHostDaemonPortValue } from "./ports.js";
import { loadServerPortConfig, type ServerPortConfig } from "./server-port.js";

export interface ServerConfig
  extends CommonConfig, DatabaseConfig, ServerPortConfig {
  PULT_APP_INSTALL_KIND?: AppInstallKind;
  PULT_APP_SOURCE_COMMIT?: string;
  PULT_APP_SOURCE_ORIGIN?: AppSourceOrigin;
  PULT_APP_URL: string;
  PULT_APP_SURFACE: AppSurface;
  PULT_APP_VERSION: string;
  PULT_DEV_APP_PORT?: number;
  PULT_EXTERNAL_URL: string;
  PULT_HOST_DAEMON_PORT: number;
  PULT_INHERITED_SKILLS_ROOTS: string[];
  PULT_POSTHOG_API_KEY: string;
  PULT_MARKETPLACE_URL: string;
  PULT_SERVER_BIND_HOST: ServerBindHost;
  PULT_SERVER_LAUNCH_ID?: string;
  PULT_APP_UPDATE_MODE?: AppUpdateMode;
  PULT_CLI_LAUNCHER?: string;
  PULT_TELEMETRY: boolean;
  PULT_PERF_DIAGNOSTICS: boolean;
  PULT_QUERY_PLAN_AUDIT: boolean;
  PULT_SKIP_ONBOARDING: boolean;
  featureFlags: FeatureFlags;
}

type LoadServerConfigArgs = LoadCommonConfigArgs;

export { parseServerBindHost };
export type { ServerBindHost };

export function loadServerConfig(
  args: LoadServerConfigArgs = {},
): ServerConfig {
  const loader = resolveEnvLoader(args);
  const commonConfig = loadCommonConfig({
    env: loader.env,
    homeDir: loader.context.homeDir,
    mode: loader.mode,
    repoRoot: args.repoRoot,
  });
  const databaseConfig = loadDatabaseConfig({
    commonConfig,
    env: loader.env,
    homeDir: loader.context.homeDir,
    mode: loader.mode,
    repoRoot: args.repoRoot,
  });
  const serverPortConfig = loadServerPortConfig({
    env: loader.env,
    homeDir: loader.context.homeDir,
    mode: loader.mode,
    repoRoot: args.repoRoot,
  });
  const devAppConfig = loadDevAppConfig({
    env: loader.env,
    homeDir: loader.context.homeDir,
    mode: loader.mode,
  });
  const config: ServerConfig = {
    ...commonConfig,
    ...databaseConfig,
    ...serverPortConfig,
    PULT_APP_URL: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_APP_URL,
      definition: PULT_APP_URL_ENV,
      env: loader.env,
    }),
    PULT_APP_SURFACE: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_APP_SURFACE,
      definition: PULT_APP_SURFACE_ENV,
      env: loader.env,
    }),
    PULT_APP_VERSION: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_APP_VERSION,
      definition: PULT_APP_VERSION_ENV,
      env: loader.env,
    }),
    PULT_EXTERNAL_URL: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_EXTERNAL_URL,
      definition: PULT_EXTERNAL_URL_ENV,
      env: loader.env,
    }),
    PULT_HOST_DAEMON_PORT: loadHostDaemonPortValue({
      env: loader.env,
      homeDir: loader.context.homeDir,
      mode: loader.mode,
      repoRoot: args.repoRoot,
    }),
    PULT_INHERITED_SKILLS_ROOTS: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: [],
      definition: PULT_INHERITED_SKILLS_ROOTS_ENV,
      env: loader.env,
    }),
    PULT_MARKETPLACE_URL: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_MARKETPLACE_URL,
      definition: PULT_MARKETPLACE_URL_ENV,
      env: loader.env,
    }),
    PULT_POSTHOG_API_KEY: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_POSTHOG_API_KEY,
      definition: PULT_POSTHOG_API_KEY_ENV,
      env: loader.env,
    }),
    PULT_SERVER_BIND_HOST: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_SERVER_BIND_HOST,
      definition: PULT_SERVER_BIND_HOST_ENV,
      env: loader.env,
    }),
    PULT_PERF_DIAGNOSTICS: readEnvVarWithDefault({
      context: loader.context,
      definition: PULT_PERF_DIAGNOSTICS_ENV,
      env: loader.env,
      defaultValue: false,
    }),
    PULT_QUERY_PLAN_AUDIT: readEnvVarWithDefault({
      context: loader.context,
      definition: PULT_QUERY_PLAN_AUDIT_ENV,
      env: loader.env,
      defaultValue: false,
    }),
    PULT_SKIP_ONBOARDING: readEnvVarWithDefault({
      context: loader.context,
      definition: PULT_SKIP_ONBOARDING_ENV,
      env: loader.env,
      defaultValue: false,
    }),
    PULT_TELEMETRY: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_TELEMETRY,
      definition: PULT_TELEMETRY_ENV,
      env: loader.env,
    }),
    featureFlags: loadFeatureFlags({
      env: loader.env,
      homeDir: loader.context.homeDir,
      mode: loader.mode,
    }),
  };

  assignIfDefined({
    key: "PULT_DEV_APP_PORT",
    target: config,
    value: devAppConfig.PULT_DEV_APP_PORT,
  });
  assignIfDefined({
    key: "PULT_APP_UPDATE_MODE",
    target: config,
    value: readOptionalEnvVar({
      context: loader.context,
      definition: PULT_APP_UPDATE_MODE_ENV,
      env: loader.env,
    }),
  });
  assignIfDefined({
    key: "PULT_CLI_LAUNCHER",
    target: config,
    value: readOptionalEnvVar({
      context: loader.context,
      definition: PULT_CLI_LAUNCHER_ENV,
      env: loader.env,
    }),
  });
  assignIfDefined({
    key: "PULT_APP_INSTALL_KIND",
    target: config,
    value: readOptionalEnvVar({
      context: loader.context,
      definition: PULT_APP_INSTALL_KIND_ENV,
      env: loader.env,
    }),
  });
  assignIfDefined({
    key: "PULT_APP_SOURCE_ORIGIN",
    target: config,
    value: readOptionalEnvVar({
      context: loader.context,
      definition: PULT_APP_SOURCE_ORIGIN_ENV,
      env: loader.env,
    }),
  });
  assignIfDefined({
    key: "PULT_APP_SOURCE_COMMIT",
    target: config,
    value: readOptionalEnvVar({
      context: loader.context,
      definition: PULT_APP_SOURCE_COMMIT_ENV,
      env: loader.env,
    }),
  });
  assignIfDefined({
    key: "PULT_SERVER_LAUNCH_ID",
    target: config,
    value: readOptionalEnvVar({
      context: loader.context,
      definition: PULT_SERVER_LAUNCH_ID_ENV,
      env: loader.env,
    }),
  });

  return config;
}
