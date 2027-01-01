import type { PultPluginApi } from "@pult/plugin-sdk";
import { experimental_execHostFile } from "@pult/plugin-sdk/process";

const MIN_AWAKE_MS = 60_000;
const ALWAYS_AWAKE_MS = 60 * 60_000;
const READ_TIMEOUT_MS = 5_000;

type ReadCommand = (command: string, args: string[]) => Promise<string>;

async function readHostCommand(
  command: string,
  args: string[],
): Promise<string> {
  const { stdout } = await experimental_execHostFile(command, args, {
    timeout: READ_TIMEOUT_MS,
  });
  return stdout.toString();
}

async function isMacAwake(
  readCommand: ReadCommand,
  now: number,
): Promise<boolean> {
  const wakeTime = /\bsec = (\d+)/.exec(
    await readCommand("/usr/sbin/sysctl", ["-n", "kern.waketime"]),
  );
  if (wakeTime === null) return true;
  const awakeMs = now - Number(wakeTime[1]) * 1_000;
  if (awakeMs < 0 || awakeMs >= ALWAYS_AWAKE_MS) return true;
  if (awakeMs < MIN_AWAKE_MS) return false;
  const capabilities = /Capabilities are:(.*)/.exec(
    await readCommand("/usr/bin/pmset", ["-g", "systemstate"]),
  );
  return capabilities === null || /\bGraphics\b/.test(capabilities[1] ?? "");
}

export function createHostWakeCheck({
  log,
  platform = process.platform,
  readCommand = readHostCommand,
}: {
  log: Pick<PultPluginApi["log"], "info" | "warn">;
  platform?: NodeJS.Platform;
  readCommand?: ReadCommand;
}): (now: number) => Promise<boolean> {
  let holding = false;
  return async (now) => {
    if (platform !== "darwin") return true;
    let awake = true;
    try {
      awake = await isMacAwake(readCommand, now);
    } catch (error) {
      log.warn(
        `Could not read the sleep state of this Mac; running due automations: ${String(error)}`,
      );
    }
    if (!awake && !holding) {
      log.info("Holding due automations until this Mac is fully awake.");
    }
    holding = !awake;
    return awake;
  };
}
