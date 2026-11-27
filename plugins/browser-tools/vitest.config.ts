import {
  defineWorkspaceTestConfig,
  sharedWorkerProjects,
} from "../../vitest.shared.js";

export default defineWorkspaceTestConfig({
  test: {
    environment: "node",
    projects: sharedWorkerProjects({
      pkgDir: import.meta.dirname,
      name: "pult-plugin-pult--browser-tools",
      include: ["*.test.ts"],
      exclude: ["dist/**", "node_modules/**"],
    }),
  },
});
