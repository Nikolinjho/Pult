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
const RUN_TIMEOUT_MS = 50_000;
const username = "robin";
const password = `smoke "pass'word" пароль 🔑`;
const wrongPassword = "smoke-outdated-password";
const oneTimeCode = "246802";
const wrongCode = "135791";
const directory = await mkdtemp(join(tmpdir(), "pult-browser-logins-smoke-"));
const servers = [];

const loginForm = `<title>Sign in</title>
<form action="/session" method="post">
  <input type="text" name="j_username">
  <input type="password" name="j_password">
  <label><input type="checkbox" name="remember_me">Remember me</label>
  <button type="submit">Sign in</button>
</form>`;

const credentialForm = `<title>New credential</title>
<form action="/createCredential" method="post">
  <input type="text" name="title">
  <input type="password" name="secret">
  <button type="submit">Create</button>
</form>`;

async function startSite(name, options = {}) {
  const posts = [];
  const codes = [];
  const cookie = `sid-${name}=yes`;
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://site.example.test");
    const signedIn =
      options.keepsSession || (request.headers.cookie ?? "").includes(cookie);
    const redirect = (location, headers = {}) => {
      response.writeHead(302, { Location: location, ...headers });
      response.end();
    };
    const show = (html, status = 200) => {
      response.writeHead(status, { "Content-Type": "text/html;charset=utf-8" });
      response.end(html);
    };
    if (request.method === "POST") {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        const form = new URLSearchParams(body);
        if (pathname === "/confirm") {
          codes.push(form.get("otpAttempt"));
          return form.get("otpAttempt") === oneTimeCode
            ? redirect("/", { "Set-Cookie": `${cookie}; Path=/; HttpOnly` })
            : redirect("/confirm");
        }
        posts.push({
          path: pathname,
          username: form.get("j_username"),
          password: form.get("j_password"),
          remember: form.get("remember_me"),
        });
        setTimeout(() => {
          if (options.forward) {
            response.writeHead(options.forward.status, {
              Location: options.forward.target(),
            });
            response.end();
          } else if (options.refuses) show("Access denied", 401);
          else if (form.get("j_password") !== password) show(loginForm);
          else if (options.asksForCode) redirect("/confirm");
          else redirect("/", { "Set-Cookie": `${cookie}; Path=/; HttpOnly` });
        }, 200);
      });
      return;
    }
    if (pathname === "/login")
      return options.loginTarget
        ? redirect(options.loginTarget())
        : show(loginForm);
    if (pathname === "/confirm")
      return show(
        options.submitsCodeItself
          ? `<form method="post"><input name="otpAttempt" oninput="this.value.length === 6 && this.form.submit()"><button>Verify</button></form>`
          : '<form method="post"><input name="otpAttempt"></form>',
      );
    if (pathname === "/script-redirect")
      return show('<script>location.replace("/login")</script>');
    if (pathname === "/broken") return show("Bad gateway", 502);
    if (pathname === "/empty") {
      response.writeHead(204);
      return response.end();
    }
    if (pathname === "/download") {
      response.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment; filename=smoke.bin",
      });
      return response.end("smoke");
    }
    if (options.refuses) return show("<p>public page</p>");
    if (!signedIn && pathname.startsWith("/script/"))
      return show(
        `<script>location.replace("/login?from=" + encodeURIComponent(location.pathname))</script>`,
      );
    if (pathname === "/credentials/new" && signedIn)
      return show(credentialForm);
    if (!signedIn)
      return options.loginTarget
        ? show(loginForm)
        : redirect(`/login?from=${encodeURIComponent(pathname)}`);
    return show(`<p>page ${pathname}</p><input name="promo_code">`);
  });
  servers.push(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    posts,
    codes,
    server,
  };
}

async function runElectron(config) {
  const fixture = join(directory, "fixture.cjs");
  const configFile = join(directory, "config.json");
  await build({
    entryPoints: [
      fileURLToPath(
        new URL("../test/fixtures/browser-logins-smoke.ts", import.meta.url),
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
  await writeFile(configFile, JSON.stringify(config), { mode: 0o600 });
  const child = spawn(require("electron"), [fixture, configFile], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      output += chunk;
    });
  const timer = setTimeout(() => child.kill("SIGKILL"), RUN_TIMEOUT_MS);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  }).finally(() => clearTimeout(timer));
  assert.equal(code, 0, `Electron exited ${code}\n${output}`);
  return {
    output,
    result: JSON.parse(await readFile(config.resultFile, "utf8")),
  };
}

try {
  const good = await startSite("good");
  const wrong = await startSite("wrong");
  const other = await startSite("other");
  const redirecting = await startSite("redirecting", {
    loginTarget: () => `${other.origin}/login`,
  });
  const code = await startSite("code", { asksForCode: true });
  const autoCode = await startSite("autoCode", {
    asksForCode: true,
    submitsCodeItself: true,
  });
  const cancelledCode = await startSite("cancelledCode", { asksForCode: true });
  const forward = (status) => ({
    forward: { status, target: () => `${other.origin}/session` },
  });
  const forward307 = await startSite("forward307", forward(307));
  const forward308 = await startSite("forward308", forward(308));
  const refusing = await startSite("refusing", { refuses: true });
  const rooted = await startSite("rooted");
  const inside = await startSite("inside", { keepsSession: true });
  const page = await startSite("page");
  const closed = await startSite("closed");
  const unsaved = await startSite("unsaved");
  await new Promise((resolve) => closed.server.close(resolve));
  const preload = join(directory, "preload.cjs");
  await writeFile(
    preload,
    'require("electron").contextBridge.exposeInMainWorld("smokePreload", true);',
  );

  const { output, result } = await runElectron({
    directory,
    resultFile: join(directory, "result.json"),
    preload,
    username,
    password,
    wrongPassword,
    oneTimeCode,
    wrongCode,
    origins: {
      good: good.origin,
      wrong: wrong.origin,
      redirecting: redirecting.origin,
      code: code.origin,
      autoCode: autoCode.origin,
      cancelledCode: cancelledCode.origin,
      forward307: forward307.origin,
      forward308: forward308.origin,
      refusing: refusing.origin,
      rooted: rooted.origin,
      inside: inside.origin,
      page: page.origin,
      closed: closed.origin,
      unsaved: unsaved.origin,
    },
  });

  assert.deepEqual(result.signInPage, {
    redirected: "loaded",
    redirectedUrl: `${page.origin}/login`,
    loaded: "loaded",
    filled: { outcome: "submitted" },
    lateWait: "navigated",
    landedUrl: `${page.origin}/`,
    idleWait: "idle",
    serverError: "unreachable",
    closedPort: "unreachable",
    emptyAnswer: "unreachable",
    download: "loaded",
  });

  const sent = {
    path: "/session",
    username,
    password,
    remember: "on",
  };
  assert.deepEqual(good.posts, [sent]);
  assert.deepEqual(result.tabUrls, [
    `${good.origin}/job/42`,
    `${good.origin}/job/43`,
  ]);
  assert.match(result.tabTexts[0], /page \/job\/42/);
  assert.match(result.tabTexts[1], /page \/job\/43/);
  assert.equal(result.statuses.good.state, "signed-in");

  assert.deepEqual(wrong.posts, [{ ...sent, password: wrongPassword }]);
  assert.equal(result.statuses.wrong.reason, "rejected");
  assert.equal(result.wrongField, "typed by the user");
  assert.equal(result.wrongRequests, 1);

  assert.deepEqual(other.posts, []);
  assert.deepEqual(redirecting.posts, []);
  assert.equal(result.statuses.redirecting.reason, "no-form");

  for (const site of [code, autoCode, cancelledCode])
    assert.equal(site.posts.length, 1);
  assert.deepEqual(code.codes, [wrongCode, oneTimeCode]);
  assert.deepEqual(autoCode.codes, [wrongCode, oneTimeCode]);
  assert.deepEqual(cancelledCode.codes, []);
  assert.equal(result.statuses.code.state, "signed-in");
  assert.equal(result.statuses.autoCode.state, "signed-in");
  assert.equal(result.statuses.cancelledCode.reason, "extra-step");
  assert.deepEqual(result.codeUrls, [
    `${code.origin}/job/42`,
    `${autoCode.origin}/job/42`,
  ]);

  for (const site of [forward307, forward308])
    assert.deepEqual(site.posts, [sent]);
  assert.equal(result.statuses.forward307.reason, "extra-step");
  assert.equal(result.statuses.forward308.reason, "extra-step");
  assert.deepEqual(refusing.posts, [sent]);
  assert.equal(result.statuses.refusing.reason, "rejected");

  assert.deepEqual(rooted.posts, [sent]);
  assert.equal(result.statuses.rooted.state, "signed-in");
  assert.deepEqual(result.rootedUrls, [
    `${rooted.origin}/`,
    `${rooted.origin}/script/42`,
  ]);
  assert.equal(result.ownFormUrl, `${rooted.origin}/credentials/new`);
  assert.deepEqual(inside.posts, []);
  assert.deepEqual(result.statuses.inside, { state: "never" });
  assert.equal(result.insideUrl, `${inside.origin}/credentials/new`);

  assert.deepEqual(result.signInOnce.offered, [
    `${unsaved.origin}/login?from=${encodeURIComponent("/job/42")}`,
  ]);
  assert.deepEqual(result.signInOnce.results, [
    { ok: false, reason: "rejected" },
    { ok: true },
  ]);
  assert.deepEqual(unsaved.posts, [{ ...sent, password: wrongPassword }, sent]);
  assert.match(result.signInOnce.text, /page \/job\/42/);
  assert.equal(result.signInOnce.isSaved, false);

  assert.match(result.typingUrl, /\/login\?from=/);
  assert.equal(result.typingText, "still typing");

  const tabIds = [
    "autoCode",
    "cancelledCode",
    "code",
    "first",
    "forward307",
    "forward308",
    "inside",
    "redirecting",
    "refusing",
    "rootedPage",
    "rootedScript",
    "second",
    "typing",
    "wrong",
  ];
  assert.ok(result.liveHiddenWindows > 0);
  assert.deepEqual(result.visibleToAgents.broker, tabIds);
  assert.deepEqual(result.visibleToAgents.listed.sort(), tabIds);
  assert.equal(result.visibleToAgents.hiddenAutomationTabs, 0);
  assert.ok(result.hiddenPages.length > 0);
  for (const hidden of result.hiddenPages)
    assert.deepEqual(hidden, { preload: "undefined", notifications: "denied" });
  assert.equal(result.tabPreload, "boolean");
  assert.equal(result.hiddenWindowsOpened, 12);
  assert.equal(
    result.hiddenUrls.at(-1),
    `${rooted.origin}/login?from=${encodeURIComponent("/script/42")}`,
  );
  assert.equal(result.hiddenWindowsLeft, 0);

  const journal = [output, ...result.log].join("\n");
  assert.ok(result.log.length > 0);
  for (const secret of [
    password,
    wrongPassword,
    oneTimeCode,
    wrongCode,
    username,
    "/job/",
    "/login",
  ])
    assert.ok(!journal.includes(secret), "The journal holds private data");
  console.log("browser logins smoke ok");
} finally {
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  await rm(directory, { recursive: true, force: true });
}
