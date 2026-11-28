import {
  readEnvWithLegacy,
  setLegacyNameUsageListener,
} from "@pult/config/legacy-names";

export function installLegacyNameUsageLog(
  env: NodeJS.ProcessEnv,
  write: (line: string) => void,
): void {
  if (readEnvWithLegacy(env, "PULT_LOG_LEVEL") !== "debug") {
    setLegacyNameUsageListener(null);
    return;
  }
  setLegacyNameUsageListener((legacyName) =>
    write(`debug: legacy pre-rename name in use: ${legacyName}\n`),
  );
}
