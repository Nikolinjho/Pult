import {
  readOptionalEnvVar,
  resolveEnvLoader,
  type EnvLoaderArgs,
} from "./env.js";
import {
  PULT_SERVER_HEADERS_ENV,
  PULT_BRIDGE_DIR_ENV,
  PULT_CLI_DIR_ENV,
  PULT_CONNECT_MACHINE_CREDENTIAL_ENV,
  PULT_HOST_ENROLL_KEY_ENV,
  PULT_HOST_DAEMON_AUTO_UPDATE_ENV,
  PULT_HOST_DAEMON_SUPERVISED_ENV,
  PULT_HOST_ID_ENV,
} from "./env-vars.js";
import { assignIfDefined } from "./objects.js";

export interface HostDaemonEntrypointConfig {
  PULT_BRIDGE_DIR?: string;
  PULT_CLI_DIR?: string;
  PULT_SERVER_HEADERS?: Record<string, string>;
  PULT_HOST_ENROLL_KEY?: string;
  PULT_HOST_DAEMON_AUTO_UPDATE?: boolean;
  PULT_HOST_DAEMON_SUPERVISED?: boolean;
  PULT_HOST_ID?: string;
}

type LoadHostDaemonEntrypointConfigArgs = EnvLoaderArgs;

export function loadHostDaemonEntrypointConfig(
  args: LoadHostDaemonEntrypointConfigArgs = {},
): HostDaemonEntrypointConfig {
  const loader = resolveEnvLoader(args);
  const config: HostDaemonEntrypointConfig = {};
  const bridgeDir = readOptionalEnvVar({
    context: loader.context,
    definition: PULT_BRIDGE_DIR_ENV,
    env: loader.env,
  });
  const cliDir = readOptionalEnvVar({
    context: loader.context,
    definition: PULT_CLI_DIR_ENV,
    env: loader.env,
  });
  const enrollKey = readOptionalEnvVar({
    context: loader.context,
    definition: PULT_HOST_ENROLL_KEY_ENV,
    env: loader.env,
  });
  const autoUpdate = readOptionalEnvVar({
    context: loader.context,
    definition: PULT_HOST_DAEMON_AUTO_UPDATE_ENV,
    env: loader.env,
  });
  const supervised = readOptionalEnvVar({
    context: loader.context,
    definition: PULT_HOST_DAEMON_SUPERVISED_ENV,
    env: loader.env,
  });
  const machineCredential = readOptionalEnvVar({
    context: loader.context,
    definition: PULT_CONNECT_MACHINE_CREDENTIAL_ENV,
    env: loader.env,
  });
  const serverHeaders =
    readOptionalEnvVar({
      context: loader.context,
      definition: PULT_SERVER_HEADERS_ENV,
      env: loader.env,
    }) ??
    (machineCredential === undefined
      ? undefined
      : { "x-pult-connect-machine": machineCredential });
  const hostId = readOptionalEnvVar({
    context: loader.context,
    definition: PULT_HOST_ID_ENV,
    env: loader.env,
  });

  assignIfDefined({
    key: "PULT_BRIDGE_DIR",
    target: config,
    value: bridgeDir,
  });
  assignIfDefined({
    key: "PULT_CLI_DIR",
    target: config,
    value: cliDir,
  });
  assignIfDefined({
    key: "PULT_SERVER_HEADERS",
    target: config,
    value: serverHeaders,
  });
  assignIfDefined({
    key: "PULT_HOST_DAEMON_AUTO_UPDATE",
    target: config,
    value: autoUpdate,
  });
  assignIfDefined({
    key: "PULT_HOST_DAEMON_SUPERVISED",
    target: config,
    value: supervised,
  });
  assignIfDefined({
    key: "PULT_HOST_ENROLL_KEY",
    target: config,
    value: enrollKey,
  });
  assignIfDefined({
    key: "PULT_HOST_ID",
    target: config,
    value: hostId,
  });
  return config;
}
