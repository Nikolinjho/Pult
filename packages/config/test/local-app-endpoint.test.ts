import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writePultAppRuntimeFile } from "../src/app-runtime-file.js";
import { resolveLocalAppEndpoint } from "../src/cli.js";
import {
  PULT_DESKTOP_HOST_DAEMON_PORT,
  PULT_DESKTOP_SERVER_PORT,
} from "../src/runtime.js";

const RUNNING_PID = 4_242;
const tempDirs: string[] = [];

async function createDataDir(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), "pult-local-endpoint-"));
  tempDirs.push(dataDir);
  return dataDir;
}

async function writeRunningApp(
  dataDir: string,
  record: { serverUrl: string; hostDaemonPort: number },
): Promise<void> {
  await writePultAppRuntimeFile({
    dataDir,
    entryPath: "/opt/pult/pult-app-bridge.mjs",
    hostDaemonPort: record.hostDaemonPort,
    pid: RUNNING_PID,
    serverUrl: record.serverUrl,
    startedAt: "2026-11-29T08:00:00.000Z",
    surface: "desktop",
    version: "0.51.0",
  });
}

function resolve(args: {
  dataDir: string;
  env?: NodeJS.ProcessEnv;
  running?: readonly number[];
}) {
  const running = new Set(args.running ?? [RUNNING_PID]);
  return resolveLocalAppEndpoint({
    dataDir: args.dataDir,
    defaultHostDaemonPort: PULT_DESKTOP_HOST_DAEMON_PORT,
    defaultServerPort: PULT_DESKTOP_SERVER_PORT,
    env: args.env ?? {},
    isRunning: (pid) => running.has(pid),
  });
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })),
  );
});

describe("resolveLocalAppEndpoint", () => {
  it("берёт адрес сервера и порт демона у работающего приложения", async () => {
    const dataDir = await createDataDir();
    await writeRunningApp(dataDir, {
      serverUrl: "http://127.0.0.1:41986",
      hostDaemonPort: 41987,
    });

    expect(resolve({ dataDir })).toEqual({
      serverUrl: "http://127.0.0.1:41986",
      hostDaemonPort: 41987,
    });
  });

  it("без runtime-файла берёт порты десктопа по умолчанию", async () => {
    const dataDir = await createDataDir();

    expect(resolve({ dataDir })).toEqual({
      serverUrl: "http://127.0.0.1:38986",
      hostDaemonPort: 38987,
    });
  });

  it("игнорирует runtime-файл завершившегося приложения", async () => {
    const dataDir = await createDataDir();
    await writeRunningApp(dataDir, {
      serverUrl: "http://127.0.0.1:41986",
      hostDaemonPort: 41987,
    });

    expect(resolve({ dataDir, running: [] })).toEqual({
      serverUrl: "http://127.0.0.1:38986",
      hostDaemonPort: 38987,
    });
  });

  it("для runtime-файла прежней сборки без порта демона берёт порт по умолчанию", async () => {
    const dataDir = await createDataDir();
    await writeFile(
      join(dataDir, "pult-app-runtime.json"),
      JSON.stringify({
        entryPath: "/opt/pult/pult-app-bridge.mjs",
        pid: RUNNING_PID,
        serverUrl: "http://127.0.0.1:41986",
        startedAt: "2026-11-29T08:00:00.000Z",
        surface: "desktop",
        version: "0.50.0",
      }),
    );

    expect(resolve({ dataDir })).toEqual({
      serverUrl: "http://127.0.0.1:41986",
      hostDaemonPort: 38987,
    });
  });

  it("не падает на повреждённом runtime-файле", async () => {
    const dataDir = await createDataDir();
    await writeFile(join(dataDir, "pult-app-runtime.json"), "{not json");

    expect(resolve({ dataDir })).toEqual({
      serverUrl: "http://127.0.0.1:38986",
      hostDaemonPort: 38987,
    });
  });

  it("явные PULT_SERVER_URL и PULT_HOST_DAEMON_PORT важнее работающего приложения", async () => {
    const dataDir = await createDataDir();
    await writeRunningApp(dataDir, {
      serverUrl: "http://127.0.0.1:41986",
      hostDaemonPort: 41987,
    });

    expect(
      resolve({
        dataDir,
        env: {
          PULT_SERVER_URL: "https://server.example.test",
          PULT_SERVER_PORT: "5555",
          PULT_HOST_DAEMON_PORT: "5556",
        },
      }),
    ).toEqual({
      serverUrl: "https://server.example.test",
      hostDaemonPort: 5556,
    });
  });

  it("явный PULT_SERVER_PORT важнее работающего приложения", async () => {
    const dataDir = await createDataDir();
    await writeRunningApp(dataDir, {
      serverUrl: "http://127.0.0.1:41986",
      hostDaemonPort: 41987,
    });

    expect(resolve({ dataDir, env: { PULT_SERVER_PORT: "5555" } })).toEqual({
      serverUrl: "http://127.0.0.1:5555",
      hostDaemonPort: 41987,
    });
  });

  it("отвергает неверный явный порт", async () => {
    const dataDir = await createDataDir();

    expect(() =>
      resolve({ dataDir, env: { PULT_HOST_DAEMON_PORT: "not-a-port" } }),
    ).toThrow("PULT_HOST_DAEMON_PORT must be a valid TCP port");
  });
});
