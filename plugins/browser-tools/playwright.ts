import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import type { BrowserType, ChromiumBrowser } from "playwright-core";
import { z } from "zod";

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

export async function loadChromium(
  moduleUrl = import.meta.url,
): Promise<ChromiumConnector> {
  const staged = new URL("./vendor/playwright-core/index.mjs", moduleUrl);
  const distribution = existsSync(staged)
    ? staged
    : new URL(
        "./index.mjs",
        pathToFileURL(createRequire(moduleUrl).resolve("playwright-core")),
      );
  const specifier = distribution.href;
  const loaded: unknown = await import(specifier);
  return moduleSchema.parse(loaded).chromium;
}
