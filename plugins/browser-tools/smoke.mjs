import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { parseArgs, promisify } from "node:util";

const execute = promisify(execFile);
const { values } = parseArgs({
  options: {
    host: { type: "string" },
    instance: { type: "string" },
    generation: { type: "string" },
    thread: { type: "string" },
    artifacts: { type: "string" },
    help: { type: "boolean", short: "h" },
    harness: { type: "boolean", default: false },
    built: { type: "boolean", default: false },
  },
});
if (values.help) {
  console.log(
    "Usage: smoke:desktop [--harness [--built]] --host <id> --instance <id> --generation <id> --thread <id> --artifacts <directory>\nUses only the selected built-in Pult instance. --harness runs the production plugin via the official SDK harness against real Pult leases; --built loads compiled plugin bundles. Creates and closes its own tab.",
  );
  process.exit(0);
}
for (const option of ["host", "instance", "generation", "thread", "artifacts"])
  assert(values[option], `--${option} is required`);
await mkdir(values.artifacts, { recursive: true });
const scope = [
  "--host",
  values.host,
  "--instance",
  values.instance,
  "--generation",
  values.generation,
  "--thread",
  values.thread,
];
const checks = [];
const passed = (name) => {
  checks.push(name);
  console.log(`PASS ${name}`);
};
async function cli(args) {
  const result = await execute("pult", args, {
    timeout: 45000,
    maxBuffer: 2 * 1024 * 1024,
  });
  return JSON.parse(result.stdout);
}
const harness = values.harness
  ? await (
      await import("./smoke-harness.mjs")
    ).createSmokeHarness(values.thread, values.built)
  : null;
const tool = (args) =>
  harness
    ? harness.cli([...args, "--thread", values.thread, "--json"])
    : cli(["browser-tools", ...args, "--thread", values.thread, "--json"]);
const ref = (snapshot, label) => {
  const line = snapshot.tree
    .split("\n")
    .find(
      (line) => line.includes(`"${label}"`) && /\[ref=([^\]]+)\]/.test(line),
    );
  const found = line?.match(/\[ref=([^\]]+)\]/)?.[1];
  assert(found, `Element ref missing for ${label}`);
  return found;
};
const form = (label, button, result) =>
  `<form onsubmit="event.preventDefault(); document.querySelector('output').textContent='${result}'+document.querySelector('input').value"><label>${label}<input></label><button>${button}</button></form><output></output>`;
const secrets = [
  'Main-secret-"&<>-42',
  "Frame-secret-43",
  "Shadow-secret-44",
  "New-secret-45",
  "Inactive-secret-46",
];
const password = (label, value) =>
  `<label>${label}<input type="password" value="${value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")}"></label>`;
const assertPrivate = (result) => {
  for (const secret of secrets)
    assert(
      !JSON.stringify(result).includes(
        secret.slice(0, secret.indexOf("-secret") + 7),
      ),
      "Password must not appear in tool output",
    );
};
const childServer = createServer((_request, response) => {
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(
    `<!doctype html><meta charset="utf-8"><title>Внешний фрейм</title><h2>Содержимое фрейма</h2>${form("Имя во фрейме", "Сохранить во фрейме", "Фрейм: ")}${password("Пароль во фрейме", secrets[1])}`,
  );
});
await new Promise((resolve, reject) => {
  childServer.once("error", reject);
  childServer.listen(0, "::", resolve);
});
const childOrigin = `http://localhost:${childServer.address().port}`;
const server = createServer((request, response) => {
  if (request.url.startsWith("/broken/")) {
    response.statusCode = Number(request.url.match(/\d{3}/)[0]);
    response.end();
    return;
  }
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  if (request.url === "/broken") {
    response.end(
      `<!doctype html><meta charset="utf-8"><title>Сломанная страница</title><h1>Сломанная страница</h1><script>console.error("Корзина не загрузилась", "token=smoke-secret-47")</script><script>throw new Error("Итог не посчитан")</script><script>fetch("/broken/500?token=smoke-secret-47");fetch("http://127.0.0.1:1/closed").catch(()=>{});const stop=new AbortController();fetch("/slow",{signal:stop.signal}).catch(()=>{});stop.abort()</script><img alt="" src="/broken/404">`,
    );
    return;
  }
  response.end(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Browser Tools smoke</title><h1>${request.url === "/next" ? "Вторая страница" : "Проверка Browser Tools"}</h1>${form("Имя", "Сохранить", "Сохранено: ")}${password("Пароль", secrets[0])}${password("Неактивный пароль", secrets[4]).replace('type="password"', 'type="password" style="pointer-events:none"')}<div id="shadow"></div><script>document.querySelector('#shadow').attachShadow({mode:'open'}).innerHTML=${JSON.stringify(password("Пароль в shadow", secrets[2]))}</script><iframe title="Внешний фрейм" src="${childOrigin}"></iframe><a href="/next">Следующая страница</a>`,
  );
});
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const origin = `http://127.0.0.1:${server.address().port}`;
let tabId;
let brokenTabId;
let current;
try {
  const created = await cli([
    "browser",
    "create",
    ...scope,
    "--url",
    origin,
    "--json",
  ]);
  tabId = created.tab.tabId;
  const tabs = await tool(["tabs", "--host", values.host]);
  const entry = tabs.tabs.find((tab) => tab.target.tabId === tabId);
  assert(entry, "Created tab must be discoverable through the plugin");
  const snapshotArgs = [
    "snapshot",
    "--host",
    values.host,
    "--instance",
    values.instance,
    "--generation",
    values.generation,
    "--tab",
    tabId,
  ];
  const iframeDeadline = Date.now() + 10_000;
  let initialFailure;
  while (Date.now() < iframeDeadline) {
    try {
      current = await tool(snapshotArgs);
      if (current.tree.includes("Содержимое фрейма")) break;
    } catch (error) {
      initialFailure =
        error instanceof Error ? error.message : "Snapshot failed";
      current = undefined;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(
    current,
    `Initial page snapshot must become available: ${initialFailure ?? "no complete iframe tree"}`,
  );
  assertPrivate(current);
  assert(current.tree.includes("Проверка Browser Tools"));
  assert(current.tree.includes("Содержимое фрейма"));
  assert(
    current.frames.some(
      (frame) => frame.url.startsWith(childOrigin) && frame.parentId !== null,
    ),
  );
  await writeFile(
    join(values.artifacts, "initial.json"),
    JSON.stringify(current, null, 2),
  );
  passed(
    "native tab discovery and page snapshot including cross-origin iframe",
  );
  const frames = await tool(["frames", current.snapshotId]);
  assert(frames.frames.length >= 2);
  const inspected = await tool([
    "inspect",
    current.snapshotId,
    ref(current, "Сохранить"),
  ]);
  assert.equal(inspected.tagName.toLowerCase(), "button");
  assert(inspected.visible && inspected.enabled && inspected.bounds);
  passed("frame ancestry and element inspection with native bounds");
  for (const label of ["Пароль", "Пароль во фрейме", "Пароль в shadow"])
    assertPrivate(
      await tool(["inspect", current.snapshotId, ref(current, label)]),
    );
  current = await tool([
    "fill",
    current.snapshotId,
    ref(current, "Пароль"),
    "--value",
    secrets[3],
  ]);
  assertPrivate(current);
  if (harness) {
    const nativeResult = await harness.tool("browser_inspect", {
      snapshotId: current.snapshotId,
      ref: ref(current, "Пароль"),
    });
    assertPrivate(nativeResult);
    assert(
      (await harness.tool("browser_tabs", { hostId: values.host })).tabs.some(
        (entry) => entry.target.tabId === tabId,
      ),
    );
  }
  passed(
    "password values stay private in main document, iframe, shadow DOM and refreshed fill snapshot",
  );
  const obsolete = current.snapshotId;
  current = await tool([
    "fill",
    current.snapshotId,
    ref(current, "Имя"),
    "--value",
    "Ника",
  ]);
  await assert.rejects(tool(["click", obsolete, ref(current, "Сохранить")]));
  current = await tool([
    "click",
    current.snapshotId,
    ref(current, "Сохранить"),
  ]);
  assert(current.tree.includes("Сохранено: Ника"));
  await writeFile(
    join(values.artifacts, "after-click.json"),
    JSON.stringify(current, null, 2),
  );
  passed(
    "native fill and click return fresh snapshots and reject obsolete ids",
  );
  current = await tool([
    "fill",
    current.snapshotId,
    ref(current, "Имя во фрейме"),
    "--value",
    "Фрейм",
  ]);
  current = await tool([
    "click",
    current.snapshotId,
    ref(current, "Сохранить во фрейме"),
  ]);
  assert(current.tree.includes("Фрейм: Фрейм"));
  await writeFile(
    join(values.artifacts, "after-frame-click.json"),
    JSON.stringify(current, null, 2),
  );
  passed("fill and click work inside the cross-origin iframe");
  await cli([
    "browser",
    "capture",
    tabId,
    ...scope,
    "--output",
    join(values.artifacts, "browser.jpg"),
    "--json",
  ]);
  current = await tool([
    "click",
    current.snapshotId,
    ref(current, "Следующая страница"),
  ]);
  assert(current.tree.includes("Вторая страница"));
  await writeFile(
    join(values.artifacts, "after-navigation.json"),
    JSON.stringify(current, null, 2),
  );
  passed("navigation returns a snapshot of the new document");
  const broken = await cli([
    "browser",
    "create",
    ...scope,
    "--url",
    `${origin}/broken`,
    "--json",
  ]);
  brokenTabId = broken.tab.tabId;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const opened = await tool([...snapshotArgs.slice(0, -1), brokenTabId]);
  assert(opened.tree.includes("Сломанная страница"));
  const late = await tool(["errors", opened.snapshotId]);
  assert.equal(late.snapshotId, opened.snapshotId);
  assert(late.errors.some((error) => error.kind === "exception"));
  assert(late.errors.some((error) => error.kind === "console"));
  const loaded = await tool(["errors", opened.snapshotId, "--reload"]);
  await writeFile(
    join(values.artifacts, "errors.json"),
    JSON.stringify({ withoutReload: late, withReload: loaded }, null, 2),
  );
  assert.deepEqual(
    loaded.errors.map(({ kind, status }) => `${kind}:${status}`).sort(),
    [
      "console:null",
      "exception:null",
      "request:404",
      "request:500",
      "request:null",
    ],
  );
  assert(!JSON.stringify([late, loaded]).includes("smoke-secret-47"));
  await assert.rejects(tool(["frames", opened.snapshotId]));
  await tool(["release", loaded.snapshotId]);
  passed("page errors after reload, hidden secrets and a fresh snapshot id");
  const native = await cli(["browser", "tabs", ...scope, "--json"]);
  const control = native.tabs.find((tab) => tab.tabId === tabId)?.control;
  assert(control);
  await cli(["browser", "release", control.leaseId, ...scope, "--json"]);
  await assert.rejects(
    tool(["inspect", current.snapshotId, ref(current, "Сохранить")]),
  );
  current = await tool(snapshotArgs);
  assert(current.tree.includes("Вторая страница"));
  passed(
    "lease revocation invalidates references and allows a fresh connection",
  );
  await tool(["release", current.snapshotId]);
  current = undefined;
  const retained = await cli(["browser", "tabs", ...scope, "--json"]);
  assert(
    retained.tabs.some((tab) => tab.tabId === tabId && tab.control === null),
  );
  passed("release preserves the user tab and removes control");
  await writeFile(
    join(values.artifacts, "result.json"),
    JSON.stringify({ ok: true, checks }, null, 2),
  );
} catch (error) {
  console.error(
    `FAIL ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  if (current) await tool(["release", current.snapshotId]).catch(() => {});
  for (const id of [brokenTabId, tabId].filter(Boolean))
    await cli(["browser", "close", id, ...scope, "--json"]).catch(() => {});
  await harness?.close();
  await Promise.all(
    [server, childServer].map(
      (server) => new Promise((resolve) => server.close(resolve)),
    ),
  );
}
