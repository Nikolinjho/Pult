import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const child = spawn(
  process.execPath,
  [
    fileURLToPath(new URL("../../apps/cli/dist/index.js", import.meta.url)),
    "plugin",
    "build",
  ],
  { cwd: fileURLToPath(new URL("./", import.meta.url)), stdio: "inherit" },
);
const exitCode = await new Promise((resolve, reject) => {
  child.once("error", reject);
  child.once("exit", (code, signal) =>
    signal
      ? reject(new Error(`Plugin build stopped: ${signal}`))
      : resolve(code),
  );
});
if (exitCode !== 0) process.exit(exitCode ?? 1);
await import("./scripts/stage-assets.mjs");
