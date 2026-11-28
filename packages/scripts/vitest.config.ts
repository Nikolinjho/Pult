import {
  defineWorkspaceTestConfig,
  sharedWorkerProjects,
} from "../../vitest.shared.js";

export default defineWorkspaceTestConfig({
  test: {
    silent: "passed-only",
    projects: sharedWorkerProjects({
      pkgDir: __dirname,
      name: "@pult/scripts",
      include: ["test/**/*.test.ts", "test/**/*.test.mjs", "src/**/*.test.ts"],
    }),
  },
});
