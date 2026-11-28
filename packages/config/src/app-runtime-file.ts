import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { z } from "zod";
import { isProcessRunning } from "./verified-process-stop.js";

const PULT_APP_RUNTIME_FILE_NAME = "pult-app-runtime.json";

const pultAppRuntimeFileSchema = z.object({
  entryPath: z.string().min(1),
  pid: z.number().int().positive(),
  surface: z.string().min(1),
  serverUrl: z.string().min(1),
  startedAt: z.string().min(1),
  version: z.string().min(1),
});

export type PultAppRuntimeFile = z.infer<typeof pultAppRuntimeFileSchema>;

interface WritePultAppRuntimeFileArgs {
  dataDir: string;
  entryPath: string;
  pid: number;
  serverUrl: string;
  startedAt: string;
  surface: string;
  version: string;
}

export function formatPultAppRuntimeFilePath(dataDir: string): string {
  return join(dataDir, PULT_APP_RUNTIME_FILE_NAME);
}

export async function writePultAppRuntimeFile(
  args: WritePultAppRuntimeFileArgs,
): Promise<void> {
  const runtimeFile: PultAppRuntimeFile = {
    entryPath: args.entryPath,
    pid: args.pid,
    serverUrl: args.serverUrl,
    startedAt: args.startedAt,
    surface: args.surface,
    version: args.version,
  };
  await mkdir(args.dataDir, { recursive: true });
  await writeFile(
    formatPultAppRuntimeFilePath(args.dataDir),
    `${JSON.stringify(runtimeFile, null, 2)}\n`,
    "utf8",
  );
}

export async function claimPultAppRuntimeFile(
  args: WritePultAppRuntimeFileArgs & { isRunning?: (pid: number) => boolean },
): Promise<boolean> {
  const isRunning = args.isRunning ?? isProcessRunning;
  const existing = await readPultAppRuntimeFile(args.dataDir);
  if (
    existing !== null &&
    existing.pid !== args.pid &&
    isRunning(existing.pid)
  ) {
    return false;
  }
  await writePultAppRuntimeFile(args);
  return true;
}

async function clearPultAppRuntimeFile(dataDir: string): Promise<void> {
  await rm(formatPultAppRuntimeFilePath(dataDir), { force: true });
}

export async function clearOwnPultAppRuntimeFile(args: {
  dataDir: string;
  pid: number;
}): Promise<boolean> {
  const runtimeFile = await readPultAppRuntimeFile(args.dataDir);
  if (runtimeFile === null || runtimeFile.pid !== args.pid) {
    return false;
  }
  await clearPultAppRuntimeFile(args.dataDir);
  return true;
}

export function pultAppRuntimeVerifyTokens(entryPath: string): string[] {
  return [entryPath, basename(entryPath)];
}

export async function readPultAppRuntimeFile(
  dataDir: string,
): Promise<PultAppRuntimeFile | null> {
  let rawContents: string;
  try {
    rawContents = await readFile(formatPultAppRuntimeFilePath(dataDir), "utf8");
  } catch {
    return null;
  }

  try {
    const parsed = pultAppRuntimeFileSchema.safeParse(JSON.parse(rawContents));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
