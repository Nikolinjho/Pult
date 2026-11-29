import { LEGACY_ENV_PREFIX } from "../../packages/config/src/legacy-names.ts";

const CLOUD_DEV_ENV_PREFIX = "PULT_CLOUD_DEV_";

export function readCloudDevSetting(env, name) {
  return env[name]?.trim() || undefined;
}

export function cloudDevChildEnv(baseEnv, env) {
  const childEnv = { ...baseEnv, ...env };
  for (const [name, value] of Object.entries(childEnv)) {
    if (value === undefined || !name.startsWith(CLOUD_DEV_ENV_PREFIX)) continue;
    childEnv[`${LEGACY_ENV_PREFIX}${name.slice("PULT_".length)}`] = value;
  }
  return childEnv;
}

export function cloudDevWebEnv({ cloudUrl, serverUrlTemplate, statePath }) {
  return {
    PULT_CLOUD_DEV_APP_URL: cloudUrl,
    PULT_CLOUD_DEV_SERVER_URL_TEMPLATE: serverUrlTemplate,
    PULT_CLOUD_DEV_STATE_PATH: statePath,
  };
}
