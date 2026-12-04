import { experimental_execHostFileCallback as execHostFile } from "@pult/plugin-sdk/process";
import { access, constants, stat } from "node:fs/promises";
import path from "node:path";

export const TAILSCALE_CLI_ENV = "PULT_TAILSCALE_CLI";
const TAILSCALE_SOCKET_ENV = "PULT_TAILSCALE_SOCKET";

export interface TailscaleRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface TailscaleCli {
  readonly path: string;
  fetchHealth?: (url: string, signal: AbortSignal) => Promise<Response>;
  run(
    args: readonly string[],
    options: { timeoutMs: number },
  ): Promise<TailscaleRunResult>;
}

export type LocateTailscale = () => Promise<TailscaleCli | null>;

export function tailscaleCandidates(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
): string[] {
  const override = env[TAILSCALE_CLI_ENV]?.trim();
  if (override) return [override];
  if (platform === "darwin" && env[TAILSCALE_SOCKET_ENV]?.trim()) {
    return ["/opt/homebrew/bin/tailscale", "/usr/local/bin/tailscale"];
  }
  switch (platform) {
    case "darwin":
      return [
        "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
        "/usr/local/bin/tailscale",
        "/opt/homebrew/bin/tailscale",
      ];
    case "win32":
      return [
        path.win32.join(
          env.ProgramFiles ?? "C:\\Program Files",
          "Tailscale",
          "tailscale.exe",
        ),
      ];
    default:
      return [
        "/usr/bin/tailscale",
        "/usr/local/bin/tailscale",
        "/usr/sbin/tailscale",
      ];
  }
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await access(
      file,
      process.platform === "win32" ? constants.F_OK : constants.X_OK,
    );
    return true;
  } catch {
    return false;
  }
}

export function execTailscale(file: string, socket?: string): TailscaleCli {
  return {
    path: file,
    run(args, { timeoutMs }) {
      return new Promise((resolve, reject) => {
        execHostFile(
          file,
          socket ? ["--socket", socket, ...args] : args,
          {
            timeout: timeoutMs,
            maxBuffer: 8 * 1024 * 1024,
            encoding: "utf8",
          },
          (error, stdout, stderr) => {
            if (error === null) {
              resolve({ exitCode: 0, stdout, stderr });
              return;
            }
            if (typeof error.code === "number") {
              resolve({ exitCode: error.code, stdout, stderr });
              return;
            }
            if (error.killed) {
              reject(
                new Error(
                  `tailscale ${args.join(" ")} did not finish within ${Math.round(timeoutMs / 1000)}s`,
                ),
              );
              return;
            }
            reject(error);
          },
        );
      });
    },
  };
}

export function systemTailscale(
  options: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
  } = {},
): LocateTailscale {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  return async () => {
    let socket = env[TAILSCALE_SOCKET_ENV]?.trim();
    const dataDir = env.PULT_DATA_DIR?.trim();
    if (!socket && platform === "darwin" && dataDir) {
      const localSocket = path.join(dataDir, "tailscale", "tailscaled.sock");
      const file = await stat(localSocket).catch(() => null);
      if (file?.isSocket()) socket = localSocket;
    }
    const cliEnv = socket ? { ...env, [TAILSCALE_SOCKET_ENV]: socket } : env;
    for (const candidate of tailscaleCandidates(platform, cliEnv)) {
      if (await isExecutable(candidate))
        return execTailscale(candidate, socket);
    }
    return null;
  };
}
