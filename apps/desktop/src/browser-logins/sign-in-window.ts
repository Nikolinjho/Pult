import { BrowserWindow, type Event, type WebContents } from "electron";
import { guardMainFrameNavigation } from "../desktop-browser-view.js";
import { isAllowedBrowserUrl } from "../desktop-browser-policy.js";
import { runInPage, type SignInPage } from "./sign-in.js";

const ERR_ABORTED = -3;
const FIRST_SERVER_ERROR_STATUS = 500;
const DOWNLOAD_WAIT_MS = 1_000;

let openingWindow = false;

export function isOpeningSignInWindow(): boolean {
  return openingWindow;
}

function createHiddenWindow(partition: string): BrowserWindow {
  openingWindow = true;
  try {
    return new BrowserWindow({
      show: false,
      webPreferences: {
        partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        backgroundThrottling: false,
        disableDialogs: true,
      },
    });
  } finally {
    openingWindow = false;
  }
}

export function openSignInWindow(options: { partition: string }): SignInPage {
  const window = createHiddenWindow(options.partition);
  const { webContents } = window;
  const { session } = webContents;
  const watchers = new Set<() => void>();
  let navigations = 0;
  let navigationsBeforeRun = 0;
  let downloads = 0;
  let failed = false;
  let closed = false;
  let reportClosed = () => {};
  const whenClosed = new Promise<void>((resolve) => {
    reportClosed = resolve;
  });

  function notify(): void {
    for (const watcher of [...watchers]) watcher();
  }

  function finishNavigation(failure: boolean): void {
    navigations += 1;
    failed = failure;
    notify();
  }

  function close(): void {
    if (closed) return;
    closed = true;
    session.off("will-download", cancelDownload);
    if (!window.isDestroyed()) window.destroy();
    reportClosed();
    notify();
  }

  function cancelDownload(
    event: Event,
    _item: unknown,
    source: WebContents,
  ): void {
    if (source !== webContents) return;
    event.preventDefault();
    downloads += 1;
    notify();
  }

  function waitFor(
    isReady: () => boolean,
    timeoutMs: number | null,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (ready: boolean) => {
        clearTimeout(timer);
        watchers.delete(check);
        resolve(ready);
      };
      const check = () => {
        if (closed) finish(false);
        else if (isReady()) finish(true);
      };
      watchers.add(check);
      if (timeoutMs !== null)
        timer = setTimeout(() => finish(false), timeoutMs);
      check();
    });
  }

  const isIdle = () => !webContents.isLoadingMainFrame();

  webContents.setAudioMuted(true);
  webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  guardMainFrameNavigation(webContents, isAllowedBrowserUrl);
  session.on("will-download", cancelDownload);
  window.once("closed", close);
  webContents.on("will-prevent-unload", (event) => event.preventDefault());
  webContents.on("render-process-gone", close);
  webContents.on("did-navigate", (_event, _url, httpResponseCode) =>
    finishNavigation(httpResponseCode >= FIRST_SERVER_ERROR_STATUS),
  );
  webContents.on("did-navigate-in-page", (_event, _url, isMainFrame) => {
    if (isMainFrame) finishNavigation(failed);
  });
  webContents.on(
    "did-fail-load",
    (_event, errorCode, _description, _url, isMainFrame) => {
      if (isMainFrame && errorCode !== ERR_ABORTED) finishNavigation(true);
    },
  );
  webContents.on("did-stop-loading", notify);

  return {
    async load(url) {
      if (closed) return "unreachable";
      const navigationsBefore = navigations;
      const downloadsBefore = downloads;
      const loading = webContents.loadURL(url).catch(() => {});
      await Promise.race([loading, whenClosed]);
      await waitFor(isIdle, null);
      const loaded =
        navigations > navigationsBefore
          ? !failed
          : await waitFor(() => downloads > downloadsBefore, DOWNLOAD_WAIT_MS);
      return loaded && !closed ? "loaded" : "unreachable";
    },
    url: () => (closed ? "" : webContents.getURL()),
    async run(fn, input) {
      if (!(await waitFor(isIdle, null)))
        throw new Error("The sign-in window is closed");
      navigationsBeforeRun = navigations;
      return runInPage(webContents, fn, input);
    },
    async waitForNavigation(timeoutMs) {
      const navigated = await waitFor(
        () => navigations > navigationsBeforeRun && isIdle(),
        timeoutMs,
      );
      return navigated ? "navigated" : "idle";
    },
    close,
  };
}
