import { readRunningPultAppRuntimeFileSync } from "./app-runtime-file.js";
import { resolveEnvLoader, type EnvLoaderArgs } from "./env.js";
import { loadHostDaemonPortValue } from "./ports.js";
import {
  PULT_LOOPBACK_HOST,
  PULT_PROD_HOST_DAEMON_PORT,
  PULT_PROD_SERVER_PORT,
  parsePortValue,
} from "./runtime.js";
import { loadServerUrlValue } from "./server-url.js";
import { toOptionalString } from "./strings.js";

export interface CliConfig {
  PULT_HOST_DAEMON_PORT: number;
  PULT_SERVER_URL: string;
}

interface LoadCliConfigArgs extends EnvLoaderArgs {
  repoRoot?: string;
}

const DEFAULT_CLI_SERVER_URL = `http://${PULT_LOOPBACK_HOST}:${PULT_PROD_SERVER_PORT}`;

export interface LocalAppEndpoint {
  serverUrl: string;
  hostDaemonPort: number;
}

interface ResolveLocalAppEndpointArgs {
  dataDir: string;
  defaultHostDaemonPort: number;
  defaultServerPort: number;
  env: NodeJS.ProcessEnv;
  isRunning?: (pid: number) => boolean;
}

function readExplicitPort(
  env: NodeJS.ProcessEnv,
  name: string,
): number | undefined {
  const rawPort = toOptionalString(env[name]);
  return rawPort === undefined ? undefined : parsePortValue({ name, rawPort });
}

export function resolveLocalAppEndpoint(
  args: ResolveLocalAppEndpointArgs,
): LocalAppEndpoint {
  const explicitServerUrl = toOptionalString(args.env.PULT_SERVER_URL);
  const explicitServerPort = readExplicitPort(args.env, "PULT_SERVER_PORT");
  const explicitHostDaemonPort = readExplicitPort(
    args.env,
    "PULT_HOST_DAEMON_PORT",
  );
  const needsRunningApp =
    (explicitServerUrl === undefined && explicitServerPort === undefined) ||
    explicitHostDaemonPort === undefined;
  const runningApp = needsRunningApp
    ? readRunningPultAppRuntimeFileSync({
        dataDir: args.dataDir,
        ...(args.isRunning === undefined ? {} : { isRunning: args.isRunning }),
      })
    : null;
  const serverUrl =
    explicitServerUrl ??
    (explicitServerPort === undefined
      ? runningApp?.serverUrl
      : `http://${PULT_LOOPBACK_HOST}:${explicitServerPort}`) ??
    `http://${PULT_LOOPBACK_HOST}:${args.defaultServerPort}`;
  return {
    serverUrl,
    hostDaemonPort:
      explicitHostDaemonPort ??
      runningApp?.hostDaemonPort ??
      args.defaultHostDaemonPort,
  };
}

function hasConfiguredValue(env: NodeJS.ProcessEnv, key: string): boolean {
  return env[key] !== undefined;
}

export function loadCliConfig(args: LoadCliConfigArgs = {}): CliConfig {
  const loader = resolveEnvLoader(args);
  const useDevDefaults = loader.mode === "dev" && args.repoRoot !== undefined;
  const serverUrl =
    hasConfiguredValue(loader.env, "PULT_SERVER_URL") || useDevDefaults
      ? loadServerUrlValue({
          ...args,
          env: loader.env,
          homeDir: loader.context.homeDir,
          mode: loader.mode,
        })
      : loadServerUrlValue({
          ...args,
          env: loader.env,
          homeDir: loader.context.homeDir,
          mode: loader.mode,
          serverUrl: DEFAULT_CLI_SERVER_URL,
        });

  return {
    PULT_HOST_DAEMON_PORT:
      hasConfiguredValue(loader.env, "PULT_HOST_DAEMON_PORT") || useDevDefaults
        ? loadHostDaemonPortValue({
            ...args,
            env: loader.env,
            homeDir: loader.context.homeDir,
            mode: loader.mode,
          })
        : PULT_PROD_HOST_DAEMON_PORT,
    PULT_SERVER_URL: serverUrl,
  };
}
