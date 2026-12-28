import { join } from "node:path";
import { spawn } from "node:child_process";
import { forwardSignalsAndMirrorExit } from "./child-process-helpers.mjs";
import { assertElectronCanLaunch } from "./electron-launch-guard.mjs";
import { createPackagedAppLaunchArguments } from "./packaged-app-launch.mjs";
import { resolvePackagedAppBinary } from "./packaged-app-paths.mjs";

assertElectronCanLaunch();

const packageRoot = process.cwd();
const releaseDir = join(packageRoot, "release");
function createElectronAppEnv(env) {
  const childEnv = {
    ...env,
    PULT_DESKTOP_OPEN_DEVTOOLS: env.PULT_DESKTOP_OPEN_DEVTOOLS ?? "0",
  };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  return childEnv;
}

function createLaunchArguments(env) {
  const userDataDir = env.PULT_DESKTOP_USER_DATA_DIR?.trim();
  if (userDataDir === undefined || userDataDir.length === 0) {
    return [];
  }
  return createPackagedAppLaunchArguments({
    platform: process.platform,
    userDataDir,
  });
}

const child = spawn(
  await resolvePackagedAppBinary({
    executableName: "Pult",
    platform: process.platform,
    productName: "Pult",
    releaseDir,
  }),
  createLaunchArguments(process.env),
  {
    env: createElectronAppEnv(process.env),
    stdio: "inherit",
  },
);

await forwardSignalsAndMirrorExit(child);
