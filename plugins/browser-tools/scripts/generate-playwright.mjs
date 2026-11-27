import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const source = dirname(require.resolve("playwright-core/package.json"));
const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const client = JSON.parse(await readFile(join(source, "package.json"), "utf8"));
if (client.version !== manifest.dependencies["playwright-core"])
  throw new Error(
    "Embedded Playwright must match the pinned plugin dependency",
  );
const files = [];
async function collect(directory, prefix) {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
  for (const entry of entries) {
    if (entry.name === "node_modules") continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await collect(join(directory, entry.name), path);
    else if (entry.isFile())
      files.push({
        path,
        data: (await readFile(join(directory, entry.name))).toString("base64"),
      });
    else throw new Error(`Unsupported Playwright distribution entry: ${path}`);
  }
}
await collect(source, "");
const compressed = gzipSync(Buffer.from(JSON.stringify(files)), { level: 9 });
const digest = createHash("sha256").update(compressed).digest("hex");
const output = `export const playwrightVersion = ${JSON.stringify(client.version)};\nexport const playwrightArchiveDigest = ${JSON.stringify(digest)};\nexport const playwrightArchive = ${JSON.stringify(compressed.toString("base64"))};\n`;
const target = join(root, "generated", "playwright-distribution.ts");
await mkdir(dirname(target), { recursive: true });
if ((await readFile(target, "utf8").catch(() => null)) !== output)
  await writeFile(target, output);
console.log(
  `Embedded Playwright ${client.version}: ${files.length} files, ${compressed.length} compressed bytes`,
);
