import { resolveCliRuntimePath } from "@pult/config/cli-runtime";
import { hostToolchain } from "@pult/process-utils";
import { installGitGuardShim } from "./git-guard-shim.js";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import { loadHostDaemonStartConfig } from "@pult/config/host-daemon";
import {
  createHostWatcher,
  createSubprocessParcelWatcherBackend,
  setParcelWatcherBackend,
} from "@pult/host-watcher";
import { createLogger } from "@pult/logger";
import { createHostDaemonApp } from "./app.js";
import {
  readHostAuthState,
  resolveServerUrl,
  writeHostAuthState,
} from "./auth-state.js";
import type { HostDaemon } from "./daemon.js";
import { enrollDaemonHost } from "./enroll.js";
import { loadHostIdentity, persistHostId } from "./identity.js";
import { acquireDaemonLock } from "./lock.js";
import { resolveHostDaemonLocalApiConfig } from "./local-api-config.js";
import { PersistedHostAuthRejectedError } from "./persisted-auth-rejection.js";
import { ServerResponseError } from "./server-client.js";
import {
  prepareRuntimeShellEnv,
  resolvePowerShellExecutionPolicyDefault,
  resolvePultExecutablePathInDirectory,
  resolveLocalPultExecutablePath,
} from "./runtime-shell-env.js";
import type { HostDaemonLogger } from "./logger.js";
import {
  startMachineAuthProxy,
  type MachineAuthProxy,
} from "./machine-auth-proxy.js";

interface StartHostDaemonOptions {
  enrollKey?: string;
  hostId?: string;
  pultExecutableDirectory?: string;
  bridgeBundleDir?: string;
  serverHeaders?: Record<string, string>;
  autoUpdate?: boolean;
  supervised?: boolean;
}

export async function startHostDaemon(
  options: StartHostDaemonOptions = {},
): Promise<HostDaemon> {
  const resolvedConfig = loadHostDaemonStartConfig({});
  const dataDir = resolvedConfig.dataDir;
  const hostDaemonConfig = resolvedConfig.connectionConfig;
  let lockDiagnosticsLogger: HostDaemonLogger | null = null;
  let handleDaemonLockLost: () => void = () => process.exit(1);
  const releaseLock = await acquireDaemonLock(dataDir, {
    logger: {
      warn: (fields, message) => {
        if (lockDiagnosticsLogger) {
          lockDiagnosticsLogger.warn(fields, message);
        } else {
          console.warn(message, fields);
        }
      },
      error: (fields, message) => {
        if (lockDiagnosticsLogger) {
          lockDiagnosticsLogger.error(fields, message);
        } else {
          console.error(message, fields);
        }
      },
    },
    onLockLost: () => handleDaemonLockLost(),
  });

  let app: Awaited<ReturnType<typeof createHostDaemonApp>> | undefined;
  let machineAuthProxy: MachineAuthProxy | undefined;
  try {
    const persistedAuth = await readHostAuthState(dataDir);
    const identity = await loadHostIdentity({
      dataDir,
      providedHostId: options.hostId,
    });
    const instanceId = randomUUID();
    const serverUrl = resolveServerUrl({
      providedServerUrl: hostDaemonConfig.PULT_SERVER_URL,
    });
    if (!serverUrl) {
      throw new Error("Host daemon server URL is required");
    }

    if (persistedAuth && persistedAuth.hostId !== identity.hostId) {
      throw new Error(
        `Resolved host ID ${identity.hostId} does not match persisted auth state ${persistedAuth.hostId}`,
      );
    }

    const hostKey =
      persistedAuth?.hostKey ??
      (
        await enrollDaemonHost({
          hostId: identity.hostId,
          hostName: identity.hostName,
          serverUrl,
          serverHeaders: options.serverHeaders,
          token:
            options.enrollKey ??
            (() => {
              throw new Error(
                `Missing host bootstrap material. Provide PULT_HOST_ENROLL_KEY or populate ${dataDir}/auth.json first.`,
              );
            })(),
        })
      ).hostKey;

    if (!persistedAuth) {
      await persistHostId({ dataDir, hostId: identity.hostId });
      await writeHostAuthState(dataDir, {
        hostId: identity.hostId,
        hostKey,
      });
    }

    const localApiConfig = resolveHostDaemonLocalApiConfig({
      hostDaemonPort: hostDaemonConfig.PULT_HOST_DAEMON_PORT,
    });
    const pultExecutablePath =
      options.pultExecutableDirectory !== undefined
        ? resolvePultExecutablePathInDirectory(options.pultExecutableDirectory)
        : await resolveLocalPultExecutablePath();
    const pultExecutableDirectory = dirname(pultExecutablePath);
    const logger = createLogger({
      component: "host-daemon",
      base: { serverUrl },
      dataDir,
    });
    lockDiagnosticsLogger = logger;
    if (options.serverHeaders !== undefined) {
      machineAuthProxy = await startMachineAuthProxy({
        serverHeaders: options.serverHeaders,
        serverUrl,
      });
    }
    setParcelWatcherBackend(
      createSubprocessParcelWatcherBackend({
        log: (level, message, fields) => {
          if (level === "error") {
            logger.error(fields ?? {}, message);
          } else if (level === "warn") {
            logger.warn(fields ?? {}, message);
          } else {
            logger.info(fields ?? {}, message);
          }
        },
      }),
    );
    const hostWatcher = createHostWatcher();
    const gitGuardDirectory = await installGitGuardShim({ dataDir }).catch(
      (error: unknown) => {
        logger.warn({ err: error }, "Failed to install the git commit guard");
        return null;
      },
    );
    const resolveRuntimeShellEnv = async () => {
      await hostToolchain.refresh();
      return prepareRuntimeShellEnv({
        pultExecutableDirectory,
        pultExecutablePath,
        cliRuntimePath: resolveCliRuntimePath({
          electron: process.versions.electron !== undefined,
          execPath: process.execPath,
          platform: process.platform,
        }),
        gitGuardDirectory,
        hostDaemonPort: localApiConfig.port,
        inheritedPath: hostToolchain.environment().PATH,
        powershellExecutionPolicy:
          await resolvePowerShellExecutionPolicyDefault(),
        serverUrl: machineAuthProxy?.serverUrl ?? serverUrl,
      });
    };
    const runtimeShellEnv = await resolveRuntimeShellEnv();
    const runtimeShellEnvResolvedAtMs = Date.now();
    app = await createHostDaemonApp({
      dataDir,
      serverUrl,
      hostKey,
      serverHeaders: options.serverHeaders,
      autoUpdate: options.autoUpdate,
      supervised: options.supervised,
      bridgeBundleDir: options.bridgeBundleDir,
      hostId: identity.hostId,
      hostName: identity.hostName,
      instanceId,
      appUrl:
        hostDaemonConfig.PULT_APP_URL === ""
          ? undefined
          : hostDaemonConfig.PULT_APP_URL,
      devAppPort: hostDaemonConfig.PULT_DEV_APP_PORT,
      logger,
      releaseLock,
      localApiConfig,
      runtimeShellEnv,
      runtimeShellEnvResolvedAtMs,
      resolveRuntimeShellEnv,
      hostWatcher,
      closeMachineAuthProxy: machineAuthProxy?.close,
      exitProcess: (code) => process.exit(code),
    });
    const startedApp = app;
    handleDaemonLockLost = () => {
      void startedApp.daemon
        .shutdown("daemon-lock-lost", 1)
        .catch(() => process.exit(1));
    };
    try {
      await app.daemon.start();
    } catch (error) {
      if (persistedAuth !== null && isHostKeyRejection(error)) {
        throw new PersistedHostAuthRejectedError(error);
      }
      throw error;
    }
    return app.daemon;
  } catch (error) {
    if (!app) {
      await machineAuthProxy?.close().catch(() => undefined);
      await releaseLock().catch(() => undefined);
    }
    throw error;
  }
}

function isHostKeyRejection(error: unknown): error is ServerResponseError {
  return error instanceof ServerResponseError && error.status === 401;
}
