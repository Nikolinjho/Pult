import {
  defineWorkspaceTestConfig,
  sharedWorkerProjects,
} from "../../vitest.shared.js";

export default defineWorkspaceTestConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    projects: sharedWorkerProjects({
      pkgDir: import.meta.dirname,
      name: "pult-plugin-push-notifications",
      include: ["*.test.{ts,tsx}"],
      exclude: ["dist/**", "node_modules/**"],
    }),
  },
});
