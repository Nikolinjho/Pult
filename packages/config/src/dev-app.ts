import {
  readEnvVarWithDefault,
  readOptionalEnvVar,
  resolveEnvLoader,
  type EnvLoaderArgs,
} from "./env.js";
import {
  PULT_DEV_APP_HOST_ENV,
  PULT_DEV_APP_PORT_ENV,
  DEFAULT_PULT_DEV_APP_HOST,
} from "./env-vars.js";
import { assignIfDefined } from "./objects.js";

interface DevAppConfig {
  PULT_DEV_APP_HOST: string;
  PULT_DEV_APP_PORT?: number;
}

type LoadDevAppConfigArgs = EnvLoaderArgs;

export function loadDevAppConfig(
  args: LoadDevAppConfigArgs = {},
): DevAppConfig {
  const loader = resolveEnvLoader(args);
  const config: DevAppConfig = {
    PULT_DEV_APP_HOST: readEnvVarWithDefault({
      context: loader.context,
      defaultValue: DEFAULT_PULT_DEV_APP_HOST,
      definition: PULT_DEV_APP_HOST_ENV,
      env: loader.env,
    }),
  };
  const appPort = readOptionalEnvVar({
    context: loader.context,
    definition: PULT_DEV_APP_PORT_ENV,
    env: loader.env,
  });

  assignIfDefined({
    key: "PULT_DEV_APP_PORT",
    target: config,
    value: appPort,
  });

  return config;
}
