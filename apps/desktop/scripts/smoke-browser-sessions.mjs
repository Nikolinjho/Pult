import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { assertElectronCanLaunch } from "./electron-launch-guard.mjs";

assertElectronCanLaunch();
const require = createRequire(import.meta.url);
const RUN_TIMEOUT_MS = 60_000;
const sessionValue = "smoke-session-value";
const directory = await mkdtemp(join(tmpdir(), "pult-browser-sessions-smoke-"));
const received = [];
const server = createServer((request, response) => {
  received.push({ url: request.url, cookie: request.headers.cookie ?? "" });
  if (request.url === "/sign-in")
    response.setHeader("Set-Cookie", [
      `sid=${sessionValue}; Path=/; HttpOnly`,
      "remembered=yes; Path=/; Max-Age=86400",
    ]);
  if (request.url === "/sign-out")
    response.setHeader("Set-Cookie", "sid=; Path=/; HttpOnly; Max-Age=0");
  response.setHeader("Content-Type", "text/html");
  response.end("<title>smoke</title>");
});

const sid = { name: "sid", session: true, hasExpiry: false };
const remembered = { name: "remembered", session: false, hasExpiry: true };

async function runElectron(fixture, name, pages) {
  const configFile = join(directory, `${name}-config.json`);
  const resultFile = join(directory, `${name}-result.json`);
  await writeFile(
    configFile,
    JSON.stringify({
      directory,
      keyFile: join(directory, "session-key"),
      resultFile,
      origin: `http://127.0.0.1:${server.address().port}`,
      pages,
    }),
  );
  const child = spawn(require("electron"), [fixture, configFile], {
    stdio: ["ignore", "ignore", "pipe"],
  });
  let errors = "";
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  const timer = setTimeout(() => child.kill("SIGKILL"), RUN_TIMEOUT_MS);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  }).finally(() => clearTimeout(timer));
  assert.equal(code, 0, `${name}: Electron exited ${code}\n${errors}`);
  return JSON.parse(await readFile(resultFile, "utf8"));
}

try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const fixture = join(directory, "fixture.cjs");
  await build({
    entryPoints: [
      fileURLToPath(
        new URL("../test/fixtures/browser-sessions-smoke.ts", import.meta.url),
      ),
    ],
    outfile: fixture,
    bundle: true,
    platform: "node",
    format: "cjs",
    logLevel: "error",
    conditions: ["source"],
    external: ["electron"],
  });

  const first = await runElectron(fixture, "sign-in", ["/sign-in"]);
  assert.deepEqual(first.atQuit, [remembered, sid]);
  const snapshot = await readFile(
    join(directory, "user-data", "browser-sessions.json"),
    "utf8",
  );
  assert.ok(!snapshot.includes(sessionValue));

  const second = await runElectron(fixture, "sign-out", [
    "/check",
    "/sign-out",
  ]);
  assert.deepEqual(second.beforeRestore, [remembered]);
  assert.deepEqual(second.outcome, { restored: 1, skipped: 0 });
  assert.deepEqual(second.afterRestore, [remembered, sid]);
  const check = received.find((request) => request.url === "/check");
  assert.ok(check.cookie.includes(`sid=${sessionValue}`));
  assert.ok(check.cookie.includes("remembered=yes"));
  assert.deepEqual(second.atQuit, [remembered]);

  const third = await runElectron(fixture, "signed-out", []);
  assert.deepEqual(third.outcome, { restored: 0, skipped: 0 });
  assert.deepEqual(third.afterRestore, [remembered]);
  console.log("browser sessions smoke ok");
} finally {
  server.closeAllConnections();
  server.close();
  await rm(directory, { recursive: true, force: true });
}
