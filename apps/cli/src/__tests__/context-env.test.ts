import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writePultAppRuntimeFile } from "@pult/config/app-runtime-file";
import { LEGACY_ENV_PREFIX } from "@pult/config/legacy-names";
import {
  createCliRuntimeContext,
  requireThreadId,
  requireThreadIdOrSelf,
  resolveContextProjectId,
  resolveContextThreadId,
  resolveContextSnapshot,
  resolveExplicitIdFlag,
  resolveServerUrl,
} from "../context-env.js";

describe("context-env", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "pult-cli-context-"));
    vi.stubEnv("PULT_DATA_DIR", dataDir);
    vi.stubEnv("PULT_PROJECT_ID", undefined);
    vi.stubEnv("PULT_THREAD_ID", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dataDir, { force: true, recursive: true });
  });

  it("не читает легаси-переменные контекста", () => {
    vi.stubEnv(`${LEGACY_ENV_PREFIX}PROJECT_ID`, "project-legacy");
    vi.stubEnv(`${LEGACY_ENV_PREFIX}THREAD_ID`, "thread-legacy");

    expect(resolveContextProjectId()).toBeUndefined();
    expect(resolveContextThreadId()).toBeUndefined();
  });

  it("requires project and thread context when missing", () => {
    expect(() => requireThreadId(undefined)).toThrow(
      "Missing thread ID. Pass <threadId>.",
    );
  });

  it("resolves explicit ID flags without environment fallback", () => {
    vi.stubEnv("PULT_THREAD_ID", "thread-env");

    expect(
      resolveExplicitIdFlag({
        flagName: "--parent-thread",
        value: " thread-parent ",
      }),
    ).toBe("thread-parent");
    expect(
      resolveExplicitIdFlag({
        flagName: "--parent-thread",
        value: "   ",
      }),
    ).toBeUndefined();
    expect(
      resolveExplicitIdFlag({
        flagName: "--parent-thread",
        value: undefined,
      }),
    ).toBeUndefined();
  });

  it("rejects invalid explicit ID flags", () => {
    expect(() =>
      resolveExplicitIdFlag({
        flagName: "--parent-thread",
        value: "thread/invalid",
      }),
    ).toThrow('Invalid ID from --parent-thread: "thread/invalid".');
  });

  it("captures a consistent context snapshot", () => {
    vi.stubEnv("PULT_PROJECT_ID", "proj-1");
    vi.stubEnv("PULT_THREAD_ID", "thread-1");

    expect(resolveContextProjectId()).toBe("proj-1");
    expect(resolveContextThreadId()).toBe("thread-1");
    const snapshot = resolveContextSnapshot();
    expect(snapshot.projectId).toBe("proj-1");
    expect(snapshot.threadId).toBe("thread-1");
    expect(snapshot.serverUrl).toMatch(/^https?:\/\//);
  });

  it("resolves connection settings from one CLI runtime context", () => {
    const context = createCliRuntimeContext({
      cliConfig: {
        PULT_HOST_DAEMON_PORT: 4567,
        PULT_SERVER_URL: "http://server.test",
      },
    });

    expect(resolveServerUrl(context)).toBe("http://server.test");
    expect(resolveContextSnapshot(context).serverUrl).toBe(
      "http://server.test",
    );
  });

  it("по умолчанию подключается к Пульту и учитывает его порт", () => {
    vi.stubEnv("PULT_SERVER_URL", undefined);
    vi.stubEnv("PULT_SERVER_PORT", undefined);
    expect(resolveServerUrl(createCliRuntimeContext())).toBe(
      "http://127.0.0.1:38986",
    );
    vi.stubEnv("PULT_SERVER_PORT", "4567");
    expect(resolveServerUrl(createCliRuntimeContext())).toBe(
      "http://127.0.0.1:4567",
    );
    vi.stubEnv("PULT_SERVER_URL", "https://server.test");
    expect(resolveServerUrl(createCliRuntimeContext())).toBe(
      "https://server.test",
    );
  });

  it("вне треда подключается к работающему приложению из runtime-файла", async () => {
    vi.stubEnv("PULT_SERVER_URL", undefined);
    vi.stubEnv("PULT_SERVER_PORT", undefined);
    vi.stubEnv("PULT_HOST_DAEMON_PORT", undefined);
    await writePultAppRuntimeFile({
      dataDir,
      entryPath: "/opt/pult/pult-app-bridge.mjs",
      hostDaemonPort: 44987,
      pid: process.pid,
      serverUrl: "http://127.0.0.1:44986",
      startedAt: "2026-11-29T08:00:00.000Z",
      surface: "desktop",
      version: "0.51.0",
    });

    expect(createCliRuntimeContext().cliConfig).toEqual({
      PULT_HOST_DAEMON_PORT: 44987,
      PULT_SERVER_URL: "http://127.0.0.1:44986",
    });
  });

  it("resolves --self from PULT_THREAD_ID for thread commands", () => {
    vi.stubEnv("PULT_THREAD_ID", "thread-self");

    expect(requireThreadIdOrSelf(undefined, { self: true })).toBe(
      "thread-self",
    );
  });

  it("rejects combining a thread id with --self for thread commands", () => {
    vi.stubEnv("PULT_THREAD_ID", "thread-self");

    expect(() =>
      requireThreadIdOrSelf("thread-explicit", { self: true }),
    ).toThrow("Cannot combine a thread ID argument with --self.");
  });
});
