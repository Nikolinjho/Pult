import Database from "better-sqlite3";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  LEGACY_BUILTIN_PLUGIN_PREFIX,
  LEGACY_GUIDE_PLUGIN_ID,
  LEGACY_DB_FILE_NAMES,
  LEGACY_RUNTIME_FILE_NAME,
} from "@pult/config/legacy-names";
import { makeTempDir } from "@pult/test-helpers";
import { describe, expect, it, vi } from "vitest";
import {
  PULT_RENAME_JOURNAL_FILE_NAME,
  runPostDbRenameSteps,
  runPreDbRenameSteps,
} from "../../src/services/data-migration/pult-rename-migration.js";

const [LEGACY_DB, LEGACY_WAL, LEGACY_SHM] = LEGACY_DB_FILE_NAMES;
const LEGACY_PLUGIN_DIR = `${LEGACY_BUILTIN_PLUGIN_PREFIX}docs`;
const CURRENT_PLUGIN_DIR = "pult--docs";

function createLogger() {
  return { info: vi.fn(), warn: vi.fn() };
}

function messages(calls: unknown[][]): string[] {
  return calls.map((call) => String(call.at(-1)));
}

async function writeDataFile(
  dataDir: string,
  relativePath: string,
  body: string,
): Promise<void> {
  const path = join(dataDir, ...relativePath.split("/"));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body);
}

async function createDataDir(): Promise<string> {
  const dataDir = join(await makeTempDir(), "pult");
  await mkdir(dataDir, { recursive: true });
  return dataDir;
}

async function writeLegacyDatabaseWithPendingWal(
  dataDir: string,
): Promise<void> {
  const workDir = await makeTempDir();
  const sqlite = new Database(join(workDir, LEGACY_DB));
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("wal_autocheckpoint = 0");
  sqlite.exec("CREATE TABLE notes (body TEXT NOT NULL)");
  sqlite.prepare("INSERT INTO notes (body) VALUES (?)").run("из журнала wal");
  for (const name of LEGACY_DB_FILE_NAMES) {
    await copyFile(join(workDir, name), join(dataDir, name));
  }
  sqlite.close();
}

async function writeRuntimeFile(
  dataDir: string,
  name: string,
  pid: number,
): Promise<void> {
  await writeDataFile(
    dataDir,
    name,
    JSON.stringify({
      entryPath: "/opt/pult/pult-app.js",
      pid,
      serverUrl: "http://127.0.0.1:38886",
      startedAt: "2026-11-28T10:00:00.000Z",
      surface: "desktop",
      version: "0.50.0",
    }),
  );
}

async function createLegacyDataDir(): Promise<string> {
  const dataDir = await createDataDir();
  await writeLegacyDatabaseWithPendingWal(dataDir);
  await writeDataFile(dataDir, "config.json", '{"config":{}}');
  await writeDataFile(dataDir, `plugins/${LEGACY_PLUGIN_DIR}/data.db`, "docs");
  await writeDataFile(dataDir, "plugins/cache/plugin-sdk/sdk.tgz", "sdk");
  await writeDataFile(dataDir, "thread-storage/thr_1/notes.md", "notes");
  await writeRuntimeFile(dataDir, LEGACY_RUNTIME_FILE_NAME, 4_242);
  return dataDir;
}

async function listBackups(dataDir: string): Promise<string[]> {
  const prefix = `${basename(dataDir)}.pre-rename-`;
  return (await readdir(dirname(dataDir)))
    .filter((name) => name.startsWith(prefix))
    .map((name) => join(dirname(dataDir), name));
}

async function readJournal(dataDir: string): Promise<unknown> {
  return JSON.parse(
    await readFile(join(dataDir, PULT_RENAME_JOURNAL_FILE_NAME), "utf8"),
  );
}

const noOtherProcess = () => false;

describe("перенос каталога данных на имена Pult", () => {
  it("переносит bb.db с wal и shm и делает резервную копию", async () => {
    const dataDir = await createLegacyDataDir();
    const logger = createLogger();

    await runPreDbRenameSteps({
      dataDir,
      logger,
      isOtherProcessAlive: noOtherProcess,
    });

    expect(
      LEGACY_DB_FILE_NAMES.some((name) => existsSync(join(dataDir, name))),
    ).toBe(false);
    const sqlite = new Database(join(dataDir, "pult.db"), { readonly: true });
    expect(sqlite.prepare("SELECT body FROM notes").all()).toEqual([
      { body: "из журнала wal" },
    ]);
    sqlite.close();
    const [backup, ...extraBackups] = await listBackups(dataDir);
    expect(extraBackups).toEqual([]);
    expect(basename(backup ?? "")).toMatch(/^pult\.pre-rename-\d{8}-\d{6}$/u);
    for (const name of [
      ...LEGACY_DB_FILE_NAMES,
      "config.json",
      LEGACY_RUNTIME_FILE_NAME,
      `plugins/${LEGACY_PLUGIN_DIR}/data.db`,
    ]) {
      expect(existsSync(join(backup ?? "", name))).toBe(true);
    }
    expect(await readJournal(dataDir)).toEqual({
      version: 1,
      steps: { backup, dbFiles: true },
    });

    await runPostDbRenameSteps({ dataDir, logger });

    expect(await readdir(join(dataDir, "plugins"))).toEqual([
      "cache",
      CURRENT_PLUGIN_DIR,
    ]);
    expect(
      await readFile(
        join(dataDir, "plugins", CURRENT_PLUGIN_DIR, "data.db"),
        "utf8",
      ),
    ).toBe("docs");
    expect(existsSync(join(dataDir, LEGACY_RUNTIME_FILE_NAME))).toBe(false);
    expect(
      JSON.parse(
        await readFile(join(dataDir, "pult-app-runtime.json"), "utf8"),
      ),
    ).toMatchObject({ pid: 4_242 });
    expect(existsSync(join(dataDir, PULT_RENAME_JOURNAL_FILE_NAME))).toBe(
      false,
    );
    expect(messages(logger.info.mock.calls)).toEqual([
      "Backed up the data directory before the Pult rename",
      "Renamed the legacy database files to pult.db",
      "Renamed legacy builtin plugin directories",
      "Moved the legacy runtime file record to pult-app-runtime.json",
      "Finished the Pult data directory rename",
    ]);

    await runPreDbRenameSteps({
      dataDir,
      logger,
      isOtherProcessAlive: noOtherProcess,
    });
    await runPostDbRenameSteps({ dataDir, logger });
    expect(logger.info).toHaveBeenCalledTimes(5);
  });

  it.runIf(process.platform === "darwin")(
    "клонирует весь каталог данных через APFS clonefile",
    async () => {
      const dataDir = await createLegacyDataDir();

      await runPreDbRenameSteps({
        dataDir,
        logger: createLogger(),
        isOtherProcessAlive: noOtherProcess,
      });

      const [backup] = await listBackups(dataDir);
      expect(
        await readFile(
          join(backup ?? "", "thread-storage", "thr_1", "notes.md"),
          "utf8",
        ),
      ).toBe("notes");
    },
  );

  it("при сбое клонирования копирует только bb.db*, plugins/ и json из корня", async () => {
    const dataDir = await createLegacyDataDir();
    const logger = createLogger();
    const cloneDirectory = vi.fn(async (_source: string, target: string) => {
      await writeDataFile(target, "partial", "partial clone");
      throw new Error("clonefile is not supported");
    });

    await runPreDbRenameSteps({
      dataDir,
      logger,
      isOtherProcessAlive: noOtherProcess,
      dependencies: { cloneDirectory, rename },
    });

    expect(cloneDirectory).toHaveBeenCalledTimes(1);
    const [backup] = await listBackups(dataDir);
    expect((await readdir(backup ?? "")).sort()).toEqual(
      [
        ...LEGACY_DB_FILE_NAMES,
        LEGACY_RUNTIME_FILE_NAME,
        "config.json",
        "plugins",
      ].sort(),
    );
    expect(
      await readFile(
        join(backup ?? "", "plugins", LEGACY_PLUGIN_DIR, "data.db"),
        "utf8",
      ),
    ).toBe("docs");
    expect(existsSync(join(dataDir, "pult.db"))).toBe(true);
    expect(messages(logger.warn.mock.calls)).toEqual([
      "Could not clone the data directory; backing up the database, plugins and root JSON files only",
    ]);
  });

  it("переносит plugins/bb-guide в plugins/pult-guide", async () => {
    const dataDir = await createLegacyDataDir();
    await writeDataFile(
      dataDir,
      `plugins/${LEGACY_GUIDE_PLUGIN_ID}/data.db`,
      "guide",
    );
    await runPreDbRenameSteps({
      dataDir,
      logger: createLogger(),
      isOtherProcessAlive: noOtherProcess,
    });

    await runPostDbRenameSteps({ dataDir, logger: createLogger() });

    expect(await readdir(join(dataDir, "plugins"))).toEqual([
      "cache",
      CURRENT_PLUGIN_DIR,
      "pult-guide",
    ]);
    expect(
      await readFile(join(dataDir, "plugins", "pult-guide", "data.db"), "utf8"),
    ).toBe("guide");
  });

  it("откатывает переименованные файлы базы при сбое и продолжает со старой копией", async () => {
    const dataDir = await createLegacyDataDir();
    const cloneDirectory = vi.fn(async (source: string, target: string) => {
      await mkdir(target);
      await copyFile(join(source, LEGACY_DB), join(target, LEGACY_DB));
    });
    const failingRename = vi.fn(async (source: string, target: string) => {
      if (basename(source) === LEGACY_SHM) {
        throw new Error("disk went away");
      }
      await rename(source, target);
    });

    await expect(
      runPreDbRenameSteps({
        dataDir,
        logger: createLogger(),
        isOtherProcessAlive: noOtherProcess,
        dependencies: { cloneDirectory, rename: failingRename },
      }),
    ).rejects.toThrow("disk went away");

    for (const name of LEGACY_DB_FILE_NAMES) {
      expect(existsSync(join(dataDir, name))).toBe(true);
    }
    expect(
      (await readdir(dataDir)).filter((name) => name.startsWith("pult.db")),
    ).toEqual([]);
    const [backup] = await listBackups(dataDir);
    expect(await readJournal(dataDir)).toEqual({
      version: 1,
      steps: { backup },
    });

    await runPreDbRenameSteps({
      dataDir,
      logger: createLogger(),
      isOtherProcessAlive: noOtherProcess,
      dependencies: { cloneDirectory, rename },
    });

    expect(cloneDirectory).toHaveBeenCalledTimes(1);
    expect(await listBackups(dataDir)).toEqual([backup]);
    expect(existsSync(join(dataDir, "pult.db-shm"))).toBe(true);
    expect(existsSync(join(dataDir, LEGACY_WAL))).toBe(false);
  });

  it("не трогает каталог, где уже есть pult.db", async () => {
    const dataDir = await createLegacyDataDir();
    await writeDataFile(dataDir, "pult.db", "current database");
    const before = (await readdir(dataDir, { recursive: true })).sort();
    const isOtherProcessAlive = vi.fn(() => true);

    await runPreDbRenameSteps({
      dataDir,
      logger: createLogger(),
      isOtherProcessAlive,
    });
    await runPostDbRenameSteps({ dataDir, logger: createLogger() });

    expect((await readdir(dataDir, { recursive: true })).sort()).toEqual(
      before,
    );
    expect(await listBackups(dataDir)).toEqual([]);
    expect(isOtherProcessAlive).not.toHaveBeenCalled();
  });

  it("отказывается при живом процессе другой сборки", async () => {
    for (const runtimeFileName of [
      LEGACY_RUNTIME_FILE_NAME,
      "pult-app-runtime.json",
    ]) {
      const dataDir = await createLegacyDataDir();
      await writeRuntimeFile(dataDir, runtimeFileName, 5_151);
      const before = (await readdir(dataDir, { recursive: true })).sort();

      await expect(
        runPreDbRenameSteps({
          dataDir,
          logger: createLogger(),
          isOtherProcessAlive: (pid) => pid === 5_151,
        }),
      ).rejects.toThrow(`pid 5151`);

      expect((await readdir(dataDir, { recursive: true })).sort()).toEqual(
        before,
      );
      expect(await listBackups(dataDir)).toEqual([]);
    }
  });

  it("продолжает перенос после сбоя между шагами", async () => {
    const dataDir = await createDataDir();
    const backup = `${dataDir}.pre-rename-20261128-101500`;
    await writeDataFile(dataDir, "pult.db", "renamed database");
    await writeDataFile(
      dataDir,
      `plugins/${LEGACY_PLUGIN_DIR}/data.db`,
      "docs",
    );
    await writeDataFile(
      dataDir,
      PULT_RENAME_JOURNAL_FILE_NAME,
      JSON.stringify({ version: 1, steps: { backup, dbFiles: true } }),
    );
    const cloneDirectory = vi.fn(async () => {});
    const logger = createLogger();

    await runPreDbRenameSteps({
      dataDir,
      logger,
      isOtherProcessAlive: noOtherProcess,
      dependencies: { cloneDirectory, rename },
    });
    await runPostDbRenameSteps({ dataDir, logger });

    expect(cloneDirectory).not.toHaveBeenCalled();
    expect(await listBackups(dataDir)).toEqual([]);
    expect(await readdir(join(dataDir, "plugins"))).toEqual([
      CURRENT_PLUGIN_DIR,
    ]);
    expect(existsSync(join(dataDir, PULT_RENAME_JOURNAL_FILE_NAME))).toBe(
      false,
    );
    expect(messages(logger.info.mock.calls)).toEqual([
      "Renamed legacy builtin plugin directories",
      "Moved the legacy runtime file record to pult-app-runtime.json",
      "Finished the Pult data directory rename",
    ]);
  });

  it("не переносит каталог плагина, если новый уже есть", async () => {
    const dataDir = await createLegacyDataDir();
    await writeDataFile(
      dataDir,
      `plugins/${CURRENT_PLUGIN_DIR}/data.db`,
      "current",
    );
    await writeRuntimeFile(dataDir, "pult-app-runtime.json", 6_161);

    await runPreDbRenameSteps({
      dataDir,
      logger: createLogger(),
      isOtherProcessAlive: noOtherProcess,
    });
    await runPostDbRenameSteps({ dataDir, logger: createLogger() });

    expect((await readdir(join(dataDir, "plugins"))).sort()).toEqual([
      LEGACY_PLUGIN_DIR,
      "cache",
      CURRENT_PLUGIN_DIR,
    ]);
    expect(
      await readFile(
        join(dataDir, "plugins", CURRENT_PLUGIN_DIR, "data.db"),
        "utf8",
      ),
    ).toBe("current");
    expect(existsSync(join(dataDir, LEGACY_RUNTIME_FILE_NAME))).toBe(false);
    expect(
      JSON.parse(
        await readFile(join(dataDir, "pult-app-runtime.json"), "utf8"),
      ),
    ).toMatchObject({ pid: 6_161 });
  });

  it("без журнала переносит оставшиеся каталоги плагинов рядом с pult.db", async () => {
    const dataDir = await createDataDir();
    await writeDataFile(dataDir, "pult.db", "imported database");
    await writeDataFile(
      dataDir,
      `plugins/${LEGACY_PLUGIN_DIR}/data.db`,
      "docs",
    );
    await writeDataFile(
      dataDir,
      `plugins/${LEGACY_GUIDE_PLUGIN_ID}/data.db`,
      "guide",
    );
    await writeDataFile(
      dataDir,
      `plugins/${LEGACY_BUILTIN_PLUGIN_PREFIX}notes/data.db`,
      "legacy notes",
    );
    await writeDataFile(dataDir, "plugins/pult--notes/data.db", "notes");
    await writeDataFile(dataDir, "plugins/cache/plugin-sdk/sdk.tgz", "sdk");
    const logger = createLogger();

    await runPostDbRenameSteps({ dataDir, logger });

    expect((await readdir(join(dataDir, "plugins"))).sort()).toEqual([
      `${LEGACY_BUILTIN_PLUGIN_PREFIX}notes`,
      "cache",
      CURRENT_PLUGIN_DIR,
      "pult--notes",
      "pult-guide",
    ]);
    expect(
      await readFile(
        join(dataDir, "plugins", CURRENT_PLUGIN_DIR, "data.db"),
        "utf8",
      ),
    ).toBe("docs");
    expect(
      await readFile(
        join(dataDir, "plugins", "pult--notes", "data.db"),
        "utf8",
      ),
    ).toBe("notes");
    expect(
      await readFile(
        join(dataDir, "plugins", "cache", "plugin-sdk", "sdk.tgz"),
        "utf8",
      ),
    ).toBe("sdk");
    expect(existsSync(join(dataDir, PULT_RENAME_JOURNAL_FILE_NAME))).toBe(
      false,
    );
    expect(await listBackups(dataDir)).toEqual([]);
    expect(messages(logger.info.mock.calls)).toEqual([
      "Renamed legacy builtin plugin directories",
    ]);

    const afterFirstRun = (await readdir(dataDir, { recursive: true })).sort();
    await runPostDbRenameSteps({ dataDir, logger: createLogger() });
    expect((await readdir(dataDir, { recursive: true })).sort()).toEqual(
      afterFirstRun,
    );
  });
});
