import { accessSync, constants } from "node:fs";

const MINIMUM_NODE = { major: 22, minor: 19 };
const FORWARDED_SIGNALS: readonly NodeJS.Signals[] = [
  "SIGTERM",
  "SIGHUP",
  "SIGINT",
];

export interface CommandExit {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
}

function isSupportedNode(version: string): boolean {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return (
    major > MINIMUM_NODE.major ||
    (major === MINIMUM_NODE.major && minor >= MINIMUM_NODE.minor)
  );
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function runOnSupportedNode(options: {
  args: readonly string[];
  entryPath: string;
  env: NodeJS.ProcessEnv;
  nodeVersion: string;
}): Promise<CommandExit | null> {
  if (isSupportedNode(options.nodeVersion)) return null;
  const { CLI_RUNTIME_ENV_NAME } = await import("@pult/config/cli-command");
  const runtimePath = options.env[CLI_RUNTIME_ENV_NAME]?.trim();
  if (!runtimePath || !isExecutable(runtimePath)) return null;
  const { spawnHostProcess } = await import("@pult/process-utils/host-process");
  return new Promise((resolve) => {
    const child = spawnHostProcess(
      runtimePath,
      [options.entryPath, ...options.args],
      {
        env: { ...options.env, ELECTRON_RUN_AS_NODE: "1" },
        stdio: "inherit",
      },
    );
    const forward = (signal: NodeJS.Signals) => {
      if (signal === "SIGINT" && process.stdin.isTTY) return;
      child.kill(signal);
    };
    const settle = (exit: CommandExit | null) => {
      for (const signal of FORWARDED_SIGNALS) process.off(signal, forward);
      resolve(exit);
    };
    for (const signal of FORWARDED_SIGNALS) process.on(signal, forward);
    child.once("error", () => {
      if (child.pid === undefined) settle(null);
    });
    child.once("close", (exitCode, signal) => {
      if (child.pid !== undefined) settle({ exitCode, signal });
    });
  });
}
