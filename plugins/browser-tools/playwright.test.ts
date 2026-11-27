import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { afterEach, describe, expect, it } from "vitest";
import { loadChromium } from "./playwright.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("загрузка поставки Playwright", () => {
  it("предпочитает соседнюю vendor-поставку и не требует node_modules упакованного плагина", async () => {
    const root = await mkdtemp(join(tmpdir(), "browser-tools-loader-"));
    roots.push(root);
    const distribution = join(root, "vendor/playwright-core");
    await mkdir(distribution, { recursive: true });
    await writeFile(
      join(distribution, "index.mjs"),
      'export const chromium = { connectOverCDP: async () => ({ distribution: "staged" }) };',
    );
    const loaded = await loadChromium(
      pathToFileURL(join(root, "host.js")).href,
    );
    await expect(loaded.connectOverCDP("fixture")).resolves.toEqual({
      distribution: "staged",
    });
  });

  it("использует установленный публичный модуль при запуске исходного кода", async () => {
    expect(await loadChromium()).toBe(chromium);
  });

  it("отклоняет повреждённую vendor-поставку вместо незаметной смены реализации", async () => {
    const root = await mkdtemp(join(tmpdir(), "browser-tools-invalid-loader-"));
    roots.push(root);
    const distribution = join(root, "vendor/playwright-core");
    await mkdir(distribution, { recursive: true });
    await writeFile(
      join(distribution, "index.mjs"),
      "export const chromium = {};",
    );
    await expect(
      loadChromium(pathToFileURL(join(root, "host.js")).href),
    ).rejects.toThrow();
  });
});
