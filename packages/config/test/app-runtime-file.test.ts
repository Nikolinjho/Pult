import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  claimPultAppRuntimeFile,
  clearOwnPultAppRuntimeFile,
  readPultAppRuntimeFile,
  readPultAppRuntimeFiles,
  writePultAppRuntimeFile,
} from "../src/app-runtime-file.js";
import { LEGACY_RUNTIME_FILE_NAME } from "../src/legacy-names.js";
import {
  stopVerifiedProcess,
  type VerifiedProcessOps,
} from "../src/verified-process-stop.js";

const tempDirs: string[] = [];

async function createDataDir(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), "pult-runtime-file-"));
  tempDirs.push(dataDir);
  return dataDir;
}

function recordFor(dataDir: string, pid: number) {
  return {
    dataDir,
    entryPath: "/opt/pult/pult-app.js",
    hostDaemonPort: 38887,
    pid,
    serverUrl: "http://127.0.0.1:38886",
    startedAt: "2026-08-03T10:00:00.000Z",
    surface: "web",
    version: "0.34.0",
  };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dataDir = tempDirs.pop();
    if (dataDir !== undefined) {
      await rm(dataDir, { force: true, recursive: true });
    }
  }
});

describe("claimPultAppRuntimeFile", () => {
  it("refuses to overwrite a record whose launcher still runs", async () => {
    const dataDir = await createDataDir();
    await claimPultAppRuntimeFile({
      ...recordFor(dataDir, 1_111),
      isRunning: () => true,
    });

    await expect(
      claimPultAppRuntimeFile({
        ...recordFor(dataDir, 2_222),
        isRunning: () => true,
      }),
    ).resolves.toBe(false);
    await expect(readPultAppRuntimeFile(dataDir)).resolves.toMatchObject({
      pid: 1_111,
    });
  });

  it("replaces a record whose launcher is gone", async () => {
    const dataDir = await createDataDir();
    await claimPultAppRuntimeFile({
      ...recordFor(dataDir, 1_111),
      isRunning: () => true,
    });

    await expect(
      claimPultAppRuntimeFile({
        ...recordFor(dataDir, 2_222),
        isRunning: () => false,
      }),
    ).resolves.toBe(true);
    await expect(readPultAppRuntimeFile(dataDir)).resolves.toMatchObject({
      pid: 2_222,
    });
  });
});

describe("clearOwnPultAppRuntimeFile", () => {
  it("leaves a record that belongs to another launcher", async () => {
    const dataDir = await createDataDir();
    await claimPultAppRuntimeFile({
      ...recordFor(dataDir, 1_111),
      isRunning: () => true,
    });

    await expect(
      clearOwnPultAppRuntimeFile({ dataDir, pid: 2_222 }),
    ).resolves.toBe(false);
    await expect(readPultAppRuntimeFile(dataDir)).resolves.not.toBeNull();
  });

  it("removes its own record", async () => {
    const dataDir = await createDataDir();
    await claimPultAppRuntimeFile({
      ...recordFor(dataDir, 1_111),
      isRunning: () => true,
    });

    await expect(
      clearOwnPultAppRuntimeFile({ dataDir, pid: 1_111 }),
    ).resolves.toBe(true);
    await expect(readPultAppRuntimeFile(dataDir)).resolves.toBeNull();
  });
});

async function writeRecordFile(dataDir: string, name: string, pid: number) {
  await writeFile(
    join(dataDir, name),
    JSON.stringify({ ...recordFor(dataDir, pid), dataDir: undefined }),
    "utf8",
  );
}

function writeLegacyRecord(dataDir: string, pid: number) {
  return writeRecordFile(dataDir, LEGACY_RUNTIME_FILE_NAME, pid);
}

describe("старое имя файла запуска", () => {
  it("читает старый файл, если нового нет", async () => {
    const dataDir = await createDataDir();
    await writeLegacyRecord(dataDir, 3_333);

    await expect(readPultAppRuntimeFile(dataDir)).resolves.toMatchObject({
      pid: 3_333,
    });
  });

  it("предпочитает новый файл старому и отдаёт записи обоих", async () => {
    const dataDir = await createDataDir();
    await writeLegacyRecord(dataDir, 3_333);
    await writeRecordFile(dataDir, "pult-app-runtime.json", 4_444);

    await expect(readPultAppRuntimeFile(dataDir)).resolves.toMatchObject({
      pid: 4_444,
    });
    await expect(readPultAppRuntimeFiles(dataDir)).resolves.toMatchObject([
      { pid: 4_444 },
      { pid: 3_333 },
    ]);
  });

  it("пишет новый файл и удаляет старый после записи", async () => {
    const dataDir = await createDataDir();
    await writeLegacyRecord(dataDir, 3_333);

    await writePultAppRuntimeFile(recordFor(dataDir, 4_444));

    expect(await readdir(dataDir)).toEqual(["pult-app-runtime.json"]);
    await expect(readPultAppRuntimeFile(dataDir)).resolves.toMatchObject({
      pid: 4_444,
    });
  });

  it("не перехватывает запись живого процесса из старого файла", async () => {
    const dataDir = await createDataDir();
    await writeLegacyRecord(dataDir, 3_333);

    await expect(
      claimPultAppRuntimeFile({
        ...recordFor(dataDir, 4_444),
        isRunning: (pid) => pid === 3_333,
      }),
    ).resolves.toBe(false);
    expect(await readdir(dataDir)).toEqual([LEGACY_RUNTIME_FILE_NAME]);
  });

  it("не перехватывает живую запись старого файла рядом с устаревшим новым", async () => {
    const dataDir = await createDataDir();
    await writeLegacyRecord(dataDir, 3_333);
    await writeRecordFile(dataDir, "pult-app-runtime.json", 2_222);

    await expect(
      claimPultAppRuntimeFile({
        ...recordFor(dataDir, 4_444),
        isRunning: (pid) => pid === 3_333,
      }),
    ).resolves.toBe(false);
    expect((await readdir(dataDir)).sort()).toEqual([
      LEGACY_RUNTIME_FILE_NAME,
      "pult-app-runtime.json",
    ]);
  });

  it("удаляет свою запись из старого файла", async () => {
    const dataDir = await createDataDir();
    await writeLegacyRecord(dataDir, 3_333);

    await expect(
      clearOwnPultAppRuntimeFile({ dataDir, pid: 3_333 }),
    ).resolves.toBe(true);
    expect(await readdir(dataDir)).toEqual([]);
  });
});

describe("stopVerifiedProcess", () => {
  function createOps(
    overrides: Partial<VerifiedProcessOps> = {},
  ): VerifiedProcessOps {
    return {
      isRunning: () => true,
      kill: () => undefined,
      readIdentity: async () => ({
        command: "node /opt/pult/pult-app.js start",
        startedAt: Date.now() - 60_000,
      }),
      waitForExit: async () => true,
      ...overrides,
    };
  }

  const startedAt = new Date(Date.now() - 60_000).toISOString();

  it("reports still-running when the process survives SIGKILL", async () => {
    await expect(
      stopVerifiedProcess({
        killTimeoutMs: 10,
        pid: 4_242,
        processOps: createOps({ waitForExit: async () => false }),
        signal: "SIGTERM",
        startedAt,
        timeoutMs: 10,
        verifyTokens: ["pult-app.js"],
      }),
    ).resolves.toEqual({ kind: "still-running" });
  });

  it("refuses a process whose start time contradicts the record", async () => {
    const result = await stopVerifiedProcess({
      killTimeoutMs: 10,
      pid: 4_242,
      processOps: createOps({
        readIdentity: async () => ({
          command: "node /opt/pult/pult-app.js start",
          startedAt: Date.now() - 172_800_000,
        }),
      }),
      signal: "SIGTERM",
      startedAt,
      timeoutMs: 10,
      verifyTokens: ["pult-app.js"],
    });

    expect(result).toMatchObject({ kind: "unverified", reason: "start-time" });
  });

  it("refuses when the start time cannot be read at all", async () => {
    const result = await stopVerifiedProcess({
      killTimeoutMs: 10,
      pid: 4_242,
      processOps: createOps({
        readIdentity: async () => ({
          command: "node /opt/pult/pult-app.js start",
          startedAt: null,
        }),
      }),
      signal: "SIGTERM",
      startedAt,
      timeoutMs: 10,
      verifyTokens: ["pult-app.js"],
    });

    expect(result).toMatchObject({ kind: "unverified", reason: "start-time" });
  });
});
