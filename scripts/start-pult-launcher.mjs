import { runNativeModulePreflight } from "./start-pult.mjs";

const { runPultApp, runLauncherEntry } =
  await import("../packages/pult-app/src/launcher.ts");

runLauncherEntry(() =>
  runPultApp(process.argv.slice(2), {
    beforeServerStart: () => runNativeModulePreflight({ checkOnly: true }),
    worktreePolicy: null,
  }),
);
