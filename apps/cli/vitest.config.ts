import {
  defineWorkspaceTestConfig,
  sharedWorkerProjects,
} from "../../vitest.shared.js";

export default defineWorkspaceTestConfig({
  test: {
    silent: "passed-only",
    testTimeout: 15_000,
    env: {
      PULT_SERVER_URL: "http://127.0.0.1:49161",
      PULT_HOST_DAEMON_PORT: "49162",
      PULT_CLI_ERROR_LOG: "0",
    },
    projects: sharedWorkerProjects({
      pkgDir: __dirname,
      name: "@pult/cli",
      include: ["src/**/*.test.ts"],
    }),
  },
});
