import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";

const { values } = parseArgs({
  options: {
    connection: { type: "string" },
    artifacts: { type: "string" },
    help: { type: "boolean", short: "h" },
  },
});
if (values.help) {
  console.log(
    "Usage: smoke:browser-playwright --connection <private-pult-connection.json> --artifacts <directory>\nAcquire a disposable tab through pult browser first. This check uses only that scoped endpoint and closes only tabs it creates.",
  );
  process.exit(0);
}
assert(values.connection, "--connection is required");
assert(values.artifacts, "--artifacts is required");
await mkdir(values.artifacts, { recursive: true });
const { wsEndpoint } = JSON.parse(await readFile(values.connection, "utf8"));
assert.equal(typeof wsEndpoint, "string");
const checks = [];
const passed = (check) => {
  checks.push(check);
  console.log(`PASS ${check}`);
};
const server = createServer((request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pult Playwright smoke</title>
    <h1>${url.pathname === "/result" ? "Клик подтверждён" : "Проверка CDP"}</h1>
    <form action="/result"><label>Имя <input name="name"></label><button>Отправить</button></form>`);
});
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
let createdPage;
const close = async () => {
  if (!browser) return;
  const current = browser;
  browser = undefined;
  let timer;
  try {
    await Promise.race([
      current.close(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Playwright disconnect timed out")),
          5000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};
const timeout = setTimeout(() => {
  console.error("FAIL Playwright smoke timed out");
  process.exit(1);
}, 60000);
try {
  browser = await chromium.connectOverCDP(wsEndpoint, {
    noDefaults: true,
    timeout: 10000,
  });
  const context = browser.contexts()[0];
  assert(context);
  const page = context.pages()[0];
  assert(page, "Acquire a disposable Pult tab before running this check");
  await page.goto(origin);
  assert.equal(await page.title(), "Pult Playwright smoke");
  assert.equal(await page.locator("h1").textContent(), "Проверка CDP");
  passed("direct connection, navigation, title and h1");
  await page.getByLabel("Имя").fill("Playwright");
  await Promise.all([
    page.waitForURL((url) => url.pathname === "/result"),
    page.getByRole("button", { name: "Отправить" }).click(),
  ]);
  assert.equal(new URL(page.url()).searchParams.get("name"), "Playwright");
  assert.equal(await page.locator("h1").textContent(), "Клик подтверждён");
  passed("native input, click and resulting navigation");
  const cdp = await context.newCDPSession(page);
  const userAgent = "Pult-Playwright-mobile-smoke";
  try {
    await cdp.send("Emulation.setUserAgentOverride", { userAgent });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    assert.equal(await page.evaluate(() => navigator.userAgent), userAgent);
    assert.equal(await page.evaluate(() => innerWidth), 390);
    await page.screenshot({ path: join(values.artifacts, "mobile.png") });
    passed("page CDP session, JavaScript UA, mobile viewport and screenshot");
  } finally {
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    await cdp.send("Emulation.setUserAgentOverride", { userAgent: "" });
    await cdp.detach();
  }
  createdPage = await context.newPage();
  await createdPage.goto(origin);
  assert.equal(await createdPage.title(), "Pult Playwright smoke");
  await createdPage.close();
  createdPage = undefined;
  assert.equal(await page.locator("h1").textContent(), "Клик подтверждён");
  passed("new scoped page and close preserve the original tab");
  const originalUrl = page.url();
  await close();
  passed("browser.close disconnects cleanly");
  browser = await chromium.connectOverCDP(wsEndpoint, {
    noDefaults: true,
    timeout: 10000,
  });
  const restored = browser
    .contexts()[0]
    .pages()
    .find((candidate) => candidate.url() === originalUrl);
  assert(restored, "Original Pult tab must survive disconnect");
  assert.equal(await restored.locator("h1").textContent(), "Клик подтверждён");
  await close();
  passed("reconnect preserves the original tab and document");
  await writeFile(
    join(values.artifacts, "result.json"),
    JSON.stringify({ ok: true, checks }, null, 2),
  );
} catch (error) {
  console.error(
    `FAIL ${String(error).replaceAll(wsEndpoint, "[private Pult endpoint]")}`,
  );
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  await createdPage?.close().catch(() => {});
  await close().catch(() => {
    process.exitCode = 1;
  });
  await new Promise((resolve) => server.close(resolve));
}
