import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { pruneUnreferencedChunks } from "../../../scripts/build-utils.mjs";

/**
 * Delete the Pult CLI chunks that host-daemon/dist/pult does not reach.
 *
 * Bundled into dist/prune-pult-chunks.mjs: the build runs that copy after
 * assembling the package, and npm prepack runs it again at the pack boundary.
 *
 * The package root is the working directory, as for every package script.
 */
const packageRoot = process.cwd();
const distDir = resolve(packageRoot, "host-daemon", "dist");
const entry = resolve(distDir, "pult");
const chunkDir = resolve(distDir, "pult-chunks");

for (const [label, pathToCheck] of [
  ["bundled Pult CLI", entry],
  ["bundled Pult CLI chunks", chunkDir],
]) {
  try {
    await access(pathToCheck);
  } catch {
    throw new Error(
      `Missing ${label} at ${pathToCheck}: run from packages/pult-app after building it.`,
    );
  }
}

const removed = await pruneUnreferencedChunks({ chunkDir, entry });
if (removed.length > 0) {
  // stderr, not stdout: npm forwards a lifecycle script's stdout into its
  // own, and `npm pack --json` (which scripts/smoke-tarball.mjs parses)
  // must stay pure JSON.
  process.stderr.write(
    `pult-app: pruned ${removed.length} stale Pult CLI chunk file(s)\n`,
  );
}
