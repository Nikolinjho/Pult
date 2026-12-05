import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadCliConfig } from "../src/cli.js";
import { loadCommonConfig } from "../src/common.js";
import { loadDatabaseConfig } from "../src/database.js";
import { loadDevAppConfig } from "../src/dev-app.js";
import { loadHostDaemonEntrypointConfig } from "../src/host-daemon-entrypoint.js";
import {
  loadHostDaemonConfig,
  loadHostDaemonConnectionConfig,
  loadHostDaemonStartConfig,
} from "../src/host-daemon.js";
import { loadLoggerConfig } from "../src/logger.js";
import {
  resolveConfiguredDataDir,
  parsePortValue,
  resolveDataDirDatabasePath,
  resolvePortFromEnv,
  resolveProdDataDir,
  resolveRuntimeDataDir,
} from "../src/runtime.js";
import { loadServerPortConfig } from "../src/server-port.js";
import { loadServerConfig } from "../src/server.js";
import { loadViteDevConfig } from "../src/vite-dev.js";

async function importConfigModules(): Promise<void> {
  vi.resetModules();
  await Promise.all([
    import("../src/cli.js"),
    import("../src/common.js"),
    import("../src/database.js"),
    import("../src/dev-app.js"),
    import("../src/host-daemon-entrypoint.js"),
    import("../src/host-daemon.js"),
    import("../src/logger.js"),
    import("../src/objects.js"),
    import("../src/server-port.js"),
    import("../src/server-url.js"),
    import("../src/server.js"),
    import("../src/vite-dev.js"),
  ]);
}

function createServerRuntimeEnv(
  overrides: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  return {
    PULT_DATA_DIR: "/tmp/pult-data",
    PULT_HOST_DAEMON_PORT: "5555",
    PULT_SERVER_PORT: "4444",
    NODE_ENV: "development",
    ...overrides,
  };
}

function createHostDaemonRuntimeEnv(
  overrides: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  return {
    PULT_HOST_DAEMON_PORT: "5555",
    PULT_SERVER_URL: "http://localhost:4444",
    NODE_ENV: "development",
    ...overrides,
  };
}

describe("config module boundaries", () => {
  it("does not validate environment at import time", async () => {
    await expect(importConfigModules()).resolves.toBeUndefined();
  });
});

describe("common config", () => {
  it("uses the production data dir default in production", () => {
    expect(
      loadCommonConfig({
        env: {
          NODE_ENV: "production",
        },
        homeDir: "/Users/tester",
      }).PULT_DATA_DIR,
    ).toBe(path.normalize("/Users/tester/.local/share/pult"));
  });

  it("requires repoRoot or PULT_DATA_DIR for development data dir resolution", () => {
    expect(() =>
      loadCommonConfig({
        env: {
          NODE_ENV: "development",
        },
        homeDir: "/Users/tester",
      }),
    ).toThrow("repoRoot is required to resolve development PULT_DATA_DIR");
  });

  it("resolves development defaults from the checkout instance", () => {
    const homeDir = "/Users/tester";
    const repoRoot = "/Users/tester/src/pult";

    expect(
      loadCommonConfig({
        env: {
          NODE_ENV: "development",
        },
        homeDir,
        repoRoot,
      }).PULT_DATA_DIR,
    ).toBe(path.normalize("/Users/tester/.pult-dev/src-pult-3aa9cafa7ce7"));
  });

  it("expands home-directory overrides for PULT_DATA_DIR", () => {
    expect(
      loadCommonConfig({
        env: {
          PULT_DATA_DIR: "~/custom-pult",
          NODE_ENV: "production",
        },
      }).PULT_DATA_DIR,
    ).toBe(path.join(os.homedir(), "custom-pult"));
  });

  it.runIf(process.platform === "win32")(
    "expands a home-directory override written with a backslash on Windows",
    () => {
      expect(
        loadCommonConfig({
          env: {
            PULT_DATA_DIR: "~\\custom-pult",
            NODE_ENV: "production",
          },
        }).PULT_DATA_DIR,
      ).toBe(path.join(os.homedir(), "custom-pult"));
    },
  );

  it("rejects whitespace-only PULT_DATA_DIR overrides", () => {
    expect(() =>
      loadCommonConfig({
        env: {
          PULT_DATA_DIR: "   ",
          NODE_ENV: "production",
        },
      }),
    ).toThrow("PULT_DATA_DIR must not be empty");
  });

  it("rejects unsupported PULT_LOG_LEVEL overrides", () => {
    expect(() =>
      loadCommonConfig({
        env: {
          PULT_LOG_LEVEL: "bogus",
          NODE_ENV: "production",
        },
      }),
    ).toThrow(/PULT_LOG_LEVEL/u);
  });
});

describe("data-dir helpers", () => {
  it("каталог по умолчанию — ~/.local/share/pult", () => {
    const homeDir = "/Users/tester";
    const expected = path.join(homeDir, ".local", "share", "pult");

    expect(resolveProdDataDir({ homeDir })).toBe(expected);
    expect(resolveRuntimeDataDir({ env: {}, homeDir, mode: "prod" })).toBe(
      expected,
    );
    expect(resolveDataDirDatabasePath({ dataDir: expected })).toBe(
      path.join(expected, "pult.db"),
    );
  });

  it("expands a bare home-directory override", () => {
    expect(
      resolveConfiguredDataDir({
        defaultDataDir: path.join(os.homedir(), ".pult"),
        env: {
          PULT_DATA_DIR: "~",
        },
        homeDir: os.homedir(),
      }),
    ).toBe(os.homedir());
  });

  it("rejects whitespace-only data dir overrides", () => {
    expect(() =>
      resolveConfiguredDataDir({
        defaultDataDir: path.join(os.homedir(), ".pult"),
        env: {
          PULT_DATA_DIR: " ",
        },
        homeDir: os.homedir(),
      }),
    ).toThrow("PULT_DATA_DIR must not be empty");
  });

  it("resolves development defaults from the current checkout instance", () => {
    const homeDir = "/Users/tester";
    const repoRoot = "/Users/tester/src/pult";

    expect(
      resolveRuntimeDataDir({
        env: {},
        homeDir,
        mode: "dev",
        repoRoot,
      }),
    ).toBe(path.normalize("/Users/tester/.pult-dev/src-pult-3aa9cafa7ce7"));
  });

  it("keeps the legacy fallback label for degenerate checkout labels", () => {
    expect(
      resolveRuntimeDataDir({
        env: {},
        homeDir: "/Users/tester",
        mode: "dev",
        repoRoot: "/Users/tester/---",
      }),
    ).toBe(path.normalize("/Users/tester/.pult-dev/worktree-41987f975862"));
  });
});

describe("port helpers", () => {
  it("accepts the TCP port boundary values", () => {
    expect(
      parsePortValue({
        name: "PULT_SERVER_PORT",
        rawPort: "1",
      }),
    ).toBe(1);
    expect(
      parsePortValue({
        name: "PULT_SERVER_PORT",
        rawPort: "65535",
      }),
    ).toBe(65_535);
  });

  it("rejects malformed or out-of-range port values", () => {
    for (const rawPort of [
      "",
      " ",
      "0",
      "-1",
      "65536",
      "70000",
      "abc",
      "08",
      "4444.0",
      " 4444",
      "4444 ",
    ]) {
      expect(() =>
        parsePortValue({
          name: "PULT_SERVER_PORT",
          rawPort,
        }),
      ).toThrow("PULT_SERVER_PORT must be a valid TCP port");
    }
  });

  it("uses the default port only when the env var is unset", () => {
    expect(
      resolvePortFromEnv({
        defaultPort: 4444,
        env: {},
        name: "PULT_SERVER_PORT",
      }),
    ).toBe(4444);

    expect(() =>
      resolvePortFromEnv({
        defaultPort: 4444,
        env: {
          PULT_SERVER_PORT: "",
        },
        name: "PULT_SERVER_PORT",
      }),
    ).toThrow("PULT_SERVER_PORT must be a valid TCP port");
  });

  it("rejects whitespace-padded port env values through every port loader path", () => {
    expect(() =>
      loadServerPortConfig({
        env: {
          PULT_SERVER_PORT: " 4444",
          NODE_ENV: "development",
        },
      }),
    ).toThrow("PULT_SERVER_PORT must be a valid TCP port");

    expect(() =>
      resolvePortFromEnv({
        defaultPort: 4444,
        env: {
          PULT_SERVER_PORT: " 4444",
        },
        name: "PULT_SERVER_PORT",
      }),
    ).toThrow("PULT_SERVER_PORT must be a valid TCP port");

    expect(() =>
      loadCliConfig({
        env: createHostDaemonRuntimeEnv({
          PULT_HOST_DAEMON_PORT: " 5555",
        }),
      }),
    ).toThrow("PULT_HOST_DAEMON_PORT must be a valid TCP port");
  });
});

describe("consumer-specific config", () => {
  it("builds server config from explicit runtime env", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_APP_URL: undefined,
        PULT_APP_VERSION: undefined,
        PULT_EXTERNAL_URL: undefined,
        PULT_FF_PLACEHOLDER: undefined,
      }),
    });

    expect(serverConfig.PULT_PERF_DIAGNOSTICS).toBe(false);
    expect(serverConfig.PULT_SERVER_PORT).toBe(4444);
    expect(serverConfig.PULT_HOST_DAEMON_PORT).toBe(5555);
    expect(serverConfig.databasePath).toBe(path.resolve("/tmp/pult-data/pult.db"));
    expect(serverConfig.PULT_APP_URL).toBe("");
    expect(serverConfig.PULT_APP_SURFACE).toBe("web");
    expect(serverConfig.PULT_APP_VERSION).toBe("0.0.0-dev");
    expect(serverConfig.PULT_EXTERNAL_URL).toBe("");
    expect(serverConfig.featureFlags).toEqual({
      placeholder: false,
      initiatorTelemetry: true,
      timelineWindowEventBudget: 1_500,
    });
  });

  it("validates the opt-in performance diagnostics setting", () => {
    expect(
      loadServerConfig({
        env: createServerRuntimeEnv({ PULT_PERF_DIAGNOSTICS: "1" }),
      }).PULT_PERF_DIAGNOSTICS,
    ).toBe(true);
    expect(() =>
      loadServerConfig({
        env: createServerRuntimeEnv({ PULT_PERF_DIAGNOSTICS: "typo" }),
      }),
    ).toThrow("PULT_PERF_DIAGNOSTICS must be a boolean");
  });

  it("carries the launcher's server launch id only when it is set", () => {
    expect(
      loadServerConfig({
        env: createServerRuntimeEnv({ PULT_SERVER_LAUNCH_ID: undefined }),
      }),
    ).not.toHaveProperty("PULT_SERVER_LAUNCH_ID");
    expect(
      loadServerConfig({
        env: createServerRuntimeEnv({ PULT_SERVER_LAUNCH_ID: "launch-123" }),
      }).PULT_SERVER_LAUNCH_ID,
    ).toBe("launch-123");
  });

  it("carries the launcher's in-app update mode and rejects unknown modes", () => {
    expect(
      loadServerConfig({ env: createServerRuntimeEnv({}) }),
    ).not.toHaveProperty("PULT_APP_UPDATE_MODE");
    expect(
      loadServerConfig({
        env: createServerRuntimeEnv({ PULT_APP_UPDATE_MODE: "source" }),
      }).PULT_APP_UPDATE_MODE,
    ).toBe("source");
    expect(() =>
      loadServerConfig({
        env: createServerRuntimeEnv({ PULT_APP_UPDATE_MODE: "brew" }),
      }),
    ).toThrow("PULT_APP_UPDATE_MODE must be one of npm, source");
  });

  it("defaults the server bind host to loopback", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_SERVER_BIND_HOST: undefined,
      }),
    });

    expect(serverConfig.PULT_SERVER_BIND_HOST).toBe("127.0.0.1");
  });

  it("honors an explicit wildcard server bind host", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_SERVER_BIND_HOST: "0.0.0.0",
      }),
    });

    expect(serverConfig.PULT_SERVER_BIND_HOST).toBe("0.0.0.0");
  });

  it("rejects an unsupported server bind host", () => {
    expect(() =>
      loadServerConfig({
        env: createServerRuntimeEnv({
          PULT_SERVER_BIND_HOST: "localhost",
        }),
      }),
    ).toThrow(/PULT_SERVER_BIND_HOST/u);
  });

  it("parses the placeholder feature flag from env", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_FF_PLACEHOLDER: "true",
      }),
    });

    expect(serverConfig.featureFlags.placeholder).toBe(true);
  });

  it("parses the initiator telemetry flag from env", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_FF_INITIATOR_TELEMETRY: "false",
      }),
    });

    expect(serverConfig.featureFlags.initiatorTelemetry).toBe(false);
  });

  it("parses the timeline window event budget from env", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_FF_TIMELINE_WINDOW_EVENT_BUDGET: "4000",
      }),
    });

    expect(serverConfig.featureFlags.timelineWindowEventBudget).toBe(4000);
  });

  it("rejects a non-positive timeline window event budget", () => {
    expect(() =>
      loadServerConfig({
        env: createServerRuntimeEnv({
          PULT_FF_TIMELINE_WINDOW_EVENT_BUDGET: "0",
        }),
      }),
    ).toThrow(/positive integer/);
  });

  it("rejects invalid feature flag booleans in server config", () => {
    expect(() =>
      loadServerConfig({
        env: createServerRuntimeEnv({
          PULT_FF_PLACEHOLDER: "not-bool",
        }),
      }),
    ).toThrow(/PULT_FF_PLACEHOLDER/u);
  });

  it("uses 0.0.0-dev as the default PULT_APP_VERSION in production", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_APP_VERSION: undefined,
        NODE_ENV: "production",
      }),
    });

    expect(serverConfig.PULT_APP_VERSION).toBe("0.0.0-dev");
  });

  it("honors an explicit PULT_APP_VERSION env override", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_APP_VERSION: "0.1.2",
        NODE_ENV: "production",
      }),
    });

    expect(serverConfig.PULT_APP_VERSION).toBe("0.1.2");
  });

  it("parses the internal app surface marker for server telemetry", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_APP_SURFACE: "desktop",
        NODE_ENV: "production",
      }),
    });

    expect(serverConfig.PULT_APP_SURFACE).toBe("desktop");

    expect(() =>
      loadServerConfig({
        env: createServerRuntimeEnv({
          PULT_APP_SURFACE: "mobile",
          NODE_ENV: "production",
        }),
      }),
    ).toThrow("PULT_APP_SURFACE must be one of desktop, web");
  });

  it("lets tooling read the server port without validating unrelated server env", () => {
    const serverPortConfig = loadServerPortConfig({
      env: {
        PULT_EXTERNAL_URL: "not-a-url",
        PULT_SERVER_PORT: "4444",
        NODE_ENV: "development",
      },
    });

    expect(serverPortConfig.PULT_SERVER_PORT).toBe(4444);
  });

  it("validates server port env at loader call time", () => {
    expect(() =>
      loadServerPortConfig({
        env: {
          NODE_ENV: "development",
        },
      }),
    ).toThrow(/PULT_SERVER_PORT/u);
  });

  it("выбирает pult.db в каталоге данных независимо от остальных настроек сервера", () => {
    const databaseConfig = loadDatabaseConfig({
      env: {
        PULT_DATA_DIR: "/tmp/pult-data",
        PULT_EXTERNAL_URL: "not-a-url",
        NODE_ENV: "development",
      },
    });

    expect(databaseConfig.databasePath).toBe(
      path.resolve("/tmp/pult-data/pult.db"),
    );
  });

  it("requires a valid server URL for the daemon and CLI", () => {
    const env = createHostDaemonRuntimeEnv({
      PULT_SERVER_URL: "http://localhost:9999",
    });
    const hostDaemonConfig = loadHostDaemonConnectionConfig({ env });
    const cliConfig = loadCliConfig({ env });

    expect(hostDaemonConfig.PULT_SERVER_URL).toBe("http://localhost:9999");
    expect(cliConfig.PULT_SERVER_URL).toBe("http://localhost:9999");

    expect(() =>
      loadCliConfig({
        env: createHostDaemonRuntimeEnv({
          PULT_SERVER_URL: "not-a-url",
        }),
      }),
    ).toThrow(/PULT_SERVER_URL/u);
  });

  it("normalizes server URL whitespace consistently for the daemon and CLI", () => {
    const env = createHostDaemonRuntimeEnv({
      PULT_SERVER_URL: " http://localhost:9999 ",
    });
    const hostDaemonConfig = loadHostDaemonConnectionConfig({ env });
    const cliConfig = loadCliConfig({ env });

    expect(hostDaemonConfig.PULT_SERVER_URL).toBe("http://localhost:9999");
    expect(cliConfig.PULT_SERVER_URL).toBe("http://localhost:9999");

    expect(() =>
      loadCliConfig({
        env: createHostDaemonRuntimeEnv({
          PULT_SERVER_URL: "   ",
        }),
      }),
    ).toThrow("PULT_SERVER_URL must not be empty");
  });

  it("validates host-daemon connection config without requiring data dir", () => {
    const hostDaemonConfig = loadHostDaemonConnectionConfig({
      env: {
        PULT_HOST_DAEMON_PORT: "3999",
        PULT_SERVER_URL: "http://localhost:9999",
        NODE_ENV: "development",
      },
    });

    expect(hostDaemonConfig.PULT_SERVER_URL).toBe("http://localhost:9999");
    expect(hostDaemonConfig.PULT_HOST_DAEMON_PORT).toBe(3999);
  });

  it("validates explicit host-daemon ports with the shared port validator", () => {
    expect(() =>
      loadHostDaemonConnectionConfig({
        env: {
          PULT_SERVER_URL: "http://localhost:9999",
          NODE_ENV: "development",
        },
        hostDaemonPort: 0,
      }),
    ).toThrow("PULT_HOST_DAEMON_PORT must be a valid TCP port");
  });

  it("builds full host-daemon config when the daemon entrypoint owns data dir", () => {
    const hostDaemonConfig = loadHostDaemonConfig({
      env: {
        PULT_DATA_DIR: "/tmp/pult-data",
        PULT_HOST_DAEMON_PORT: "3999",
        PULT_SERVER_URL: "http://localhost:9999",
        NODE_ENV: "development",
      },
    });

    expect(hostDaemonConfig.PULT_DATA_DIR).toBe(path.resolve("/tmp/pult-data"));
    expect(hostDaemonConfig.PULT_SERVER_URL).toBe("http://localhost:9999");
    expect(hostDaemonConfig.PULT_HOST_DAEMON_PORT).toBe(3999);
  });

  it("builds host-daemon start config from full config when data dir is not provided", () => {
    const hostDaemonStartConfig = loadHostDaemonStartConfig({
      env: {
        PULT_DATA_DIR: "/tmp/pult-data",
        PULT_HOST_DAEMON_PORT: "3999",
        PULT_SERVER_URL: "http://localhost:9999",
        NODE_ENV: "development",
      },
    });

    expect(hostDaemonStartConfig.dataDir).toBe(path.resolve("/tmp/pult-data"));
    expect(hostDaemonStartConfig.connectionConfig.PULT_SERVER_URL).toBe(
      "http://localhost:9999",
    );
    expect(hostDaemonStartConfig.connectionConfig.PULT_HOST_DAEMON_PORT).toBe(
      3999,
    );
  });

  it("builds logger config from an explicit data dir without resolving PULT_DATA_DIR", () => {
    const loggerConfig = loadLoggerConfig({
      dataDir: "/tmp/logger-data",
      env: {
        NODE_ENV: "development",
      },
    });

    expect(loggerConfig.PULT_DATA_DIR).toBe("/tmp/logger-data");
    expect(loggerConfig.PULT_LOG_LEVEL).toBe("debug");
  });

  it("defaults CLI connection env to the local app instance", () => {
    const cliConfig = loadCliConfig({
      env: {
        NODE_ENV: "development",
      },
    });

    expect(cliConfig.PULT_SERVER_URL).toBe("http://127.0.0.1:38886");
    expect(cliConfig.PULT_HOST_DAEMON_PORT).toBe(38887);
  });

  it("lets explicit CLI env overrides win over NODE_ENV-selected defaults", () => {
    const cliConfig = loadCliConfig({
      env: {
        PULT_HOST_DAEMON_PORT: "3999",
        PULT_SERVER_URL: "http://localhost:9999",
        NODE_ENV: "development",
      },
    });

    expect(cliConfig.PULT_SERVER_URL).toBe("http://localhost:9999");
    expect(cliConfig.PULT_HOST_DAEMON_PORT).toBe(3999);
  });

  it("allows app and external URLs to be omitted in production server config", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_APP_URL: undefined,
        PULT_EXTERNAL_URL: undefined,
        NODE_ENV: "production",
      }),
    });

    expect(serverConfig.PULT_APP_URL).toBe("");
    expect(serverConfig.PULT_EXTERNAL_URL).toBe("");
  });

  it("validates app and external URLs independently", () => {
    const serverConfig = loadServerConfig({
      env: createServerRuntimeEnv({
        PULT_APP_URL: "https://app.example.test",
        PULT_EXTERNAL_URL: "https://external.example.test",
        NODE_ENV: "production",
      }),
    });

    expect(serverConfig.PULT_APP_URL).toBe("https://app.example.test");
    expect(serverConfig.PULT_EXTERNAL_URL).toBe("https://external.example.test");

    expect(() =>
      loadServerConfig({
        env: createServerRuntimeEnv({
          PULT_APP_URL: "not-a-url",
          NODE_ENV: "production",
        }),
      }),
    ).toThrow(/PULT_APP_URL/u);

    expect(() =>
      loadServerConfig({
        env: createServerRuntimeEnv({
          PULT_APP_URL: "https://app.example.test",
          PULT_EXTERNAL_URL: "not-a-url",
          NODE_ENV: "production",
        }),
      }),
    ).toThrow(/PULT_EXTERNAL_URL/u);
  });

  it("reads dev app host from its dedicated config scope", () => {
    const devAppConfig = loadDevAppConfig({
      env: {
        PULT_DEV_APP_HOST: "0.0.0.0",
        NODE_ENV: "development",
      },
    });

    expect(devAppConfig.PULT_DEV_APP_HOST).toBe("0.0.0.0");
    expect(devAppConfig.PULT_DEV_APP_PORT).toBeUndefined();
  });

  it("builds app Vite dev config from the app dev entrypoint scope", () => {
    const defaultViteDevConfig = loadViteDevConfig({
      env: {
        PULT_DEV_APP_PORT: "4173",
        PULT_SERVER_PORT: "4444",
        NODE_ENV: "development",
      },
    });

    expect(defaultViteDevConfig).toEqual({
      appHost: "127.0.0.1",
      appPort: 4173,
      serverHttpOrigin: "http://127.0.0.1:4444",
      serverPort: 4444,
    });

    const explicitViteDevConfig = loadViteDevConfig({
      env: {
        PULT_DEV_APP_HOST: "0.0.0.0",
        PULT_DEV_APP_PORT: "4173",
        PULT_SERVER_PORT: "4444",
        NODE_ENV: "development",
      },
    });

    expect(explicitViteDevConfig.appHost).toBe("0.0.0.0");
  });

  it("requires the app dev port for Vite dev config", () => {
    expect(() =>
      loadViteDevConfig({
        env: {
          PULT_SERVER_PORT: "4444",
          NODE_ENV: "development",
        },
      }),
    ).toThrow("PULT_DEV_APP_PORT is required to run the app dev server");
  });

  it("parses optional host-daemon entrypoint env vars in one place", () => {
    const hostDaemonEntrypointConfig = loadHostDaemonEntrypointConfig({
      env: {
        PULT_BRIDGE_DIR: " /tmp/bridges ",
        PULT_CLI_DIR: " /tmp/pult-bin ",
        PULT_HOST_ENROLL_KEY: " enroll-token ",
        PULT_HOST_DAEMON_AUTO_UPDATE: "true",
        PULT_HOST_ID: " host-123 ",
      },
    });

    expect(hostDaemonEntrypointConfig).toEqual({
      PULT_BRIDGE_DIR: "/tmp/bridges",
      PULT_CLI_DIR: "/tmp/pult-bin",
      PULT_HOST_ENROLL_KEY: "enroll-token",
      PULT_HOST_DAEMON_AUTO_UPDATE: true,
      PULT_HOST_ID: "host-123",
    });
  });

  it("drops empty optional host-daemon entrypoint env vars", () => {
    const hostDaemonEntrypointConfig = loadHostDaemonEntrypointConfig({
      env: {
        PULT_BRIDGE_DIR: "",
        PULT_CLI_DIR: "   ",
        PULT_HOST_ENROLL_KEY: " ",
      },
    });

    expect(hostDaemonEntrypointConfig).toEqual({});
  });
});
