import { join, resolve } from "node:path";
import { mergeEnvWithLegacyTwins } from "@pult/config/legacy-names";
import { resolveProdDataDir } from "@pult/config/runtime";

export const PULT_DESKTOP_APP_ID = "dev.pult.desktop";
export const PULT_DESKTOP_NAME = "Pult";

export function createPultDesktopEnvironment(args: {
  env: NodeJS.ProcessEnv;
  homeDir: string;
}): { env: NodeJS.ProcessEnv; userDataPath: string } {
  const dataDir =
    args.env.PULT_DATA_DIR?.trim() ||
    resolveProdDataDir({ homeDir: args.homeDir });
  const resolvedDataDir = dataDir.startsWith("~/")
    ? resolve(args.homeDir, dataDir.slice(2))
    : resolve(dataDir);
  const userDataPath =
    args.env.PULT_DESKTOP_USER_DATA_DIR?.trim() ||
    join(resolvedDataDir, "desktop");
  return {
    env: mergeEnvWithLegacyTwins(args.env, {
      PULT_DATA_DIR: resolvedDataDir,
      PULT_DESKTOP_USER_DATA_DIR: userDataPath,
      PULT_HOST_DAEMON_AUTO_UPDATE: "0",
      PULT_HOST_DAEMON_PORT: args.env.PULT_HOST_DAEMON_PORT?.trim() || "38987",
      PULT_SERVER_BIND_HOST: "127.0.0.1",
      PULT_SERVER_PORT: args.env.PULT_SERVER_PORT?.trim() || "38986",
      PULT_TELEMETRY: "false",
    }),
    userDataPath,
  };
}
