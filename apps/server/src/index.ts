import {
  hostToolchain,
  installSafeProcessDiagnostics,
  installSocketTypeOfServiceGuard,
  writeSafeProcessDiagnosticReport,
} from "@pult/process-utils";
import { join } from "node:path";
import { loadServerConfig } from "@pult/config/server";

const serverConfig = loadServerConfig();
const diagnosticsLogsDir = join(serverConfig.PULT_DATA_DIR, "logs");

function reportStartupFailure(error: unknown): void {
  try {
    writeSafeProcessDiagnosticReport({
      kind: "startupFailure",
      logsDir: diagnosticsLogsDir,
      processName: "server",
      error,
    });
  } catch {}

  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

async function main(): Promise<void> {
  if (process.argv.includes("--print-storage-config")) {
    process.stdout.write(
      `${JSON.stringify({
        dataDir: serverConfig.PULT_DATA_DIR,
        databasePath: serverConfig.databasePath,
      })}\n`,
    );
    return;
  }
  installSafeProcessDiagnostics({
    logsDir: diagnosticsLogsDir,
    processName: "server",
  });
  installSocketTypeOfServiceGuard();
  void hostToolchain.refresh();
  const serverModule = await import("./start-server.js");
  await serverModule.runServer(serverConfig);
}

void main().catch(reportStartupFailure);
