import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import type { BrowserType, ChromiumBrowser } from "playwright-core";
import { z } from "zod";
import {
  playwrightArchive,
  playwrightArchiveDigest,
} from "./generated/playwright-distribution.js";

type ChromiumConnector = Pick<BrowserType<ChromiumBrowser>, "connectOverCDP">;

const moduleSchema = z.object({
  chromium: z.custom<ChromiumConnector>(
    (value) =>
      value !== null &&
      typeof value === "object" &&
      "connectOverCDP" in value &&
      typeof value.connectOverCDP === "function",
  ),
});
const base64Schema = z
  .string()
  .refine(
    (value) =>
      value.length % 4 === 0 &&
      Buffer.from(value, "base64").toString("base64") === value,
    "Invalid Playwright archive encoding",
  );
const archiveSchema = z
  .array(
    z
      .object({
        path: z
          .string()
          .min(1)
          .refine(
            (path) =>
              !/[\\\0:]/.test(path) &&
              path
                .split("/")
                .every((part) => part !== "" && part !== "." && part !== ".."),
            "Invalid Playwright archive path",
          ),
        data: base64Schema,
      })
      .strict(),
  )
  .min(1);
const extracted = new Map<string, Promise<ChromiumConnector>>();

async function importChromium(specifier: string): Promise<ChromiumConnector> {
  const loaded: unknown = await import(specifier);
  return moduleSchema.parse(loaded).chromium;
}

async function unpack(tempDir: string): Promise<ChromiumConnector> {
  const archive = Buffer.from(base64Schema.parse(playwrightArchive), "base64");
  if (
    createHash("sha256").update(archive).digest("hex") !==
    playwrightArchiveDigest
  )
    throw new Error("Invalid Playwright archive digest");
  const files = archiveSchema.parse(
    JSON.parse(
      gunzipSync(archive, { maxOutputLength: 128 * 1024 * 1024 }).toString(
        "utf8",
      ),
    ),
  );
  if (new Set(files.map((file) => file.path)).size !== files.length)
    throw new Error("Duplicate Playwright archive path");
  await mkdir(tempDir, { recursive: true, mode: 0o700 });
  const distribution = await mkdtemp(
    join(tempDir, `playwright-${playwrightArchiveDigest.slice(0, 12)}-`),
  );
  try {
    for (const file of files) {
      const target = join(distribution, file.path);
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      await writeFile(target, Buffer.from(file.data, "base64"), {
        flag: "wx",
        mode: 0o600,
      });
    }
    return await importChromium(
      pathToFileURL(join(distribution, "index.mjs")).href,
    );
  } catch (error) {
    await rm(distribution, { recursive: true, force: true });
    throw error;
  }
}

export function loadChromium(
  moduleUrl: string,
  tempDir: string,
): Promise<ChromiumConnector> {
  if (/\.[cm]?tsx?$/.test(new URL(moduleUrl).pathname)) {
    const installed = new URL(
      "./index.mjs",
      pathToFileURL(createRequire(moduleUrl).resolve("playwright-core")),
    );
    return importChromium(installed.href);
  }
  const root = resolve(tempDir);
  const existing = extracted.get(root);
  if (existing) return existing;
  const loading = unpack(root).catch((error: unknown) => {
    if (extracted.get(root) === loading) extracted.delete(root);
    throw error;
  });
  extracted.set(root, loading);
  return loading;
}
