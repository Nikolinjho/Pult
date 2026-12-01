import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { verifyPultStorage } from "../../../scripts/reinstall-pult.mjs";
import { forwardSignalsAndMirrorExit } from "./child-process-helpers.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const configPath = fileURLToPath(
  new URL("../electron-builder.config.json", import.meta.url),
);
const cli = fileURLToPath(
  new URL("../node_modules/electron-builder/cli.js", import.meta.url),
);

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === "--print-config") {
  console.log(await readFile(configPath, "utf8"));
} else {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--dir")) {
    throw new Error("Pult packaging accepts only --dir or --print-config.");
  }
  const child = spawn(
    process.execPath,
    [
      cli,
      "--config",
      configPath,
      "--mac",
      "--arm64",
      "--publish",
      "never",
      ...args,
    ],
    {
      cwd: packageRoot,
      env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" },
      stdio: "inherit",
    },
  );
  await forwardSignalsAndMirrorExit(child);
  if (process.exitCode === 0) {
    await verifyPultStorage(
      fileURLToPath(new URL("../release/mac-arm64/Pult.app", import.meta.url)),
    );
    process.stdout.write("Pult storage preflight: pult.db\n");
  }
}
