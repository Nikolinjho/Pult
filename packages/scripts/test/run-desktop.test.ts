import { join, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { LEGACY_ENV_PREFIX } from "@pult/config/legacy-names";
import { resolveDevInstanceConfig } from "@pult/config/runtime";
import {
  createDesktopPackageCommand,
  createDesktopRunCommand,
  resolveDesktopLaunchMode,
  resolveDesktopPackageTask,
  resolveDesktopUserDataDir,
  toDesktopLaunchProcessEnv,
} from "../src/commands/run-desktop.js";

const config = resolveDevInstanceConfig({
  homeDir: "/Users/tester",
  repoRoot: "/Users/tester/checkouts/pult",
});

describe("desktop launch mode", () => {
  it("defaults to the installed data directory and rejects unknown arguments", () => {
    expect(resolveDesktopLaunchMode([])).toBe("prod");
    expect(resolveDesktopLaunchMode(["--worktree"])).toBe("worktree");
    expect(() => resolveDesktopLaunchMode(["--worktre"])).toThrow(
      /Unknown arguments: --worktre/u,
    );
    expect(() => resolveDesktopLaunchMode(["--worktree", "--extra"])).toThrow(
      /Unknown arguments/u,
    );
  });
});

describe("desktop packaging task", () => {
  it("selects the platform packaging task and refuses unsupported platforms", () => {
    expect(resolveDesktopPackageTask("darwin")).toBe("package");
    expect(() => resolveDesktopPackageTask("linux")).toThrow(
      /supported on macOS/u,
    );
    expect(() => resolveDesktopPackageTask("win32")).toThrow(
      /supported on macOS/u,
    );
    expect(() => resolveDesktopPackageTask("freebsd")).toThrow(
      /supported on macOS/u,
    );
    expect(createDesktopPackageCommand("darwin").args).toEqual(
      expect.arrayContaining(["run", "package", "--filter=@pult/desktop"]),
    );
  });

  it("runs the packaged app from the desktop package directory", () => {
    const command = createDesktopRunCommand();
    expect(command.cwd.endsWith(`${sep}${join("apps", "desktop")}`)).toBe(true);
    expect(
      command.args[0]?.endsWith(
        `${sep}${join("scripts", "run-packaged-app.mjs")}`,
      ),
    ).toBe(true);
  });
});

describe("desktop launch environment", () => {
  it("isolates the worktree launch onto this checkout's data directory and ports", () => {
    const env = toDesktopLaunchProcessEnv({
      baseEnv: {
        PULT_DATA_DIR: "/Users/tester/.pult",
        PULT_DEV_APP_PORT: "5173",
        PULT_TELEMETRY: "true",
        NODE_ENV: "development",
        OPENAI_API_KEY: "test-key",
      },
      config,
      mode: "worktree",
    });

    expect(env).toMatchObject({
      PULT_DATA_DIR: config.dataDir,
      PULT_DESKTOP_DEV_ICON: "1",
      PULT_DESKTOP_OPEN_DEVTOOLS: "0",
      PULT_DESKTOP_USER_DATA_DIR: join(config.dataDir, "desktop"),
      [`${LEGACY_ENV_PREFIX}HOST_DAEMON_PORT`]: String(
        config.ports.hostDaemonPort,
      ),
      PULT_HOST_DAEMON_PORT: String(config.ports.hostDaemonPort),
      [`${LEGACY_ENV_PREFIX}SERVER_PORT`]: String(config.ports.serverPort),
      PULT_SERVER_PORT: String(config.ports.serverPort),
      PULT_QUERY_PLAN_AUDIT: "1",
      PULT_SKIP_ONBOARDING: "1",
      PULT_TELEMETRY: "false",
      NODE_ENV: "production",
      OPENAI_API_KEY: "test-key",
    });
    expect(env.PULT_DATA_DIR).not.toBe("/Users/tester/.pult");
    expect(env.PULT_SERVER_PORT).not.toBe("38886");
    expect(env.PULT_DEV_APP_PORT).toBeUndefined();
  });

  it("preserves an explicit Electron user data directory", () => {
    const userDataDir = "/tmp/pult-desktop-profile";
    const env = toDesktopLaunchProcessEnv({
      baseEnv: { PULT_DESKTOP_USER_DATA_DIR: ` ${userDataDir} ` },
      config,
      mode: "worktree",
    });

    expect(env.PULT_DESKTOP_USER_DATA_DIR).toBe(resolve(userDataDir));
    expect(
      resolveDesktopUserDataDir(
        { PULT_DESKTOP_USER_DATA_DIR: "relative-profile" },
        config,
      ),
    ).toBe(join(process.cwd(), "relative-profile"));
  });

  it("lets an explicit onboarding choice survive the worktree default", () => {
    const env = toDesktopLaunchProcessEnv({
      baseEnv: { PULT_SKIP_ONBOARDING: "0" },
      config,
      mode: "worktree",
    });

    expect(env.PULT_SKIP_ONBOARDING).toBe("0");
  });

  it("lets an explicit devtools choice survive the worktree default", () => {
    const env = toDesktopLaunchProcessEnv({
      baseEnv: { PULT_DESKTOP_OPEN_DEVTOOLS: "1" },
      config,
      mode: "worktree",
    });

    expect(env.PULT_DESKTOP_OPEN_DEVTOOLS).toBe("1");
  });

  it("leaves the installed data directory and ports alone without --worktree", () => {
    const env = toDesktopLaunchProcessEnv({
      baseEnv: { NODE_ENV: "development", OPENAI_API_KEY: "test-key" },
      config,
      mode: "prod",
    });

    expect(env.PULT_DATA_DIR).toBeUndefined();
    expect(env.PULT_SERVER_PORT).toBeUndefined();
    expect(env.PULT_HOST_DAEMON_PORT).toBeUndefined();
    expect(env.PULT_DESKTOP_USER_DATA_DIR).toBeUndefined();
    expect(env.PULT_SKIP_ONBOARDING).toBeUndefined();
    expect(env).toMatchObject({
      PULT_DESKTOP_OPEN_DEVTOOLS: "0",
      NODE_ENV: "production",
      OPENAI_API_KEY: "test-key",
    });
  });
});
