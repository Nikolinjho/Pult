import { join, resolve } from "node:path";

export const PULT_DESKTOP_APP_ID = "dev.pult.desktop";
export const PULT_DESKTOP_NAME = "Pult";

export function createPultDesktopEnvironment(args: {
  env: NodeJS.ProcessEnv;
  homeDir: string;
}): { env: NodeJS.ProcessEnv; userDataPath: string } {
  const dataDir =
    args.env.BB_DATA_DIR?.trim() ||
    join(args.homeDir, ".local", "share", "pult");
  const resolvedDataDir = dataDir.startsWith("~/")
    ? resolve(args.homeDir, dataDir.slice(2))
    : resolve(dataDir);
  return {
    env: {
      ...args.env,
      BB_DATA_DIR: resolvedDataDir,
      BB_HOST_DAEMON_AUTO_UPDATE: "0",
      BB_HOST_DAEMON_PORT: args.env.BB_HOST_DAEMON_PORT?.trim() || "38987",
      BB_SERVER_BIND_HOST: "127.0.0.1",
      BB_SERVER_PORT: args.env.BB_SERVER_PORT?.trim() || "38986",
      BB_TELEMETRY: "false",
    },
    userDataPath:
      args.env.BB_DESKTOP_USER_DATA_DIR?.trim() ||
      join(resolvedDataDir, "desktop"),
  };
}
