import { createHash } from "node:crypto";
import { access, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadChromium } from "./playwright.js";

const override = vi.hoisted(() => ({
  archive: null as string | null,
  digest: null as string | null,
}));
vi.mock("./generated/playwright-distribution.js", async (original) => {
  const actual =
    await original<typeof import("./generated/playwright-distribution.js")>();
  return {
    get playwrightArchive() {
      return override.archive ?? actual.playwrightArchive;
    },
    get playwrightArchiveDigest() {
      return override.digest ?? actual.playwrightArchiveDigest;
    },
    playwrightVersion: actual.playwrightVersion,
  };
});

const roots: string[] = [];
afterEach(async () => {
  override.archive = null;
  override.digest = null;
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function directory() {
  const root = await mkdtemp(join(tmpdir(), "browser-tools-loader-"));
  roots.push(root);
  return root;
}

describe("загрузка поставки Playwright", () => {
  it("распаковывает встроенную поставку для отдельного host-файла без node_modules и повторно использует её", async () => {
    const root = await directory();
    const tempDir = join(root, "worker");
    const host = pathToFileURL(join(root, "isolated/host.mjs")).href;
    const [first, concurrent] = await Promise.all([
      loadChromium(host, tempDir),
      loadChromium(host, tempDir),
    ]);
    expect(concurrent).toBe(first);
    expect(await loadChromium(host, tempDir)).toBe(first);
    const directories = await readdir(tempDir);
    expect(directories).toHaveLength(1);
    for (const path of ["index.mjs", "browsers.json", "LICENSE", "NOTICE"])
      await access(join(tempDir, directories[0]!, path));
  }, 15_000);

  it("использует установленный публичный модуль исходного кода без создания временных файлов", async () => {
    const root = await directory();
    expect(await loadChromium(import.meta.url, root)).toBe(chromium);
    expect(await readdir(root)).toEqual([]);
  });

  it.each([
    "../escaped.js",
    "/escaped.js",
    "nested\\escaped.js",
    "nested/../escaped.js",
  ])("отклоняет небезопасный путь архива %s до записи файлов", async (path) => {
    const root = await directory();
    const archive = gzipSync(
      JSON.stringify([
        { path, data: Buffer.from("unsafe").toString("base64") },
      ]),
    );
    override.archive = archive.toString("base64");
    override.digest = createHash("sha256").update(archive).digest("hex");
    await expect(
      loadChromium(pathToFileURL(join(root, "host.mjs")).href, root),
    ).rejects.toThrow(/archive|path/i);
    expect(await readdir(root)).toEqual([]);
  });

  it("отклоняет архив с неверной контрольной суммой", async () => {
    const root = await directory();
    override.archive = gzipSync("[]").toString("base64");
    override.digest = "0".repeat(64);
    await expect(
      loadChromium(pathToFileURL(join(root, "host.mjs")).href, root),
    ).rejects.toThrow(/digest|archive/i);
    expect(await readdir(root)).toEqual([]);
  });
});
