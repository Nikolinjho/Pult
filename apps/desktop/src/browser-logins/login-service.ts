import type { WebContents } from "electron";
import type { BrowserMainFrameEvent } from "../desktop-browser-view.js";
import type {
  BrowserLogin,
  ExpectedLogin,
  LoginStatus,
  LoginStore,
} from "./login-store.js";
import {
  checkSignedIn,
  isCancelled,
  isLoginPath,
  runInPage,
  signInWithPassword,
  startsSignIn,
  waitForPageForm,
  type PageForm,
  type SignInOutcome,
  type SignInPage,
} from "./sign-in.js";

const SIGN_IN_LIMIT_MS = 30_000;
const REPEAT_WINDOW_MS = 60_000;
const UNEXPECTED_FORM_PAUSE_MS = 60_000;
const REQUESTED_URL_MAX_AGE_MS = 15_000;
const MANUAL_SIGN_IN_WATCH_MS = 10 * 60_000;

export type SignInResult = "signed-in" | "needs-user" | "not-saved";

export interface LoginService {
  signIn(origin: string): Promise<SignInResult>;
  retry(id: string): Promise<SignInResult>;
  beginManualSignIn(id: string): void;
  handleMainFrame(event: BrowserMainFrameEvent): void;
  dispose(): void;
}

interface TabState {
  requested: { url: string; at: number } | null;
  requestOrder: number;
  returnUrl: string | null;
  returnOrder: number;
  waiting: boolean;
  check: AbortController | null;
}

interface RunningAttempt {
  id: string;
  revision: number | null;
  controller: AbortController;
  outcome: Promise<SignInOutcome>;
}

interface ManualWatch {
  until: number;
  checking: boolean;
  checkAgain: boolean;
}

export function createLoginService(options: {
  store: LoginStore;
  openPage: () => SignInPage;
  loadInTab: (webContents: WebContents, url: string) => void;
  now: () => number;
  log: (message: string) => void;
}): LoginService {
  const { store, openPage, loadInTab, now, log } = options;
  const lifetime = new AbortController();
  const tabs = new WeakMap<WebContents, TabState>();
  const attempts = new Map<string, RunningAttempt>();
  const watches = new Map<string, ManualWatch>();
  const lastSignIns = new Map<
    string,
    { revision: number | null; at: number; order: number }
  >();
  const pausedUrls = new Map<string, number>();
  let order = 0;

  const unsubscribe = store.subscribe(() => {
    for (const attempt of attempts.values()) {
      if (store.revision(attempt.id) !== attempt.revision)
        attempt.controller.abort();
    }
  });

  function tabState(webContents: WebContents): TabState {
    let tab = tabs.get(webContents);
    if (!tab) {
      tab = {
        requested: null,
        requestOrder: 0,
        returnUrl: null,
        returnOrder: 0,
        waiting: false,
        check: null,
      };
      tabs.set(webContents, tab);
    }
    return tab;
  }

  function findById(id: string): BrowserLogin | null {
    return store.list().find((login) => login.id === id) ?? null;
  }

  function mayStart(login: BrowserLogin): boolean {
    return (
      !lifetime.signal.aborted &&
      login.enabled &&
      login.status.state !== "needs-user"
    );
  }

  function activeWatch(login: BrowserLogin): ManualWatch | null {
    const watch = watches.get(login.id);
    if (!watch || !login.enabled) return null;
    if (now() < watch.until) return watch;
    watches.delete(login.id);
    return null;
  }

  function recentSignIn(login: BrowserLogin): { order: number } | null {
    const last = lastSignIns.get(login.id);
    return last &&
      last.revision === store.revision(login.id) &&
      now() - last.at < REPEAT_WINDOW_MS
      ? last
      : null;
  }

  function isPaused(url: string): boolean {
    for (const [paused, until] of pausedUrls)
      if (until <= now()) pausedUrls.delete(paused);
    return pausedUrls.has(url);
  }

  async function writeStatus(
    login: BrowserLogin,
    status: LoginStatus,
    expected: ExpectedLogin,
  ): Promise<void> {
    if (status.state === "needs-user")
      log(`Sign-in to ${login.origin} needs the user: ${status.reason}`);
    try {
      await store.setStatus(login.id, status, expected);
    } catch {
      log(`Could not save the sign-in status of ${login.origin}`);
    }
  }

  async function recordSignIn(
    login: BrowserLogin,
    revision: number,
  ): Promise<void> {
    const at = now();
    order += 1;
    lastSignIns.set(login.id, { revision, at, order });
    await writeStatus(
      login,
      { state: "signed-in", at },
      { revision, status: login.status },
    );
  }

  async function withTimeLimit<T>(
    controller: AbortController,
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const timer = setTimeout(
      () =>
        controller.abort(
          new DOMException("Sign-in took too long", "TimeoutError"),
        ),
      SIGN_IN_LIMIT_MS,
    );
    const cancel = () => controller.abort();
    lifetime.signal.addEventListener("abort", cancel, { once: true });
    if (lifetime.signal.aborted) cancel();
    try {
      return await work(controller.signal);
    } finally {
      clearTimeout(timer);
      lifetime.signal.removeEventListener("abort", cancel);
    }
  }

  async function withHiddenPage<T>(
    signal: AbortSignal,
    work: (page: SignInPage) => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted();
    const page = openPage();
    const close = () => page.close();
    signal.addEventListener("abort", close, { once: true });
    try {
      return await work(page);
    } finally {
      signal.removeEventListener("abort", close);
      close();
    }
  }

  async function readCredentials(
    login: BrowserLogin,
  ): Promise<{ username: string; password: string } | null> {
    try {
      return await store.credentials(login.id);
    } catch {
      return null;
    }
  }

  async function runAttempt(
    login: BrowserLogin,
    returnUrl: string,
    signal: AbortSignal,
  ): Promise<SignInOutcome> {
    try {
      const credentials = await readCredentials(login);
      signal.throwIfAborted();
      if (!credentials) return { ok: false, reason: "keychain" };
      return await withHiddenPage(signal, (page) =>
        signInWithPassword({ page, login, credentials, returnUrl, signal }),
      );
    } catch {
      return {
        ok: false,
        reason: isCancelled(signal) ? "cancelled" : "unreachable",
      };
    }
  }

  async function finishAttempt(
    login: BrowserLogin,
    revision: number,
    outcome: SignInOutcome,
  ): Promise<void> {
    if (outcome.ok) {
      await recordSignIn(login, revision);
      return;
    }
    if (outcome.reason === "cancelled" || outcome.reason === "unexpected-form")
      return;
    if (outcome.reason === "unreachable") {
      log(`Sign-in to ${login.origin} did not finish: unreachable`);
      return;
    }
    await writeStatus(
      login,
      { state: "needs-user", at: now(), reason: outcome.reason },
      { revision },
    );
  }

  function attemptSignIn(
    login: BrowserLogin,
    returnUrl: string,
  ): Promise<SignInOutcome> {
    const revision = store.revision(login.id);
    const running = attempts.get(login.origin);
    if (running?.id === login.id && running.revision === revision)
      return running.outcome;
    if (revision === null)
      return Promise.resolve({ ok: false, reason: "cancelled" });
    running?.controller.abort();
    const controller = new AbortController();
    const run = async (): Promise<SignInOutcome> => {
      const outcome = await withTimeLimit(controller, (signal) =>
        runAttempt(login, returnUrl, signal),
      );
      await finishAttempt(login, revision, outcome);
      return outcome;
    };
    const attempt: RunningAttempt = {
      id: login.id,
      revision,
      controller,
      outcome: run().finally(() => {
        if (attempts.get(login.origin) === attempt)
          attempts.delete(login.origin);
      }),
    };
    attempts.set(login.origin, attempt);
    return attempt.outcome;
  }

  async function checkManualSignIn(
    login: BrowserLogin,
    watch: ManualWatch,
  ): Promise<void> {
    if (watch.checking) {
      watch.checkAgain = true;
      return;
    }
    const revision = store.revision(login.id);
    if (revision === null) return;
    watch.checking = true;
    try {
      do {
        watch.checkAgain = false;
        const result = await withTimeLimit(new AbortController(), (signal) =>
          withHiddenPage(signal, (page) =>
            checkSignedIn({ page, login, url: `${login.origin}/`, signal }),
          ),
        ).catch(() => "unreachable");
        if (result === "signed-in") {
          watches.delete(login.id);
          await recordSignIn(login, revision);
          return;
        }
      } while (watch.checkAgain && !lifetime.signal.aborted);
    } finally {
      watch.checking = false;
    }
  }

  function rememberReturnUrl(tab: TabState, login: BrowserLogin): void {
    if (tab.waiting && tab.requestOrder === tab.returnOrder) return;
    const requested = tab.requested;
    tab.returnOrder = tab.requestOrder;
    tab.returnUrl =
      requested &&
      URL.parse(requested.url)?.origin === login.origin &&
      now() - requested.at <= REQUESTED_URL_MAX_AGE_MS
        ? requested.url
        : `${login.origin}/`;
  }

  function watchTabForm(
    webContents: WebContents,
    accepts: (found: PageForm) => boolean,
    signal: AbortSignal,
  ): Promise<PageForm | null> {
    return waitForPageForm({
      page: {
        run: (fn, input) => runInPage(webContents, fn, input),
        url: () => webContents.getURL(),
      },
      accepts,
      signal,
    }).catch(() => null);
  }

  async function returnToRequestedPage(
    webContents: WebContents,
    tab: TabState,
    login: BrowserLogin,
  ): Promise<void> {
    const found = await watchTabForm(webContents, () => true, lifetime.signal);
    if (
      found &&
      startsSignIn(found, login) &&
      !lifetime.signal.aborted &&
      !webContents.isDestroyed()
    )
      loadInTab(webContents, tab.returnUrl ?? `${login.origin}/`);
  }

  async function checkTab(
    webContents: WebContents,
    tab: TabState,
    origin: string,
    url: string,
    signal: AbortSignal,
  ): Promise<void> {
    const found = await watchTabForm(
      webContents,
      (form) => {
        const login = store.findByOrigin(origin);
        return login !== null && startsSignIn(form, login);
      },
      signal,
    );
    const login = store.findByOrigin(origin);
    if (!found || !login || signal.aborted || found.origin !== origin) return;
    if (!mayStart(login)) {
      const watch = activeWatch(login);
      if (watch && found.form === "none") await checkManualSignIn(login, watch);
      return;
    }
    if (!startsSignIn(found, login)) return;

    const recent = recentSignIn(login);
    if (recent && tab.requestOrder > recent.order) {
      await writeStatus(
        login,
        { state: "needs-user", at: now(), reason: "repeated" },
        { revision: store.revision(login.id) ?? 0 },
      );
      return;
    }
    tab.waiting = true;
    try {
      const outcome: SignInOutcome = recent
        ? { ok: true }
        : await attemptSignIn(login, tab.returnUrl ?? `${origin}/`);
      if (outcome.ok) await returnToRequestedPage(webContents, tab, login);
      else if (outcome.reason === "unexpected-form")
        pausedUrls.set(url, now() + UNEXPECTED_FORM_PAUSE_MS);
    } finally {
      tab.waiting = false;
    }
  }

  return {
    async signIn(origin) {
      const login = store.findByOrigin(origin);
      if (!login) return "not-saved";
      if (!mayStart(login)) return "needs-user";
      if (recentSignIn(login)) return "signed-in";
      const outcome = await attemptSignIn(login, `${login.origin}/`);
      return outcome.ok ? "signed-in" : "needs-user";
    },
    async retry(id) {
      const stopped = findById(id);
      if (!stopped) return "not-saved";
      if (!stopped.enabled || lifetime.signal.aborted) return "needs-user";
      lastSignIns.delete(id);
      const revision = store.revision(id);
      if (stopped.status.state === "needs-user" && revision !== null)
        await writeStatus(
          stopped,
          { state: "never" },
          { revision, status: stopped.status },
        );
      const login = findById(id);
      if (!login) return "not-saved";
      if (!mayStart(login)) return "needs-user";
      const outcome = await attemptSignIn(login, `${login.origin}/`);
      return outcome.ok ? "signed-in" : "needs-user";
    },
    beginManualSignIn(id) {
      watches.set(id, {
        until: now() + MANUAL_SIGN_IN_WATCH_MS,
        checking: false,
        checkAgain: false,
      });
    },
    handleMainFrame({ webContents, kind, url }) {
      if (lifetime.signal.aborted) return;
      const origin = URL.parse(url)?.origin;
      const login = origin ? store.findByOrigin(origin) : null;
      const tab = tabState(webContents);
      tab.check?.abort();
      tab.check = null;
      if (kind === "requested") {
        order += 1;
        tab.requestOrder = order;
        if (login && !isLoginPath(url, login))
          tab.requested = { url, at: now() };
        return;
      }
      if (!login || (!mayStart(login) && !activeWatch(login))) return;
      rememberReturnUrl(tab, login);
      if (tab.waiting || isPaused(url)) return;
      const check = new AbortController();
      tab.check = check;
      void checkTab(
        webContents,
        tab,
        login.origin,
        url,
        AbortSignal.any([check.signal, lifetime.signal]),
      );
    },
    dispose() {
      unsubscribe();
      lifetime.abort();
    },
  };
}
