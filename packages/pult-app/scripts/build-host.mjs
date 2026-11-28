import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildNodeEsmEntry,
  copyDirectory,
  pruneUnreferencedChunks,
} from "../../../scripts/build-utils.mjs";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(scriptsDir, "..");
const workspaceRoot = resolve(packageRoot, "..", "..");
const hostPackageRoot = resolve(packageRoot, "host-package");
const hostDaemonSource = resolve(workspaceRoot, "apps", "host-daemon", "dist");
const hostDaemonTarget = resolve(hostPackageRoot, "host-daemon", "dist");
const CLI_COMMANDS = ["pult", "bb"];
const dependencyNames = [
  "@parcel/watcher",
  "fs-native-extensions",
  "node-pty",
  "pino",
  "pino-pretty",
  "pino-roll",
];
const hostDaemonFiles = [
  "pult-parcel-watcher-child.mjs",
  "pult-plugin-host-worker.mjs",
  "pult-provider-bridge-worker.mjs",
  "daemon-bundle.mjs",
];

const sourcePackageJson = JSON.parse(
  await readFile(resolve(packageRoot, "package.json"), "utf8"),
);
const dependencies = Object.fromEntries(
  dependencyNames.map((name) => {
    const version = sourcePackageJson.dependencies?.[name];
    if (typeof version !== "string") {
      throw new Error(`Missing Pult host dependency ${name}`);
    }
    return [name, version];
  }),
);

await rm(hostPackageRoot, { force: true, recursive: true });
await buildNodeEsmEntry({
  cleanDist: true,
  entryPoint: resolve(packageRoot, "src", "bin", "pult-app.ts"),
  executable: true,
  outfile: resolve(hostPackageRoot, "dist", "pult-app.js"),
  packageRoot: hostPackageRoot,
  sourcemap: false,
});
await buildNodeEsmEntry({
  cleanDist: false,
  entryPoint: resolve(packageRoot, "src", "bin", "pult.ts"),
  executable: true,
  outfile: resolve(hostPackageRoot, "dist", "pult.js"),
  packageRoot: hostPackageRoot,
  sourcemap: false,
});
await buildNodeEsmEntry({
  cleanDist: false,
  entryPoint: resolve(packageRoot, "src", "bin", "pult-host-daemon.ts"),
  executable: true,
  outfile: resolve(hostPackageRoot, "dist", "pult-host-daemon.js"),
  packageRoot: hostPackageRoot,
  sourcemap: false,
});

await mkdir(hostDaemonTarget, { recursive: true });
for (const command of CLI_COMMANDS) {
  await copyFile(
    resolve(hostDaemonSource, command),
    resolve(hostDaemonTarget, command),
  );
  await chmod(resolve(hostDaemonTarget, command), 0o755);
  await copyFile(
    resolve(hostDaemonSource, `${command}.cmd`),
    resolve(hostDaemonTarget, `${command}.cmd`),
  );
}
await copyDirectory({
  from: resolve(hostDaemonSource, "pult-chunks"),
  to: resolve(hostDaemonTarget, "pult-chunks"),
});
await pruneUnreferencedChunks({
  chunkDir: resolve(hostDaemonTarget, "pult-chunks"),
  entry: resolve(hostDaemonTarget, "pult"),
});
for (const fileName of hostDaemonFiles) {
  await copyFile(
    resolve(hostDaemonSource, fileName),
    resolve(hostDaemonTarget, fileName),
  );
}

await copyFile(
  resolve(packageRoot, "README.md"),
  resolve(hostPackageRoot, "README.md"),
);
await writeFile(
  resolve(hostPackageRoot, "package.json"),
  `${JSON.stringify(
    {
      name: sourcePackageJson.name,
      version: sourcePackageJson.version,
      description: "Pult enrolled host runtime",
      type: "module",
      os: [...new Set([...sourcePackageJson.os, "win32"])],
      bin: {
        ...Object.fromEntries(
          CLI_COMMANDS.map((command) => [command, "dist/pult.js"]),
        ),
        "pult-app": "dist/pult-app.js",
        "pult-host-daemon": "dist/pult-host-daemon.js",
      },
      files: ["dist", "host-daemon", "README.md"],
      engines: sourcePackageJson.engines,
      dependencies,
    },
    null,
    2,
  )}\n`,
);

process.stdout.write("pult-app: built enrolled host package\n");
