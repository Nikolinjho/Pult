import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { writePultAppRuntimeFile } from "@pult/config/app-runtime-file";
import { afterEach, describe, expect, it } from "vitest";
import { resolvePultCliRuntimeState } from "../src/launcher.js";

const RUNNING_PID = 5_151;
const ENTRYPOINT_URL = pathToFileURL(
  "/repo/packages/pult-app/dist/pult.js",
).href;
const tempDirs: string[] = [];

async function createDataDir(): Promise<string> {
  const dataDir = await mkdtemp(join(tmpdir(), "pult-cli-endpoint-"));
  tempDirs.push(dataDir);
  return dataDir;
}

async function writeRunningApp(dataDir: string): Promise<void> {
  await writePultAppRuntimeFile({
    dataDir,
    entryPath: "/opt/pult/pult-app-bridge.mjs",
    hostDaemonPort: 42987,
    pid: RUNNING_PID,
    serverUrl: "http://127.0.0.1:42986",
    startedAt: "2026-11-29T08:00:00.000Z",
    surface: "desktop",
    version: "0.51.0",
  });
}

async function resolveCli(args: {
  dataDir: string;
  desktop: boolean;
  env?: NodeJS.ProcessEnv;
}) {
  const runtime = await resolvePultCliRuntimeState({
    desktop: args.desktop,
    entrypointUrl: ENTRYPOINT_URL,
    env: { PULT_DATA_DIR: args.dataDir, ...args.env },
    homeDir: "/home/tester",
    isRunning: (pid) => pid === RUNNING_PID,
  });
  return {
    serverUrl: runtime.env.PULT_SERVER_URL,
    hostDaemonPort: runtime.context.daemonPort,
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })),
  );
});

describe("адрес Пульта для CLI вне треда", () => {
  it("берёт адрес и порт демона у работающего приложения", async () => {
    const dataDir = await createDataDir();
    await writeRunningApp(dataDir);

    expect(await resolveCli({ dataDir, desktop: true })).toEqual({
      serverUrl: "http://127.0.0.1:42986",
      hostDaemonPort: 42987,
    });
    expect(await resolveCli({ dataDir, desktop: false })).toEqual({
      serverUrl: "http://127.0.0.1:42986",
      hostDaemonPort: 42987,
    });
  });

  it("в десктопе без работающего приложения берёт порты десктопа", async () => {
    const dataDir = await createDataDir();

    expect(await resolveCli({ dataDir, desktop: true })).toEqual({
      serverUrl: "http://127.0.0.1:38986",
      hostDaemonPort: 38987,
    });
  });

  it("вне десктопа без работающего приложения оставляет порты pult-app", async () => {
    const dataDir = await createDataDir();

    expect(await resolveCli({ dataDir, desktop: false })).toEqual({
      serverUrl: "http://127.0.0.1:38886",
      hostDaemonPort: 38887,
    });
  });

  it("явные переменные окружения важнее работающего приложения", async () => {
    const dataDir = await createDataDir();
    await writeRunningApp(dataDir);

    expect(
      await resolveCli({
        dataDir,
        desktop: true,
        env: {
          PULT_SERVER_URL: "https://server.example.test",
          PULT_HOST_DAEMON_PORT: "43987",
        },
      }),
    ).toEqual({
      serverUrl: "https://server.example.test",
      hostDaemonPort: 43987,
    });
    expect(
      await resolveCli({
        dataDir,
        desktop: true,
        env: { PULT_SERVER_PORT: "43986" },
      }),
    ).toEqual({
      serverUrl: "http://127.0.0.1:43986",
      hostDaemonPort: 42987,
    });
  });

  it("адрес сервера из config.json важнее работающего приложения", async () => {
    const dataDir = await createDataDir();
    await writeRunningApp(dataDir);
    await writeFile(
      join(dataDir, "config.json"),
      JSON.stringify({ serverUrl: "https://remote.example.test" }),
    );

    expect((await resolveCli({ dataDir, desktop: true })).serverUrl).toBe(
      "https://remote.example.test",
    );
  });
});
