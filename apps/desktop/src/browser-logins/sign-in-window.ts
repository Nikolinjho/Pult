import {
  BrowserWindow,
  type Event,
  type Session,
  type WebContents,
} from "electron";
import { guardMainFrameNavigation } from "../desktop-browser-view.js";
import { isAllowedBrowserUrl } from "../desktop-browser-policy.js";
import { runInPage, type BlockedRequests, type SignInPage } from "./sign-in.js";

const ERR_ABORTED = -3;
const FIRST_SERVER_ERROR_STATUS = 500;
const DOWNLOAD_WAIT_MS = 1_000;

interface GuardedPage {
  origin: string;
  onBlocked: (kind: keyof BlockedRequests) => void;
}

const guardedSessions = new WeakMap<Session, Map<number, GuardedPage>>();

function guardSubmits(
  session: Session,
  webContentsId: number,
  guarded: GuardedPage,
): () => void {
  let pages = guardedSessions.get(session);
  if (!pages) {
    pages = new Map();
    guardedSessions.set(session, pages);
  }
  const active = pages;
  if (active.size === 0)
    session.webRequest.onBeforeRequest(
      { urls: ["<all_urls>"], types: ["mainFrame", "subFrame"] },
      (details, callback) => {
        const page =
          details.webContentsId === undefined
            ? undefined
            : active.get(details.webContentsId);
        const cancel =
          page !== undefined &&
          !["GET", "HEAD"].includes(details.method.toUpperCase()) &&
          URL.parse(details.url)?.origin !== page.origin;
        callback({ cancel });
        if (cancel)
          page.onBlocked(
            details.resourceType === "mainFrame" ? "page" : "frame",
          );
      },
    );
  active.set(webContentsId, guarded);
  return () => {
    active.delete(webContentsId);
    if (active.size === 0) session.webRequest.onBeforeRequest(null);
  };
}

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

export function openSignInWindow(options: {
  partition: string;
  origin: string;
}): SignInPage {
  const window = createHiddenWindow(options.partition);
  const { webContents } = window;
  const { session } = webContents;
  const watchers = new Set<() => void>();
  let navigations = 0;
  let navigationsBeforeRun = 0;
  let downloads = 0;
  let failed = false;
  let redirected = false;
  let answerStatus: number | null = null;
  const blocked: BlockedRequests = { page: 0, frame: 0 };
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
    releaseGuard();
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

  const releaseGuard = guardSubmits(session, webContents.id, {
    origin: options.origin,
    onBlocked(kind) {
      blocked[kind] += 1;
    },
  });
  webContents.setAudioMuted(true);
  webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  guardMainFrameNavigation(webContents, isAllowedBrowserUrl);
  session.on("will-download", cancelDownload);
  window.once("closed", close);
  webContents.on("will-prevent-unload", (event) => event.preventDefault());
  webContents.on("render-process-gone", close);
  webContents.on("did-start-navigation", (event) => {
    if (event.isMainFrame && !event.isSameDocument) redirected = false;
  });
  webContents.on("did-redirect-navigation", (event) => {
    if (event.isMainFrame) redirected = true;
  });
  webContents.on("did-navigate", (_event, _url, httpResponseCode) => {
    answerStatus = redirected ? null : httpResponseCode;
    finishNavigation(httpResponseCode >= FIRST_SERVER_ERROR_STATUS);
  });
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
      answerStatus = null;
      return runInPage(webContents, fn, input);
    },
    async waitForNavigation(timeoutMs) {
      const hasNavigated = () => navigations > navigationsBeforeRun && isIdle();
      if (await waitFor(hasNavigated, timeoutMs)) return "navigated";
      await waitFor(isIdle, null);
      return !closed && hasNavigated() ? "navigated" : "idle";
    },
    answerStatus: () => answerStatus,
    blockedRequests: () => ({ ...blocked }),
    close,
  };
}
