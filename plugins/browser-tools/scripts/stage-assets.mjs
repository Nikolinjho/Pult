import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const source = dirname(require.resolve("playwright-core/package.json"));
const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const client = JSON.parse(await readFile(join(source, "package.json"), "utf8"));
if (client.version !== manifest.dependencies["playwright-core"])
  throw new Error(
    "Staged Playwright version must match the pinned plugin dependency",
  );
const target = join(root, "dist", "vendor", "playwright-core");
await mkdir(dirname(target), { recursive: true });
await rm(target, { recursive: true, force: true });
await cp(source, target, {
  recursive: true,
  filter: (path) =>
    !relative(source, path).split(/[\\/]/).includes("node_modules"),
});
