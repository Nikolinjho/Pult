import { afterEach, describe, expect, it, vi } from "vitest";
import { LEGACY_ENV_PREFIX } from "@pult/config/legacy-names";
import {
  buildProviderCliEnv,
  withoutBridgeRuntimeEnv,
  withoutThreadIdentityEnv,
} from "./bridge-runtime-env.js";

const platform = process.platform;

afterEach(() => {
  vi.unstubAllEnvs();
  Object.defineProperty(process, "platform", { value: platform });
});

describe("bridge runtime env", () => {
  it("removes bridge-only Electron runtime flags from child env", () => {
    const sourceEnv = {
      ELECTRON_RUN_AS_NODE: "1",
      PATH: "/usr/bin",
      PULT_THREAD_ID: "thr_123",
    };

    expect(withoutBridgeRuntimeEnv(sourceEnv)).toEqual({
      PATH: "/usr/bin",
      PULT_THREAD_ID: "thr_123",
    });
    expect(sourceEnv.ELECTRON_RUN_AS_NODE).toBe("1");
  });

  it("keeps the record-mode directory out of provider children", () => {
    expect(
      withoutBridgeRuntimeEnv({
        PULT_PROVIDER_BRIDGE_RECORD_DIR: "/tmp/recordings/codex",
        PULT_CLI: "/usr/local/bin/pult",
      }),
    ).toEqual({ PULT_CLI: "/usr/local/bin/pult" });
  });
});

describe("buildProviderCliEnv", () => {
  it("replaces an inherited Windows variable whatever its case", () => {
    vi.stubEnv("Path", "C:\\Windows");
    Object.defineProperty(process, "platform", { value: "win32" });

    const env = buildProviderCliEnv({ PATH: "C:\\thread\\bin" });

    expect(
      Object.entries(env).filter(([name]) => name.toUpperCase() === "PATH"),
    ).toEqual([["PATH", "C:\\thread\\bin"]]);
  });
});

describe("withoutThreadIdentityEnv", () => {
  it("убирает идентичность треда вместе с легаси-двойниками", () => {
    expect(
      withoutThreadIdentityEnv({
        PATH: "/usr/bin",
        PULT_THREAD_ID: "thr_1",
        [`${LEGACY_ENV_PREFIX}THREAD_ID`]: "thr_1",
        [`${LEGACY_ENV_PREFIX}THREAD_STORAGE`]: "/tmp/thr_1",
        [`${LEGACY_ENV_PREFIX}SERVER_URL`]: "http://127.0.0.1:3334",
      }),
    ).toEqual({
      PATH: "/usr/bin",
      [`${LEGACY_ENV_PREFIX}SERVER_URL`]: "http://127.0.0.1:3334",
    });
  });
});
