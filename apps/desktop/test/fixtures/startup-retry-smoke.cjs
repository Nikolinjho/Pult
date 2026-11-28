const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { chmod, mkdir, readFile, writeFile } = require("node:fs/promises");
const { join } = require("node:path");
const { app, ipcMain } = require("electron");

const desktopRoot = process.env.PULT_STARTUP_SMOKE_APP_PATH;
const dataDir = process.env.PULT_DATA_DIR;
const scenario = process.env.PULT_STARTUP_SMOKE_SCENARIO;
const loads = [];
let contents;
let serverDataDir = scenario === "foreign" ? `${dataDir}-foreign` : dataDir;

async function until(check) {
  const deadline = Date.now() + 12_000;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, `Не дождались результата: ${scenario}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function run() {
  const server = createServer((request, response) => {
    if (request.url === "/health") {
      response.end(JSON.stringify({ ok: true }));
    } else if (request.url === "/api/v1/system/config") {
      response.end(
        JSON.stringify({
          dataDir: serverDataDir,
          hostDaemonPort: 38987,
          voiceTranscriptionEnabled: false,
        }),
      );
    } else {
      response.setHeader("Content-Type", "text/html");
      response.end("<h1>Ready</h1>");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  process.env.PULT_SERVER_PORT = String(port);
  await mkdir(dataDir, { recursive: true });
  if (scenario === "crashed") {
    await new Promise((resolve) => server.close(resolve));
    const crashingRuntime = join(dataDir, "crashing-pult-app");
    await writeFile(
      crashingRuntime,
      '#!/bin/sh\necho "pult-app fixture failure" >&2\nexit 3\n',
    );
    await chmod(crashingRuntime, 0o755);
    process.env.PULT_DESKTOP_NODE_EXEC_PATH = crashingRuntime;
  }

  app.setAppPath(desktopRoot);
  app.setVersion(require(join(desktopRoot, "package.json")).version);
  app.on("browser-window-created", (_event, window) => {
    contents ??= window.webContents;
    const loadURL = window.webContents.loadURL.bind(window.webContents);
    window.webContents.loadURL = (target, options) => {
      loads.push(target);
      return loadURL(target, options);
    };
  });
  require(join(desktopRoot, "dist/main.js"));

  if (scenario === "crashed") {
    const logPath = join(dataDir, "logs", "desktop.log");
    let text = "";
    await until(async () => {
      text = await readFile(logPath, "utf8").catch(() => "");
      return text.includes("Could not start Pult");
    });
    assert.match(text, /pult-app fixture failure/);
  } else {
    if (scenario === "foreign") {
      await until(
        () =>
          contents?.getURL().startsWith("data:") &&
          contents.executeJavaScript(
            'document.querySelector("h1")?.textContent === "Pult server port conflict"',
          ),
      );
      const before = loads.length;
      ipcMain.emit(
        "pult-desktop:startup-action",
        { sender: contents, senderFrame: { url: contents.getURL() } },
        "retry",
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(loads.length, before);
      assert.equal(server.listening, true);

      serverDataDir = dataDir;
      await contents.executeJavaScript(
        'const retry = document.querySelector("[data-startup-action=retry]"); retry.click(); retry.click();',
      );
    }

    await until(() => contents?.getURL() === `${url}/`);
    await until(() =>
      contents.executeJavaScript(
        'document.querySelector("h1")?.textContent === "Ready"',
      ),
    );
    assert.equal(loads.filter((target) => target === url).length, 1);
    assert.equal(
      await contents.executeJavaScript(
        "window.pultDesktop.getInfo().then(info => info.serverDaemonLogsAvailable)",
      ),
      true,
    );
    assert.equal(
      await contents.executeJavaScript("typeof window.pultDesktop.selectServer"),
      "undefined",
    );
    server.close();
  }

  console.log("STARTUP_RETRY_SMOKE_OK");
  app.exit(0);
}

run().catch((error) => {
  console.error(error);
  app.exit(1);
});
