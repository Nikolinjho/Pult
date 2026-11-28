import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  beforeEach(() => {
    vi.stubEnv("PULT_PROJECT_ID", undefined);
    vi.stubEnv("PULT_THREAD_ID", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("читает легаси-переменные контекста, если текущих нет", () => {
    vi.stubEnv("PULT_SERVER_URL", undefined);
    vi.stubEnv("PULT_SERVER_PORT", undefined);
    vi.stubEnv(`${LEGACY_ENV_PREFIX}PROJECT_ID`, "project-legacy");
    vi.stubEnv(`${LEGACY_ENV_PREFIX}THREAD_ID`, "thread-legacy");
    vi.stubEnv(`${LEGACY_ENV_PREFIX}SERVER_URL`, "http://127.0.0.1:41000");

    expect(resolveContextProjectId()).toBe("project-legacy");
    expect(resolveContextThreadId()).toBe("thread-legacy");
    expect(resolveServerUrl(createCliRuntimeContext())).toBe(
      "http://127.0.0.1:41000",
    );
  });

  it("текущие переменные контекста важнее легаси", () => {
    vi.stubEnv("PULT_THREAD_ID", "thread-current");
    vi.stubEnv(`${LEGACY_ENV_PREFIX}THREAD_ID`, "thread-legacy");

    expect(resolveContextThreadId()).toBe("thread-current");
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
