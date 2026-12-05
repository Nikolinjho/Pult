import { join, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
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
