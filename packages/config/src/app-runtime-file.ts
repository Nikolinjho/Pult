import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { z } from "zod";
import { LEGACY_RUNTIME_FILE_NAME } from "./legacy-names.js";
import { isProcessRunning } from "./verified-process-stop.js";

export const PULT_APP_RUNTIME_FILE_NAME = "pult-app-runtime.json";
const RUNTIME_FILE_NAMES = [
  PULT_APP_RUNTIME_FILE_NAME,
  LEGACY_RUNTIME_FILE_NAME,
] as const;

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
  await rm(join(args.dataDir, LEGACY_RUNTIME_FILE_NAME), { force: true });
}

export async function claimPultAppRuntimeFile(
  args: WritePultAppRuntimeFileArgs & { isRunning?: (pid: number) => boolean },
): Promise<boolean> {
  const isRunning = args.isRunning ?? isProcessRunning;
  const existing = await readPultAppRuntimeFiles(args.dataDir);
  if (
    existing.some((record) => record.pid !== args.pid && isRunning(record.pid))
  ) {
    return false;
  }
  await writePultAppRuntimeFile(args);
  return true;
}

export async function clearOwnPultAppRuntimeFile(args: {
  dataDir: string;
  pid: number;
}): Promise<boolean> {
  const located = await readFirstRuntimeFile(args.dataDir);
  if (located === null || located.record.pid !== args.pid) {
    return false;
  }
  await rm(located.path, { force: true });
  return true;
}

export function pultAppRuntimeVerifyTokens(entryPath: string): string[] {
  return [entryPath, basename(entryPath)];
}

async function readRuntimeFileAt(
  path: string,
): Promise<PultAppRuntimeFile | null> {
  let rawContents: string;
  try {
    rawContents = await readFile(path, "utf8");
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

async function readFirstRuntimeFile(
  dataDir: string,
): Promise<{ path: string; record: PultAppRuntimeFile } | null> {
  for (const name of RUNTIME_FILE_NAMES) {
    const path = join(dataDir, name);
    const record = await readRuntimeFileAt(path);
    if (record !== null) {
      return { path, record };
    }
  }
  return null;
}

export async function readPultAppRuntimeFile(
  dataDir: string,
): Promise<PultAppRuntimeFile | null> {
  return (await readFirstRuntimeFile(dataDir))?.record ?? null;
}

export async function readPultAppRuntimeFiles(
  dataDir: string,
): Promise<PultAppRuntimeFile[]> {
  const records = await Promise.all(
    RUNTIME_FILE_NAMES.map((name) => readRuntimeFileAt(join(dataDir, name))),
  );
  return records.filter((record) => record !== null);
}
