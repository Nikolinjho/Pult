import { accessSync, constants } from "node:fs";
import { basename, dirname, join } from "node:path";

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveCliRuntimePath(args: {
  electron: boolean;
  execPath: string;
  platform: NodeJS.Platform;
}): string {
  if (args.platform !== "darwin" || !args.electron) return args.execPath;
  const helperName = `${basename(args.execPath)} Helper`;
  const helperPath = join(
    dirname(dirname(args.execPath)),
    "Frameworks",
    `${helperName}.app`,
    "Contents",
    "MacOS",
    helperName,
  );
  return isExecutable(helperPath) ? helperPath : args.execPath;
}
