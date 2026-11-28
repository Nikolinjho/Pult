import {
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import {
  PULT_APP_RUNTIME_FILE_NAME,
  readPultAppRuntimeFiles,
} from "@pult/config/app-runtime-file";
import {
  currentPluginIdForLegacy,
  LEGACY_DB_FILE_NAMES,
  LEGACY_RUNTIME_FILE_NAME,
} from "@pult/config/legacy-names";
import { PULT_DATABASE_FILE_NAME } from "@pult/config/runtime";
import { execHostFile } from "@pult/process-utils";
import type { ServerLogger } from "../../types.js";

export const PULT_RENAME_JOURNAL_FILE_NAME = "migration-pult-rename.json";

const PLUGINS_DIR_NAME = "plugins";
const BACKUP_DIR_INFIX = ".pre-rename-";
const LEGACY_DATABASE_FILE_NAME = LEGACY_DB_FILE_NAMES[0];

const journalSchema = z.object({
  version: z.literal(1),
  steps: z.object({
    backup: z.string().min(1).optional(),
    dbFiles: z.literal(true).optional(),
    pluginDirs: z.literal(true).optional(),
    runtimeFile: z.literal(true).optional(),
  }),
});

type PultRenameJournal = z.infer<typeof journalSchema>;
type PultRenameLogger = Pick<ServerLogger, "info" | "warn">;

export interface PultRenameMigrationDependencies {
  cloneDirectory(source: string, target: string): Promise<void>;
  rename(source: string, target: string): Promise<void>;
}

interface RunPreDbRenameStepsArgs {
  dataDir: string;
  logger: PultRenameLogger;
  isOtherProcessAlive: (pid: number) => boolean;
  dependencies?: PultRenameMigrationDependencies;
}

interface RunPostDbRenameStepsArgs {
  dataDir: string;
  logger: PultRenameLogger;
}

interface DatabaseFileRename {
  from: string;
  to: string;
}

const defaultDependencies: PultRenameMigrationDependencies = {
  cloneDirectory: async (source, target) => {
    await execHostFile("cp", ["-c", "-R", source, target]);
  },
  rename,
};

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

function journalPath(dataDir: string): string {
  return join(dataDir, PULT_RENAME_JOURNAL_FILE_NAME);
}

async function readJournal(dataDir: string): Promise<PultRenameJournal | null> {
  let text: string;
  try {
    text = await readFile(journalPath(dataDir), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${journalPath(dataDir)} is not valid JSON`, {
      cause: error,
    });
  }
  const parsed = journalSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `${journalPath(dataDir)} is not a valid Pult rename journal: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

async function writeJournal(
  dataDir: string,
  journal: PultRenameJournal,
): Promise<void> {
  const path = journalPath(dataDir);
  const tempPath = `${path}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(journal, null, 2)}\n`, "utf8");
  await rename(tempPath, path);
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

function formatBackupTimestamp(date: Date): string {
  return `${pad(date.getFullYear(), 4)}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function databaseFileRenames(dataDir: string): DatabaseFileRename[] {
  return LEGACY_DB_FILE_NAMES.map((legacyName) => ({
    from: join(dataDir, legacyName),
    to: join(
      dataDir,
      `${PULT_DATABASE_FILE_NAME}${legacyName.slice(LEGACY_DATABASE_FILE_NAME.length)}`,
    ),
  }));
}

async function assertNoOtherProcess(
  args: RunPreDbRenameStepsArgs,
): Promise<void> {
  for (const record of await readPultAppRuntimeFiles(args.dataDir)) {
    if (args.isOtherProcessAlive(record.pid)) {
      throw new Error(
        `Another Pult build (pid ${String(record.pid)}) is using ${args.dataDir}. Quit it, then start Pult again to move the data to the Pult names.`,
      );
    }
  }
}

async function copyRootFilesForBackup(
  dataDir: string,
  backupDir: string,
): Promise<void> {
  await mkdir(backupDir);
  const legacyDatabaseFiles = new Set<string>(LEGACY_DB_FILE_NAMES);
  for (const entry of await readdir(dataDir, { withFileTypes: true })) {
    const copiesFile =
      entry.isFile() &&
      (legacyDatabaseFiles.has(entry.name) || entry.name.endsWith(".json"));
    const copiesPlugins =
      entry.isDirectory() && entry.name === PLUGINS_DIR_NAME;
    if (!copiesFile && !copiesPlugins) {
      continue;
    }
    await cp(join(dataDir, entry.name), join(backupDir, entry.name), {
      errorOnExist: true,
      force: false,
      recursive: true,
      verbatimSymlinks: true,
    });
  }
}

async function backUpDataDir(
  args: RunPreDbRenameStepsArgs,
  dependencies: PultRenameMigrationDependencies,
): Promise<string> {
  const dataDir = resolve(args.dataDir);
  const backupDir = join(
    dirname(dataDir),
    `${basename(dataDir)}${BACKUP_DIR_INFIX}${formatBackupTimestamp(new Date())}`,
  );
  if (await pathExists(backupDir)) {
    throw new Error(`${backupDir} already exists; cannot back up ${dataDir}`);
  }
  try {
    await dependencies.cloneDirectory(dataDir, backupDir);
    args.logger.info(
      { backupDir, mode: "clone" },
      "Backed up the data directory before the Pult rename",
    );
    return backupDir;
  } catch (error) {
    args.logger.warn(
      { err: error, backupDir },
      "Could not clone the data directory; backing up the database, plugins and root JSON files only",
    );
  }
  await rm(backupDir, { force: true, recursive: true });
  try {
    await copyRootFilesForBackup(dataDir, backupDir);
  } catch (error) {
    await rm(backupDir, { force: true, recursive: true });
    throw error;
  }
  args.logger.info(
    { backupDir, mode: "partial" },
    "Backed up the data directory before the Pult rename",
  );
  return backupDir;
}

async function renameDatabaseFiles(
  dataDir: string,
  dependencies: PultRenameMigrationDependencies,
): Promise<string[]> {
  const renamed: DatabaseFileRename[] = [];
  try {
    for (const pair of databaseFileRenames(dataDir)) {
      if (!(await pathExists(pair.from))) {
        continue;
      }
      if (await pathExists(pair.to)) {
        throw new Error(
          `Cannot rename ${pair.from}: ${pair.to} already exists`,
        );
      }
      await dependencies.rename(pair.from, pair.to);
      renamed.push(pair);
    }
  } catch (error) {
    for (const pair of [...renamed].reverse()) {
      await rename(pair.to, pair.from);
    }
    throw error;
  }
  return renamed.map((pair) => basename(pair.to));
}

export async function runPreDbRenameSteps(
  args: RunPreDbRenameStepsArgs,
): Promise<void> {
  const dependencies = args.dependencies ?? defaultDependencies;
  const journal = await readJournal(args.dataDir);
  if (journal === null) {
    const hasCurrentDatabase = await pathExists(
      join(args.dataDir, PULT_DATABASE_FILE_NAME),
    );
    const hasLegacyDatabase = await pathExists(
      join(args.dataDir, LEGACY_DATABASE_FILE_NAME),
    );
    if (hasCurrentDatabase || !hasLegacyDatabase) {
      return;
    }
  } else if (journal.steps.dbFiles === true) {
    return;
  }
  await assertNoOtherProcess(args);
  const steps: PultRenameJournal["steps"] = { ...journal?.steps };
  if (steps.backup === undefined) {
    steps.backup = await backUpDataDir(args, dependencies);
    await writeJournal(args.dataDir, { version: 1, steps });
  }
  const renamedFiles = await renameDatabaseFiles(args.dataDir, dependencies);
  steps.dbFiles = true;
  await writeJournal(args.dataDir, { version: 1, steps });
  args.logger.info(
    { files: renamedFiles },
    "Renamed the legacy database files to pult.db",
  );
}

async function renamePluginDirs(
  dataDir: string,
): Promise<{ renamed: string[]; skipped: string[] }> {
  const pluginsDir = join(dataDir, PLUGINS_DIR_NAME);
  const result = { renamed: [] as string[], skipped: [] as string[] };
  if (!(await pathExists(pluginsDir))) {
    return result;
  }
  for (const entry of await readdir(pluginsDir, { withFileTypes: true })) {
    const currentName = currentPluginIdForLegacy(entry.name);
    if (!entry.isDirectory() || currentName === null) {
      continue;
    }
    const target = join(pluginsDir, currentName);
    if (await pathExists(target)) {
      result.skipped.push(entry.name);
      continue;
    }
    await rename(join(pluginsDir, entry.name), target);
    result.renamed.push(entry.name);
  }
  return result;
}

async function moveRuntimeFile(
  dataDir: string,
): Promise<"absent" | "removed" | "renamed"> {
  const legacyPath = join(dataDir, LEGACY_RUNTIME_FILE_NAME);
  if (!(await pathExists(legacyPath))) {
    return "absent";
  }
  const currentPath = join(dataDir, PULT_APP_RUNTIME_FILE_NAME);
  if (await pathExists(currentPath)) {
    await rm(legacyPath, { force: true });
    return "removed";
  }
  await rename(legacyPath, currentPath);
  return "renamed";
}

async function renameLeftoverPluginDirs(
  args: RunPostDbRenameStepsArgs,
): Promise<void> {
  const hasCurrentDatabase = await pathExists(
    join(args.dataDir, PULT_DATABASE_FILE_NAME),
  );
  const hasLegacyDatabase = await pathExists(
    join(args.dataDir, LEGACY_DATABASE_FILE_NAME),
  );
  if (!hasCurrentDatabase || hasLegacyDatabase) {
    return;
  }
  const pluginDirs = await renamePluginDirs(args.dataDir);
  if (pluginDirs.renamed.length > 0) {
    args.logger.info(pluginDirs, "Renamed legacy builtin plugin directories");
  }
}

export async function runPostDbRenameSteps(
  args: RunPostDbRenameStepsArgs,
): Promise<void> {
  const journal = await readJournal(args.dataDir);
  if (journal === null) {
    await renameLeftoverPluginDirs(args);
    return;
  }
  if (journal.steps.dbFiles !== true) {
    return;
  }
  const steps: PultRenameJournal["steps"] = { ...journal.steps };
  if (steps.pluginDirs !== true) {
    const pluginDirs = await renamePluginDirs(args.dataDir);
    steps.pluginDirs = true;
    await writeJournal(args.dataDir, { version: 1, steps });
    args.logger.info(pluginDirs, "Renamed legacy builtin plugin directories");
  }
  if (steps.runtimeFile !== true) {
    const action = await moveRuntimeFile(args.dataDir);
    steps.runtimeFile = true;
    await writeJournal(args.dataDir, { version: 1, steps });
    args.logger.info(
      { action },
      "Moved the legacy runtime file record to pult-app-runtime.json",
    );
  }
  await rm(journalPath(args.dataDir), { force: true });
  args.logger.info(
    { backupDir: steps.backup },
    "Finished the Pult data directory rename",
  );
}
