import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  resolveDevInstanceConfig,
  resolveInheritedDevSkillsRootPaths,
  toDevProcessEnv,
} from "@pult/config/runtime";
import { makeTempDir } from "@pult/test-helpers";
import {
  createStartWorktreeCommand,
  resolveDevCloud,
  resolveDevLaunchMode,
  STAGING_CLOUD_URL,
  toDevLaunchProcessEnv,
} from "../src/commands/run-dev.js";
import { migrateLegacyDevData } from "../src/lib/legacy-dev-data-migration.js";
import { LEGACY_DB_FILE_NAMES } from "@pult/config/legacy-names";
import {
  expectedDevDataDir,
  expectedDevInstanceId,
  expectedDevPorts,
  expectedDevServerUrl,
} from "./dev-instance-expectations.js";

async function pathExists(pathToCheck: string): Promise<boolean> {
  try {
    await fs.access(pathToCheck);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

const [LEGACY_DB_FILE] = LEGACY_DB_FILE_NAMES;

describe("run-dev", () => {
  it("derives stable data and ports from a managed checkout", () => {
    const homeDir = "/Users/tester";
    const repoRoot = "/Users/tester/.bb-dev/projects/env_q7e5i54kxt/pult";
    const config = resolveDevInstanceConfig({ homeDir, repoRoot });

    expect(config.instanceId).toBe(
      expectedDevInstanceId({ homeDir, repoRoot }),
    );
    expect(config.dataDir).toBe(expectedDevDataDir({ homeDir, repoRoot }));
    expect(config.ports).toEqual(expectedDevPorts(repoRoot));
    expect(config.serverUrl).toBe(expectedDevServerUrl(repoRoot));
    expect(new Set(Object.values(config.ports))).toHaveLength(5);
    expect(Object.values(config.ports)).not.toContain(5173);
    expect(Object.values(config.ports)).not.toContain(3334);
    expect(Object.values(config.ports)).not.toContain(3002);
    expect(Object.values(config.ports)).not.toContain(38886);
    expect(Object.values(config.ports)).not.toContain(38887);
  });

  it("keeps Cloud gateway ports out of the worker band and packaged ports", () => {
    const rootsByOffset = new Map([
      [0, "/repo/port-13604"],
      [1, "/repo/port-3079"],
      [3886, "/repo/port-3186"],
      [3887, "/repo/port-6427"],
      [7998, "/repo/port-57923"],
      [7999, "/repo/port-7517"],
    ]);
    const portsByOffset = new Map(
      [...rootsByOffset].map(([offset, repoRoot]) => [
        offset,
        resolveDevInstanceConfig({ homeDir: "/Users/tester", repoRoot }).ports,
      ]),
    );

    expect(portsByOffset.get(3886)?.cloudPort).toBe(59000);
    expect(portsByOffset.get(3887)?.cloudPort).toBe(59001);
    expect(portsByOffset.get(7998)?.cloudPort).toBe(42998);
    expect(portsByOffset.get(7999)?.cloudPort).toBe(42999);
    expect(portsByOffset.get(0)?.cloudWorkerPort).toBe(43000);
    expect(portsByOffset.get(1)?.cloudWorkerPort).toBe(43001);
    expect(
      new Set(
        [...portsByOffset.values()].flatMap(
          ({ cloudPort, cloudWorkerPort }) => [cloudPort, cloudWorkerPort],
        ),
      ),
    ).toHaveLength(rootsByOffset.size * 2);
  });

  it("uses the home-relative checkout path for non-managed checkout paths", () => {
    const homeDir = "/Users/tester";
    const repoRoot = "/Users/tester/src/work/pult-feature-copy";

    const config = resolveDevInstanceConfig({ homeDir, repoRoot });

    expect(config.instanceId).toBe(
      expectedDevInstanceId({ homeDir, repoRoot }),
    );
  });

  it("overrides instance selectors while preserving unrelated environment", () => {
    const config = resolveDevInstanceConfig({
      homeDir: "/Users/tester",
      repoRoot: "/Users/tester/.bb-dev/projects/env_q7e5i54kxt/pult",
    });
    const baseEnv: NodeJS.ProcessEnv = {
      PULT_DATA_DIR: "/Users/tester/.bb-dev",
      PULT_SERVER_PORT: "3334",
      NODE_ENV: "production",
      OPENAI_API_KEY: "test-key",
    };

    const env = toDevProcessEnv({ baseEnv, config });

    expect(env.OPENAI_API_KEY).toBe("test-key");
    expect(env.NODE_ENV).toBe("development");
    expect(env.PULT_DATA_DIR).toBe(config.dataDir);
    expect(env.PULT_SERVER_PORT).toBe(String(config.ports.serverPort));
    expect(env.PULT_SERVER_URL).toBe(config.serverUrl);
    expect(env.PULT_HOST_DAEMON_PORT).toBe(String(config.ports.hostDaemonPort));
    expect(env.PULT_DEV_APP_PORT).toBe(String(config.ports.appPort));
    expect(env.PULT_DEV_CONNECT_BASE_URL).toBe(
      `http://pult.localhost:${config.ports.cloudPort}`,
    );
  });

  it("inherits parent Pult skills for managed worktree dev apps", () => {
    const homeDir = path.resolve("/Users/tester");
    const repoRoot = path.join(
      homeDir,
      ".bb-dev/code-pult-abc123/worktrees/env_feature/pult",
    );
    const config = resolveDevInstanceConfig({
      homeDir,
      repoRoot,
    });

    const inheritedSkillsRootPaths = [
      path.join(homeDir, ".bb-dev", "code-pult-abc123", "skills"),
      path.join(homeDir, ".local", "share", "pult", "skills"),
    ];
    expect(resolveInheritedDevSkillsRootPaths({ homeDir, repoRoot })).toEqual(
      inheritedSkillsRootPaths,
    );
    expect(toDevProcessEnv({ baseEnv: {}, config })).toMatchObject({
      PULT_INHERITED_SKILLS_ROOTS: inheritedSkillsRootPaths.join(
        path.delimiter,
      ),
    });
  });

  it("dedupes inherited Pult skills for prod-managed worktree dev apps", () => {
    const homeDir = path.resolve("/Users/tester");
    const repoRoot = path.join(
      homeDir,
      ".local/share/pult/worktrees/env_feature/pult",
    );
    const config = resolveDevInstanceConfig({
      homeDir,
      repoRoot,
    });

    expect(resolveInheritedDevSkillsRootPaths({ homeDir, repoRoot })).toEqual([
      path.join(homeDir, ".local", "share", "pult", "skills"),
    ]);
    expect(toDevProcessEnv({ baseEnv: {}, config })).toMatchObject({
      PULT_INHERITED_SKILLS_ROOTS: path.join(
        homeDir,
        ".local",
        "share",
        "pult",
        "skills",
      ),
    });
  });

  it("inherits prod Pult skills for ordinary checkout dev apps", () => {
    const homeDir = path.resolve("/Users/tester");
    const repoRoot = path.join(homeDir, "src", "pult");
    const config = resolveDevInstanceConfig({
      homeDir,
      repoRoot,
    });

    expect(resolveInheritedDevSkillsRootPaths({ homeDir, repoRoot })).toEqual([
      path.join(homeDir, ".local", "share", "pult", "skills"),
    ]);
    expect(toDevProcessEnv({ baseEnv: {}, config })).toMatchObject({
      PULT_INHERITED_SKILLS_ROOTS: path.join(
        homeDir,
        ".local",
        "share",
        "pult",
        "skills",
      ),
    });
  });

  it("strips parent thread context from dev child processes", () => {
    const config = resolveDevInstanceConfig({
      homeDir: "/Users/tester",
      repoRoot: "/Users/tester/src/pult",
    });
    const baseEnv: NodeJS.ProcessEnv = {
      PULT_ENVIRONMENT_ID: "env_parent",
      PULT_PROJECT_ID: "proj_parent",
      PULT_THREAD_ID: "thr_parent",
      PULT_THREAD_STORAGE: "/Users/tester/.pult/thread-storage/thr_parent",
    };

    const env = toDevProcessEnv({ baseEnv, config });

    expect(env.PULT_ENVIRONMENT_ID).toBeUndefined();
    expect(env.PULT_THREAD_ID).toBeUndefined();
    expect(env.PULT_THREAD_STORAGE).toBeUndefined();
    expect(env.PULT_PROJECT_ID).toBe("proj_parent");
  });

  it("passes the account pool marker to a nested dev server", () => {
    const config = resolveDevInstanceConfig({
      homeDir: "/Users/tester",
      repoRoot: "/Users/tester/src/pult",
    });
    const baseEnv: NodeJS.ProcessEnv = {
      PULT_ACCOUNT_POOL_PARENT_URL:
        "http://127.0.0.1:38886/api/v1/plugins/account-pool/http",
      PULT_ACCOUNT_POOL_PARENT_TOKEN: "parent-hub-token",
      ANTHROPIC_BASE_URL:
        "http://127.0.0.1:38886/api/v1/plugins/account-pool/http",
      ANTHROPIC_AUTH_TOKEN: "parent-hub-token",
    };

    const env = toDevProcessEnv({ baseEnv, config });

    expect(env.PULT_ACCOUNT_POOL_PARENT_URL).toBe(
      "http://127.0.0.1:38886/api/v1/plugins/account-pool/http",
    );
    expect(env.PULT_ACCOUNT_POOL_PARENT_TOKEN).toBe("parent-hub-token");
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe("parent-hub-token");
    expect(env.PULT_SERVER_URL).toBe(config.serverUrl);
  });

  it("runs the production-style source launcher for worktree start", () => {
    const command = createStartWorktreeCommand();
    expect(createStartWorktreeCommand(false, true).args).toContain(
      "--perf-diagnostics",
    );

    expect(command.command).toBe(process.execPath);
    expect(command.args).toEqual([
      "--conditions=source",
      "--import",
      "tsx",
      path.resolve(import.meta.dirname, "../../..", "scripts/start-pult.mjs"),
      "--worktree-runtime-policy",
    ]);
  });

  it("accepts only the supported dev launch mode", () => {
    expect(resolveDevLaunchMode([])).toBe("vite");
    expect(resolveDevLaunchMode(["--worktree"])).toBe("worktree");
    expect(() => resolveDevLaunchMode(["--watch"])).toThrow(
      "Expected no arguments, --staging, or --worktree",
    );
  });

  it("points Pult account and Connect at staging only for pnpm dev --staging", () => {
    const config = resolveDevInstanceConfig({
      homeDir: "/Users/tester",
      repoRoot: "/Users/tester/src/pult",
    });

    expect(resolveDevCloud({ staging: false, mode: "vite" })).toBe("local");
    expect(resolveDevCloud({ staging: true, mode: "vite" })).toBe("staging");
    expect(() => resolveDevCloud({ staging: true, mode: "worktree" })).toThrow(
      "--staging is supported by pnpm dev only",
    );
    expect(
      toDevLaunchProcessEnv({
        baseEnv: {},
        cloud: "staging",
        config,
        mode: "vite",
      }).PULT_DEV_CONNECT_BASE_URL,
    ).toBe(STAGING_CLOUD_URL);
    expect(
      toDevLaunchProcessEnv({
        baseEnv: { PULT_DEV_CONNECT_BASE_URL: STAGING_CLOUD_URL },
        cloud: "local",
        config,
        mode: "vite",
      }).PULT_DEV_CONNECT_BASE_URL,
    ).toBe(`http://pult.localhost:${config.ports.cloudPort}`);
  });

  it.each(["vite", "worktree"] as const)(
    "preserves an explicit onboarding override in %s mode",
    (mode) => {
      const config = resolveDevInstanceConfig({
        homeDir: "/Users/tester",
        repoRoot: "/Users/tester/src/pult",
      });
      const env = toDevLaunchProcessEnv({
        baseEnv: { PULT_SKIP_ONBOARDING: "0" },
        cloud: "local",
        config,
        mode,
      });

      expect(env.PULT_SKIP_ONBOARDING).toBe("0");
    },
  );

  it("uses production serving with checkout-specific dev selectors", () => {
    const config = resolveDevInstanceConfig({
      homeDir: "/Users/tester",
      repoRoot: "/Users/tester/src/pult",
    });

    const env = toDevLaunchProcessEnv({
      baseEnv: {
        PULT_DATA_DIR: "/Users/tester/.pult",
        PULT_DEV_APP_PORT: "5173",
        PULT_TELEMETRY: "true",
        NODE_ENV: "development",
        OPENAI_API_KEY: "test-key",
      },
      cloud: "local",
      config,
      mode: "worktree",
    });

    expect(env).toMatchObject({
      PULT_DATA_DIR: config.dataDir,
      PULT_HOST_DAEMON_PORT: String(config.ports.hostDaemonPort),
      PULT_SERVER_PORT: String(config.ports.serverPort),
      PULT_SERVER_URL: config.serverUrl,
      PULT_QUERY_PLAN_AUDIT: "1",
      PULT_SKIP_ONBOARDING: "1",
      PULT_TELEMETRY: "false",
      NODE_ENV: "production",
      OPENAI_API_KEY: "test-key",
    });
    expect(env.PULT_DEV_APP_PORT).toBeUndefined();
  });

  it("migrates legacy flat dev data into the checkout instance", async () => {
    const homeDir = await makeTempDir("pult-dev-home-");
    const legacyDataDir = path.join(homeDir, ".bb-dev");
    const config = resolveDevInstanceConfig({
      homeDir,
      repoRoot: path.join(homeDir, "src", "pult"),
    });
    await fs.mkdir(path.join(legacyDataDir, "logs"), { recursive: true });
    await fs.mkdir(path.join(legacyDataDir, "attachments", "proj_test"), {
      recursive: true,
    });
    await fs.mkdir(path.join(legacyDataDir, "worktrees", "env_old", "pult"), {
      recursive: true,
    });
    await fs.mkdir(path.join(legacyDataDir, "dev-supervisors"), {
      recursive: true,
    });
    await fs.writeFile(path.join(legacyDataDir, LEGACY_DB_FILE), "db", "utf8");
    await fs.writeFile(
      path.join(legacyDataDir, `${LEGACY_DB_FILE}.backup-20260515-160305`),
      "backup",
      "utf8",
    );
    await fs.writeFile(
      path.join(legacyDataDir, "auth-secret"),
      "secret",
      "utf8",
    );
    await fs.writeFile(
      path.join(legacyDataDir, "attachments", "proj_test", "screenshot.png"),
      "image",
      "utf8",
    );
    await fs.writeFile(path.join(legacyDataDir, "daemon.lock"), "lock", "utf8");
    await fs.writeFile(
      path.join(legacyDataDir, "dev-supervisors", "server.pid"),
      "not-a-pid",
      "utf8",
    );
    const output = { write: vi.fn() };

    const result = await migrateLegacyDevData({ config, output });

    expect(result).toEqual({
      migratedEntries: [
        "attachments",
        "auth-secret",
        LEGACY_DB_FILE,
        `${LEGACY_DB_FILE}.backup-20260515-160305`,
        "logs",
      ],
    });
    await expect(
      fs.readFile(path.join(config.dataDir, LEGACY_DB_FILE), "utf8"),
    ).resolves.toBe("db");
    await expect(
      fs.readFile(path.join(config.dataDir, "auth-secret"), "utf8"),
    ).resolves.toBe("secret");
    await expect(
      fs.readFile(
        path.join(config.dataDir, "attachments", "proj_test", "screenshot.png"),
        "utf8",
      ),
    ).resolves.toBe("image");
    await expect(
      fs.access(path.join(legacyDataDir, "worktrees", "env_old", "pult")),
    ).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(legacyDataDir, "dev-supervisors", "server.pid")),
    ).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(legacyDataDir, "daemon.lock")),
    ).resolves.toBeUndefined();
    expect(output.write).toHaveBeenCalledWith(
      expect.stringContaining(
        `Migrated legacy dev data into ${config.dataDir}`,
      ),
    );
  });

  it("skips migration when the target instance already has data", async () => {
    const homeDir = await makeTempDir("pult-dev-home-");
    const legacyDataDir = path.join(homeDir, ".bb-dev");
    const config = resolveDevInstanceConfig({
      homeDir,
      repoRoot: path.join(homeDir, "src", "pult"),
    });
    await fs.mkdir(legacyDataDir, { recursive: true });
    await fs.mkdir(config.dataDir, { recursive: true });
    await fs.writeFile(
      path.join(legacyDataDir, LEGACY_DB_FILE),
      "legacy",
      "utf8",
    );
    await fs.writeFile(
      path.join(config.dataDir, LEGACY_DB_FILE),
      "target",
      "utf8",
    );

    await expect(migrateLegacyDevData({ config })).resolves.toEqual({
      migratedEntries: [],
      skippedReason: "target-exists",
    });
    await expect(
      fs.readFile(path.join(legacyDataDir, LEGACY_DB_FILE), "utf8"),
    ).resolves.toBe("legacy");
    await expect(
      fs.readFile(path.join(config.dataDir, LEGACY_DB_FILE), "utf8"),
    ).resolves.toBe("target");
  });

  it("skips migration when legacy dev data is absent", async () => {
    const homeDir = await makeTempDir("pult-dev-home-");
    const config = resolveDevInstanceConfig({
      homeDir,
      repoRoot: path.join(homeDir, "src", "pult"),
    });

    await expect(migrateLegacyDevData({ config })).resolves.toEqual({
      migratedEntries: [],
      skippedReason: "legacy-data-not-found",
    });
    expect(await pathExists(config.dataDir)).toBe(false);
  });

  it("skips migration when legacy dev data has no migratable entries", async () => {
    const homeDir = await makeTempDir("pult-dev-home-");
    const legacyDataDir = path.join(homeDir, ".bb-dev");
    const config = resolveDevInstanceConfig({
      homeDir,
      repoRoot: path.join(homeDir, "src", "pult"),
    });
    await fs.mkdir(legacyDataDir, { recursive: true });
    await fs.writeFile(path.join(legacyDataDir, "daemon.lock"), "lock", "utf8");

    await expect(migrateLegacyDevData({ config })).resolves.toEqual({
      migratedEntries: [],
      skippedReason: "legacy-data-empty",
    });
    expect(await pathExists(config.dataDir)).toBe(false);
  });

  it("rolls back already moved entries when migration rename fails", async () => {
    const homeDir = await makeTempDir("pult-dev-home-");
    const legacyDataDir = path.join(homeDir, ".bb-dev");
    const config = resolveDevInstanceConfig({
      homeDir,
      repoRoot: path.join(homeDir, "src", "pult"),
    });
    await fs.mkdir(legacyDataDir, { recursive: true });
    await fs.writeFile(
      path.join(legacyDataDir, "auth-secret"),
      "secret",
      "utf8",
    );
    await fs.writeFile(path.join(legacyDataDir, LEGACY_DB_FILE), "db", "utf8");
    const renameCalls: string[] = [];
    const renameWithInjectedFailure = vi.fn(
      async (sourcePath: string, targetPath: string): Promise<void> => {
        renameCalls.push(path.basename(sourcePath));
        if (renameCalls.length === 1) {
          await fs.rename(sourcePath, targetPath);
          return;
        }

        throw new Error("injected rename failure");
      },
    );

    await expect(
      migrateLegacyDevData({
        config,
        dependencies: {
          rename: renameWithInjectedFailure,
        },
      }),
    ).rejects.toThrow("injected rename failure");

    expect(renameCalls).toEqual(["auth-secret", LEGACY_DB_FILE]);
    await expect(
      fs.readFile(path.join(legacyDataDir, "auth-secret"), "utf8"),
    ).resolves.toBe("secret");
    await expect(
      fs.readFile(path.join(legacyDataDir, LEGACY_DB_FILE), "utf8"),
    ).resolves.toBe("db");
    expect(await pathExists(config.dataDir)).toBe(false);
  });

  it("does not migrate legacy data while a legacy dev supervisor is running", async () => {
    const homeDir = await makeTempDir("pult-dev-home-");
    const legacyDataDir = path.join(homeDir, ".bb-dev");
    const config = resolveDevInstanceConfig({
      homeDir,
      repoRoot: path.join(homeDir, "src", "pult"),
    });
    await fs.mkdir(path.join(legacyDataDir, "dev-supervisors"), {
      recursive: true,
    });
    await fs.writeFile(path.join(legacyDataDir, LEGACY_DB_FILE), "db", "utf8");
    await fs.writeFile(
      path.join(legacyDataDir, "dev-supervisors", "server.pid"),
      `${process.pid}\n`,
      "utf8",
    );

    await expect(migrateLegacyDevData({ config })).resolves.toEqual({
      migratedEntries: [],
      skippedReason: "legacy-dev-process-running",
    });
    await expect(
      fs.readFile(path.join(legacyDataDir, LEGACY_DB_FILE), "utf8"),
    ).resolves.toBe("db");
    expect(await pathExists(config.dataDir)).toBe(false);
  });
});
