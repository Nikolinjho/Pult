import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadHostDaemonStartConfig } from "@pult/config/host-daemon";
import { loadHostDaemonEntrypointConfig } from "@pult/config/host-daemon-entrypoint";
import { HOST_DAEMON_AUTH_REJECTED_EXIT_CODE } from "@pult/config/machine-service";
import {
  installSafeProcessDiagnostics,
  installSocketTypeOfServiceGuard,
  writeSafeProcessDiagnosticReport,
} from "@pult/process-utils";
import { PersistedHostAuthRejectedError } from "./persisted-auth-rejection.js";
import { hasMachineSuspensionMarker } from "./suspension-marker.js";

interface ReportStartupFailureArgs {
  diagnosticsLogsDir: string;
  error: unknown;
}

type MainFailureHandler = (error: unknown) => void;

const entrypointDir = dirname(fileURLToPath(import.meta.url));

function resolveEntrypointBridgeBundleDir(): string | undefined {
  return existsSync(join(entrypointDir, "pult-provider-bridge-worker.mjs"))
    ? entrypointDir
    : undefined;
}

function resolveDiagnosticsLogsDir(): string {
  const hostDaemonStartConfig = loadHostDaemonStartConfig({});

  return join(hostDaemonStartConfig.dataDir, "logs");
}

function reportStartupFailure(args: ReportStartupFailureArgs): void {
  try {
    writeSafeProcessDiagnosticReport({
      kind: "startupFailure",
      logsDir: args.diagnosticsLogsDir,
      processName: "host-daemon",
      error: args.error,
    });
  } catch {}

  const message =
    args.error instanceof Error
      ? (args.error.stack ?? args.error.message)
      : String(args.error);
  const exitCode =
    args.error instanceof PersistedHostAuthRejectedError
      ? HOST_DAEMON_AUTH_REJECTED_EXIT_CODE
      : 1;
  process.stderr.write(`${message}\n`, () => process.exit(exitCode));
}

async function runHostDaemonEntrypoint(): Promise<void> {
  const hostDaemonEntrypointConfig = loadHostDaemonEntrypointConfig();
  const hostDaemonStartConfig = loadHostDaemonStartConfig({});
  if (await hasMachineSuspensionMarker(hostDaemonStartConfig.dataDir)) {
    return;
  }
  const hostDaemonModule = await import("./start-host-daemon.js");
  const daemon = await hostDaemonModule.startHostDaemon({
    pultExecutableDirectory: hostDaemonEntrypointConfig.PULT_CLI_DIR,
    bridgeBundleDir:
      hostDaemonEntrypointConfig.PULT_BRIDGE_DIR ??
      resolveEntrypointBridgeBundleDir(),
    serverHeaders: hostDaemonEntrypointConfig.PULT_SERVER_HEADERS,
    autoUpdate: hostDaemonEntrypointConfig.PULT_HOST_DAEMON_AUTO_UPDATE,
    supervised: hostDaemonEntrypointConfig.PULT_HOST_DAEMON_SUPERVISED,
    enrollKey: hostDaemonEntrypointConfig.PULT_HOST_ENROLL_KEY,
    hostId: hostDaemonEntrypointConfig.PULT_HOST_ID,
  });
  await daemon.waitUntilStopped();
}

const entrypointPath = process.argv[1];
const isMainModule =
  typeof entrypointPath === "string" &&
  fileURLToPath(import.meta.url) === entrypointPath;

if (isMainModule) {
  const diagnosticsLogsDir = resolveDiagnosticsLogsDir();
  installSafeProcessDiagnostics({
    logsDir: diagnosticsLogsDir,
    processName: "host-daemon",
  });
  installSocketTypeOfServiceGuard();
  const handleMainFailure: MainFailureHandler = (error) => {
    reportStartupFailure({ diagnosticsLogsDir, error });
  };
  void runHostDaemonEntrypoint().catch(handleMainFailure);
}
