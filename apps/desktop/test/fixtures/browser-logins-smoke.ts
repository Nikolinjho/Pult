import "./electron-smoke-setup.js";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { app, BrowserWindow } from "electron";
import { z } from "zod";
import type { KeychainStore } from "../../src/browser-logins/keychain.js";
import {
  fillLogin,
  inspectLoginPage,
} from "../../src/browser-logins/login-page.js";
import { createLoginService } from "../../src/browser-logins/login-service.js";
import { createLoginStore } from "../../src/browser-logins/login-store.js";
import {
  isOpeningSignInWindow,
  openSignInWindow,
} from "../../src/browser-logins/sign-in-window.js";
import type { SignInPage } from "../../src/browser-logins/sign-in.js";
import { createDesktopBrowserBroker } from "../../src/desktop-browser-broker.js";
import {
  createDesktopBrowserViewManager,
  PULT_BROWSER_PARTITION,
} from "../../src/desktop-browser-view.js";

const WAIT_MS = 28_000;

const configSchema = z.object({
  directory: z.string(),
  resultFile: z.string(),
  preload: z.string(),
  username: z.string(),
  password: z.string(),
  wrongPassword: z.string(),
  oneTimeCode: z.string(),
  wrongCode: z.string(),
  origins: z.object({
    good: z.string(),
    wrong: z.string(),
    redirecting: z.string(),
    code: z.string(),
    autoCode: z.string(),
    cancelledCode: z.string(),
    forward307: z.string(),
    forward308: z.string(),
    refusing: z.string(),
    rooted: z.string(),
    inside: z.string(),
    page: z.string(),
    closed: z.string(),
    unsaved: z.string(),
  }),
});

type Config = z.infer<typeof configSchema>;

async function until(isReady: () => boolean, name: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!isReady()) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${name}`);
    await delay(50);
  }
}

function memoryKeychain(): KeychainStore {
  const items = new Map<string, string>();
  return {
    read: async (service, account) =>
      items.get(`${service}/${account}`) ?? null,
    async write(service, account, secret) {
      items.set(`${service}/${account}`, secret);
    },
    async remove(service, account) {
      items.delete(`${service}/${account}`);
    },
  };
}

async function checkSignInPage(config: Config, page: SignInPage) {
  const { page: origin, closed } = config.origins;
  try {
    const redirected = await page.load(`${origin}/script-redirect`);
    await delay(300);
    const redirectedUrl = page.url();
    const loaded = await page.load(`${origin}/login`);
    const filled = await page.run(fillLogin, {
      expectedOrigin: origin,
      username: config.username,
      password: config.password,
    });
    await delay(1_000);
    const lateWait = await page.waitForNavigation(100);
    const landedUrl = page.url();
    await page.run(inspectLoginPage, null);
    const idleWait = await page.waitForNavigation(300);
    return {
      redirected,
      redirectedUrl,
      loaded,
      filled,
      lateWait,
      landedUrl,
      idleWait,
      serverError: await page.load(`${origin}/broken`),
      closedPort: await page.load(`${closed}/`),
      emptyAnswer: await page.load(`${origin}/empty`),
      download: await page.load(`${origin}/download`),
    };
  } finally {
    page.close();
  }
}

async function main() {
  const config = configSchema.parse(
    JSON.parse(readFileSync(z.string().parse(process.argv.at(-1)), "utf8")),
  );
  const { origins } = config;
  app.setPath("userData", join(config.directory, "user-data"));
  app.disableHardwareAcceleration();
  app.on("window-all-closed", () => {});
  await app.whenReady();

  const hiddenWindows: BrowserWindow[] = [];
  const hiddenUrls: string[] = [];
  const hiddenPages: Array<{ preload: unknown; notifications: unknown }> = [];
  app.on("browser-window-created", (_event, window) => {
    if (!isOpeningSignInWindow()) return;
    hiddenWindows.push(window);
    window.webContents.once("did-start-navigation", (event) =>
      hiddenUrls.push(event.url),
    );
    window.webContents.once("did-finish-load", () => {
      void window.webContents
        .executeJavaScript(
          "Notification.requestPermission().then((notifications) => ({ preload: typeof smokePreload, notifications }))",
        )
        .then((report) => hiddenPages.push(report))
        .catch(() => {});
    });
  });

  const log: string[] = [];
  const store = await createLoginStore({
    file: join(config.directory, "browser-logins.json"),
    keychain: memoryKeychain(),
    log: (message) => log.push(message),
  });
  for (const origin of [
    origins.good,
    origins.redirecting,
    origins.code,
    origins.autoCode,
    origins.cancelledCode,
    origins.forward307,
    origins.forward308,
    origins.refusing,
    origins.inside,
  ])
    await store.save({
      loginUrl: `${origin}/login`,
      allowHttp: true,
      username: config.username,
      password: config.password,
    });
  await store.save({
    loginUrl: `${origins.rooted}/`,
    allowHttp: true,
    username: config.username,
    password: config.password,
  });
  await store.save({
    loginUrl: `${origins.wrong}/login`,
    allowHttp: true,
    username: config.username,
    password: config.wrongPassword,
  });

  const requests: string[] = [];
  const offered: string[] = [];
  const manager = createDesktopBrowserViewManager({
    dispatchAppCommand: () => {},
    focusHostWebContents: () => {},
    onMainFrame(event) {
      if (event.kind === "requested") requests.push(event.url);
      service.handleMainFrame(event);
    },
    pagePreloadPath: config.preload,
    resolveAppCommand: () => null,
  });
  const openPage = (origin: string) => {
    manager.session();
    return openSignInWindow({ partition: PULT_BROWSER_PARTITION, origin });
  };
  const service = createLoginService({
    store,
    openPage,
    loadInTab: manager.loadInTab,
    onSignInForm: ({ loginUrl }) => offered.push(loginUrl),
    now: Date.now,
    log: (message) => log.push(message),
  });
  const answeredCodes = new Set<string>();
  service.subscribe(() => {
    for (const request of service.codeRequests()) {
      const step = `${request.id} ${request.state}`;
      if (request.state === "checking" || answeredCodes.has(step)) continue;
      answeredCodes.add(step);
      setTimeout(() => {
        if (new URL(request.loginUrl).origin === origins.cancelledCode)
          void service.cancelCode(request.id);
        else
          service.enterCode(
            request.id,
            request.state === "rejected"
              ? config.oneTimeCode
              : config.wrongCode,
          );
      });
    }
  });
  const broker = createDesktopBrowserBroker({ manager, product: "Pult smoke" });
  const hosts = [0, 1].map(() => {
    const window = new BrowserWindow({ width: 900, height: 700, show: false });
    broker.registerWindow(window);
    return window;
  });
  const [first, second] = hosts;
  if (!first || !second) throw new Error("Host windows are missing");

  function open(hostWindow: BrowserWindow, tabId: string, url: string) {
    manager.attach({
      hostWindow,
      request: {
        threadId: "thread-1",
        tabId,
        url,
        bounds: { x: 0, y: 0, width: 900, height: 700 },
        visible: true,
      },
    });
    const tab = manager
      .getAutomationTabs({
        hostWebContentsId: hostWindow.webContents.id,
        threadId: "thread-1",
      })
      .find((candidate) => candidate.tabId === tabId);
    if (!tab) throw new Error(`Tab ${tabId} did not open`);
    return tab.webContents;
  }
  const readText = (tab: ReturnType<typeof open>) =>
    tab.executeJavaScript("document.body.innerText");
  const status = (origin: string) => store.findByOrigin(origin)?.status;

  async function listKnownTabs() {
    const tabs = [];
    for (const instance of broker.listInstances()) {
      const result = await broker.execute({
        type: "desktop.browser.list_tabs",
        instanceId: instance.instanceId,
        generation: instance.generation,
        threadId: "thread-1",
      });
      if ("tabs" in result) tabs.push(...result.tabs.map((tab) => tab.tabId));
    }
    return tabs.sort();
  }

  const signInPage = await checkSignInPage(config, openPage(origins.page));
  hiddenWindows.length = 0;

  const wrong = open(first, "wrong", `${origins.wrong}/job/42`);
  await until(() => hiddenWindows.length > 0, "the hidden window opened");
  const typed = await wrong.executeJavaScript(
    'document.querySelector("[name=j_username]").value = "typed by the user"',
  );
  const typing = open(first, "typing", `${origins.good}/job/44`);
  await until(
    () => hiddenWindows.length === 2 && !typing.isLoadingMainFrame(),
    "the form for typing opened",
  );
  await typing.executeJavaScript(
    'document.querySelector("[name=j_username]").value = "still typing"',
  );
  const tabs = [
    open(first, "first", `${origins.good}/job/42`),
    open(second, "second", `${origins.good}/job/43`),
  ];
  open(first, "redirecting", `${origins.redirecting}/job/42`);
  const codeTabs = [
    open(first, "code", `${origins.code}/job/42`),
    open(first, "autoCode", `${origins.autoCode}/job/42`),
  ];
  open(first, "cancelledCode", `${origins.cancelledCode}/job/42`);
  open(first, "forward307", `${origins.forward307}/job/42`);
  open(first, "forward308", `${origins.forward308}/job/42`);
  open(first, "refusing", `${origins.refusing}/login`);
  const rootedPage = open(first, "rootedPage", `${origins.rooted}/`);
  const rootedId = store.findByOrigin(origins.rooted)?.id ?? "";
  await until(() => service.isSigningIn(rootedId), "the root site started");
  const rooted = [
    rootedPage,
    open(second, "rootedScript", `${origins.rooted}/script/42`),
  ];
  const inside = open(first, "inside", `${origins.inside}/credentials/new`);
  await until(() => hiddenWindows.length === 11, "every site started once");
  const hiddenIds = hiddenWindows
    .filter((window) => !window.isDestroyed())
    .map((window) => window.webContents.id);
  const visibleToAgents = {
    broker: await listKnownTabs(),
    listed: hosts.flatMap((window) =>
      manager
        .listTabs({ hostWebContentsId: window.webContents.id, threadId: null })
        .map((tab) => tab.tabId),
    ),
    hiddenAutomationTabs: hosts.flatMap((window) =>
      manager
        .getAutomationTabs({
          hostWebContentsId: window.webContents.id,
          threadId: "thread-1",
        })
        .filter((tab) => hiddenIds.includes(tab.webContents.id)),
    ).length,
  };

  await until(
    () => tabs.every((tab) => tab.getURL().includes("/job/")),
    "both tabs returned to the requested page",
  );
  await until(
    () =>
      [
        origins.wrong,
        origins.redirecting,
        origins.code,
        origins.autoCode,
        origins.cancelledCode,
        origins.forward307,
        origins.forward308,
        origins.refusing,
      ].every((origin) => (status(origin)?.state ?? "never") !== "never"),
    "failed sites stopped",
  );
  await until(
    () => codeTabs.every((tab) => tab.getURL().includes("/job/")),
    "tabs of the sites with a code returned to the requested page",
  );
  await until(
    () => rooted.every((tab) => !tab.getURL().includes("/login")),
    "both tabs left the sign-in page behind the root",
  );
  await until(
    () => hiddenWindows.every((window) => window.isDestroyed()),
    "every hidden window closed",
  );
  const ownForm = open(first, "ownForm", `${origins.rooted}/credentials/new`);
  await until(
    () =>
      ownForm.getURL().endsWith("/credentials/new") &&
      !ownForm.isLoadingMainFrame(),
    "the page with its own password form opened",
  );
  await delay(1_500);
  const wrongField = await wrong.executeJavaScript(
    'document.querySelector("[name=j_username]").value',
  );
  const wrongRequests = requests.filter((url) =>
    url.startsWith(origins.wrong),
  ).length;
  manager.navigate({
    hostWindow: first,
    request: { tabId: "wrong", url: `${origins.wrong}/job/42` },
  });
  await delay(1_500);

  const result = {
    signInPage,
    typed,
    wrongField,
    wrongRequests,
    typingUrl: typing.getURL(),
    typingText: await typing.executeJavaScript(
      'document.querySelector("[name=j_username]")?.value ?? null',
    ),
    liveHiddenWindows: hiddenIds.length,
    visibleToAgents,
    hiddenPages,
    tabPreload: await wrong.executeJavaScript("typeof smokePreload"),
    tabUrls: tabs.map((tab) => tab.getURL()),
    rootedUrls: rooted.map((tab) => tab.getURL()),
    insideUrl: inside.getURL(),
    codeUrls: codeTabs.map((tab) => tab.getURL()),
    ownFormUrl: ownForm.getURL(),
    tabTexts: await Promise.all(tabs.map(readText)),
    statuses: {
      good: status(origins.good),
      wrong: status(origins.wrong),
      redirecting: status(origins.redirecting),
      code: status(origins.code),
      autoCode: status(origins.autoCode),
      cancelledCode: status(origins.cancelledCode),
      forward307: status(origins.forward307),
      forward308: status(origins.forward308),
      refusing: status(origins.refusing),
      rooted: status(origins.rooted),
      inside: status(origins.inside),
    },
    hiddenUrls: [...hiddenUrls],
    hiddenWindowsOpened: hiddenWindows.length,
    hiddenWindowsLeft: hiddenWindows.filter((window) => !window.isDestroyed())
      .length,
    log,
  };
  const unsaved = open(first, "unsaved", `${origins.unsaved}/job/42`);
  await until(() => offered.length > 0, "the unsaved site was offered");
  const signIn = (password: string) =>
    service.signInOnce({
      loginUrl: offered[0] ?? "",
      allowHttp: true,
      username: config.username,
      password,
    });
  const once = [
    await signIn(config.wrongPassword),
    await signIn(config.password),
  ];
  await until(
    () => unsaved.getURL().endsWith("/job/42") && !unsaved.isLoadingMainFrame(),
    "the tab of the unsaved site returned to the requested page",
  );
  const signInOnce = {
    offered,
    results: once,
    text: await readText(unsaved),
    isSaved: status(origins.unsaved) !== undefined,
  };
  writeFileSync(config.resultFile, JSON.stringify({ ...result, signInOnce }));
  service.dispose();
  broker.dispose();
  manager.destroyAll();
  for (const window of hosts) window.destroy();
  app.quit();
}

void main();
