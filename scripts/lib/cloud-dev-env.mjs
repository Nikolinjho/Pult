import {
  readEnvWithLegacy,
  withLegacyEnvTwins,
} from "../../packages/config/src/legacy-names.ts";

export function readCloudDevSetting(env, name) {
  return readEnvWithLegacy(env, name)?.trim() || undefined;
}

export function cloudDevChildEnv(baseEnv, env) {
  return withLegacyEnvTwins({ ...baseEnv, ...env });
}

export function cloudDevWebEnv({ cloudUrl, serverUrlTemplate, statePath }) {
  return {
    PULT_CLOUD_DEV_APP_URL: cloudUrl,
    PULT_CLOUD_DEV_SERVER_URL_TEMPLATE: serverUrlTemplate,
    PULT_CLOUD_DEV_STATE_PATH: statePath,
  };
}
