import { randomUUID } from "node:crypto";
import type {
  PultBrowserCodeRequest,
  PultBrowserSignInOnceResult,
} from "@pult/desktop-contract";
import type { WebContents } from "electron";
import type { BrowserMainFrameEvent } from "../desktop-browser-view.js";
import type { PasswordForm } from "./login-page.js";
import type {
  BrowserLogin,
  ExpectedLogin,
  LoginStatus,
  LoginStore,
  SaveLoginInput,
} from "./login-store.js";
import {
  checkSignedIn,
  hasEditedField,
  isCancelled,
  isDifferentForm,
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
const CODE_WAIT_MS = 5 * 60_000;
const REPEAT_WINDOW_MS = 60_000;
const UNEXPECTED_FORM_PAUSE_MS = 60_000;
const REQUESTED_URL_MAX_AGE_MS = 15_000;
const MANUAL_SIGN_IN_WATCH_MS = 10 * 60_000;
const SIGN_IN_SEGMENT =
  /^(?:login|log-in|log_in|signin|sign-in|sign_in|auth|sso)$/i;
const SIGN_OUT_SEGMENT =
  /^(?:logout|log-out|log_out|signout|sign-out|logoff)$/i;

export type SignInResult = "signed-in" | "needs-user" | "not-saved";

export interface SignInForm {
  hostWebContentsId: number;
  loginUrl: string;
}

export interface LoginService {
  signIn(origin: string): Promise<SignInResult>;
  retry(id: string): Promise<SignInResult>;
  signInOnce(input: SaveLoginInput): Promise<PultBrowserSignInOnceResult>;
  beginManualSignIn(id: string): void;
  codeRequests(): PultBrowserCodeRequest[];
  enterCode(requestId: string, code: string): void;
  cancelCode(requestId: string): Promise<void>;
  isSigningIn(id: string): boolean;
  subscribe(listener: () => void): () => void;
  handleMainFrame(event: BrowserMainFrameEvent): void;
  dispose(): void;
}

interface TabTarget {
  url: string;
  previousUrl: string | null;
  asked: boolean;
}

interface RequestedPage {
  url: string;
  at: number;
  order: number;
}

interface PasswordSignIn {
  avoidUrl: string | null;
  signInPath: string | null;
  signInForm: PasswordForm | null;
}

interface TabState {
  requested: RequestedPage | null;
  previous: RequestedPage | null;
  requestOrder: number;
  landedUrl: string | null;
  target: TabTarget | null;
  targetOrder: number;
  waiting: boolean;
  offeredOrigin: string | null;
  unsavedUrl: string | null;
  check: AbortController | null;
}

interface WaitingTab {
  url: string;
  target: TabTarget;
}

interface RunningAttempt {
  id: string;
  revision: number | null;
  controller: AbortController;
  outcome: Promise<SignInOutcome>;
}

interface TimeLimit {
  pauseWhile<T>(work: () => Promise<T>): Promise<T>;
}

interface PendingCode {
  request: PultBrowserCodeRequest;
  answer: ((code: string | null) => void) | null;
}

interface ManualWatch {
  until: number;
  checking: boolean;
  checkAgain: boolean;
}

function hasSegment(url: string, pattern: RegExp): boolean {
  return (URL.parse(url)?.pathname ?? "")
    .split("/")
    .some((segment) => pattern.test(segment));
}

function asksToSignIn(found: PageForm, origin: string, url: string): boolean {
  return (
    found.origin === origin &&
    (found.form === "password" ||
      (found.form === "identifier" && hasSegment(url, SIGN_IN_SEGMENT)))
  );
}

function unsavedLogin(loginUrl: string): BrowserLogin {
  const url = new URL(loginUrl);
  return {
    id: url.origin,
    origin: url.origin,
    loginUrl: url.href,
    allowHttp: url.protocol === "http:",
    enabled: true,
    status: { state: "never" },
  };
}

function cleanCode(code: string): string {
  const compact = code.replace(/\s+/g, "");
  return /^[\d-]+$/.test(compact) ? compact.replaceAll("-", "") : compact;
}

function hasPath(url: string, path: string | null): boolean {
  return path !== null && URL.parse(url)?.pathname === path;
}

export function createLoginService(options: {
  store: LoginStore;
  openPage: (origin: string) => SignInPage;
  loadInTab: (webContents: WebContents, url: string) => void;
  onSignInForm: (form: SignInForm) => void;
  now: () => number;
  log: (message: string) => void;
}): LoginService {
  const { store, openPage, loadInTab, onSignInForm, now, log } = options;
  const lifetime = new AbortController();
  const tabs = new WeakMap<WebContents, TabState>();
  const waitingTabs = new Map<WebContents, WaitingTab>();
  const attempts = new Map<string, RunningAttempt>();
  const watches = new Map<string, ManualWatch>();
  const lastSignIns = new Map<
    string,
    PasswordSignIn & { revision: number | null; at: number; order: number }
  >();
  const unconfirmed = new Map<string, number>();
  const pausedUrls = new Map<string, number>();
  const listeners = new Set<() => void>();
  const pendingCodes = new Map<string, PendingCode>();
  let order = 0;

  const unsubscribe = store.subscribe(() => {
    for (const attempt of attempts.values()) {
      if (
        store.revision(attempt.id) !== attempt.revision ||
        !findById(attempt.id)?.enabled
      )
        attempt.controller.abort();
    }
  });

  function notifyListeners(): void {
    for (const listener of listeners) listener();
  }

  function tabState(webContents: WebContents): TabState {
    let tab = tabs.get(webContents);
    if (!tab) {
      tab = {
        requested: null,
        previous: null,
        requestOrder: 0,
        landedUrl: null,
        target: null,
        targetOrder: 0,
        waiting: false,
        offeredOrigin: null,
        unsavedUrl: null,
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

  function recentSignIn(
    login: BrowserLogin,
  ): (PasswordSignIn & { order: number }) | null {
    const last = lastSignIns.get(login.id);
    return last &&
      last.revision === store.revision(login.id) &&
      now() - last.at < REPEAT_WINDOW_MS
      ? last
      : null;
  }

  function pauseUrl(url: string): void {
    pausedUrls.set(url, now() + UNEXPECTED_FORM_PAUSE_MS);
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

  function startRepeatGuard(
    login: BrowserLogin,
    revision: number,
    { avoidUrl, signInPath, signInForm }: PasswordSignIn,
  ): void {
    order += 1;
    lastSignIns.set(login.id, {
      revision,
      at: now(),
      order,
      avoidUrl,
      signInPath,
      signInForm,
    });
  }

  async function recordSignIn(
    login: BrowserLogin,
    revision: number,
  ): Promise<void> {
    await writeStatus(
      login,
      { state: "signed-in", at: now() },
      { revision, status: login.status },
    );
  }

  async function withTimeLimit<T>(
    controller: AbortController,
    work: (signal: AbortSignal, limit: TimeLimit) => Promise<T>,
  ): Promise<T> {
    const startTimer = () =>
      setTimeout(
        () =>
          controller.abort(
            new DOMException("Sign-in took too long", "TimeoutError"),
          ),
        SIGN_IN_LIMIT_MS,
      );
    let timer = startTimer();
    const limit: TimeLimit = {
      async pauseWhile(pausedWork) {
        clearTimeout(timer);
        try {
          return await pausedWork();
        } finally {
          timer = startTimer();
        }
      },
    };
    const cancel = () => controller.abort();
    lifetime.signal.addEventListener("abort", cancel, { once: true });
    if (lifetime.signal.aborted) cancel();
    try {
      return await work(controller.signal, limit);
    } finally {
      clearTimeout(timer);
      lifetime.signal.removeEventListener("abort", cancel);
    }
  }

  async function withHiddenPage<T>(
    origin: string,
    signal: AbortSignal,
    work: (page: SignInPage) => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted();
    const page = openPage(origin);
    const close = () => page.close();
    signal.addEventListener("abort", close, { once: true });
    try {
      return await work(page);
    } finally {
      signal.removeEventListener("abort", close);
      close();
    }
  }

  function waitForCode(
    pending: PendingCode,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<string | null> {
    return new Promise((resolve) => {
      const settle = (code: string | null) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        pending.answer = null;
        resolve(code);
      };
      const cancel = () => settle(null);
      const timer = setTimeout(cancel, timeoutMs);
      signal.addEventListener("abort", cancel, { once: true });
      pending.answer = settle;
      if (signal.aborted) cancel();
    });
  }

  async function withCodeRequests<T>(
    login: BrowserLogin,
    username: string,
    limit: TimeLimit,
    signal: AbortSignal,
    work: (
      askCode: (rejected: boolean) => Promise<string | null>,
    ) => Promise<T>,
  ): Promise<T> {
    const requestId = randomUUID();
    let deadline: number | null = null;
    const askCode = async (rejected: boolean) => {
      deadline ??= now() + CODE_WAIT_MS;
      const timeoutMs = deadline - now();
      if (timeoutMs <= 0 || signal.aborted) return null;
      const pending: PendingCode = {
        request: {
          id: requestId,
          loginId: store.findByOrigin(login.origin)?.id ?? null,
          loginUrl: login.loginUrl,
          username,
          state: rejected ? "rejected" : "waiting",
        },
        answer: null,
      };
      pendingCodes.set(requestId, pending);
      const answered = limit.pauseWhile(() =>
        waitForCode(pending, timeoutMs, signal),
      );
      notifyListeners();
      const code = await answered;
      if (code === null) pendingCodes.delete(requestId);
      else pending.request = { ...pending.request, state: "checking" };
      notifyListeners();
      return code;
    };
    try {
      return await work(askCode);
    } finally {
      if (pendingCodes.delete(requestId)) notifyListeners();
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
    target: TabTarget,
    tabForm: PasswordForm | null,
    limit: TimeLimit,
    signal: AbortSignal,
  ): Promise<SignInOutcome> {
    try {
      const credentials = await readCredentials(login);
      signal.throwIfAborted();
      if (!credentials) return { ok: false, reason: "keychain" };
      return await withHiddenPage(login.origin, signal, (page) =>
        withCodeRequests(
          login,
          credentials.username,
          limit,
          signal,
          (askCode) =>
            signInWithPassword({
              page,
              login,
              credentials,
              returnUrl: target.url,
              returnUrlAsked: target.asked,
              tabForm,
              unconfirmed:
                unconfirmed.get(login.id) === store.revision(login.id),
              askCode,
              signal,
            }),
        ),
      );
    } catch {
      return isCancelled(signal)
        ? { ok: false, reason: "cancelled", passwordSent: false }
        : { ok: false, reason: "unreachable" };
    }
  }

  async function finishAttempt(
    login: BrowserLogin,
    revision: number,
    outcome: SignInOutcome,
  ): Promise<void> {
    if (outcome.ok) {
      if (outcome.password === "confirmed") unconfirmed.delete(login.id);
      if (outcome.password === "unconfirmed")
        unconfirmed.set(login.id, revision);
      if (outcome.password !== "unused") {
        startRepeatGuard(login, revision, outcome);
      }
      await recordSignIn(login, revision);
      return;
    }
    if (outcome.reason === "unexpected-form") return;
    if (outcome.reason === "cancelled") {
      if (outcome.passwordSent && !lifetime.signal.aborted)
        await writeStatus(
          login,
          { state: "needs-user", at: now(), reason: "timeout" },
          { revision },
        );
      return;
    }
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
    target: TabTarget,
    tabForm: PasswordForm | null,
  ): Promise<SignInOutcome> {
    const revision = store.revision(login.id);
    const running = attempts.get(login.origin);
    if (running?.id === login.id && running.revision === revision)
      return running.outcome;
    if (revision === null)
      return Promise.resolve({
        ok: false,
        reason: "cancelled",
        passwordSent: false,
      });
    running?.controller.abort();
    const controller = new AbortController();
    const run = async (): Promise<SignInOutcome> => {
      const outcome = await withTimeLimit(controller, (signal, limit) =>
        runAttempt(login, target, tabForm, limit, signal),
      );
      await finishAttempt(login, revision, outcome);
      if (outcome.ok) returnWaitingTabs(login, outcome);
      return outcome;
    };
    const attempt: RunningAttempt = {
      id: login.id,
      revision,
      controller,
      outcome: run().finally(() => {
        if (attempts.get(login.origin) !== attempt) return;
        attempts.delete(login.origin);
        notifyListeners();
      }),
    };
    attempts.set(login.origin, attempt);
    notifyListeners();
    return attempt.outcome;
  }

  async function isSignedInAt(
    login: BrowserLogin,
    url: string,
  ): Promise<boolean> {
    const result = await withTimeLimit(new AbortController(), (signal) =>
      withHiddenPage(login.origin, signal, (page) =>
        checkSignedIn({ page, login, url, signal }),
      ),
    ).catch(() => "unreachable");
    return result === "signed-in";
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
        if (await isSignedInAt(login, `${login.origin}/`)) {
          watches.delete(login.id);
          unconfirmed.set(login.id, revision);
          startRepeatGuard(login, revision, {
            avoidUrl: null,
            signInPath: null,
            signInForm: null,
          });
          await recordSignIn(login, revision);
          return;
        }
      } while (watch.checkAgain && !lifetime.signal.aborted);
    } finally {
      watch.checking = false;
    }
  }

  function rootTarget(login: BrowserLogin): TabTarget {
    return { url: `${login.origin}/`, previousUrl: null, asked: false };
  }

  function rememberTarget(
    tab: TabState,
    login: BrowserLogin,
    url: string,
  ): void {
    if (tab.waiting && tab.requestOrder === tab.targetOrder) return;
    const isRecent = (page: RequestedPage | null): page is RequestedPage =>
      page !== null &&
      URL.parse(page.url)?.origin === login.origin &&
      now() - page.at <= REQUESTED_URL_MAX_AGE_MS;
    const { requested, previous } = tab;
    tab.targetOrder = tab.requestOrder;
    tab.target = isRecent(requested)
      ? {
          url: requested.url,
          previousUrl: isRecent(previous) ? previous.url : null,
          asked: requested.order === tab.requestOrder && tab.landedUrl === url,
        }
      : rootTarget(login);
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
    tab: Pick<TabState, "target">,
    login: BrowserLogin,
    startedUrl: string,
    { avoidUrl, signInPath }: PasswordSignIn,
  ): Promise<void> {
    const checkedUrl = tab.target?.url ?? rootTarget(login).url;
    const opensForm =
      hasPath(checkedUrl, signInPath) &&
      (checkedUrl === avoidUrl || !(await isSignedInAt(login, checkedUrl)));
    const found = await watchTabForm(webContents, () => true, lifetime.signal);
    if (!found || !startsSignIn(found, login)) return;
    const edited = await runInPage(webContents, hasEditedField, null).catch(
      () => true,
    );
    if (edited || lifetime.signal.aborted || webContents.isDestroyed()) return;
    if (webContents.getURL() !== startedUrl) return;
    const rootUrl = rootTarget(login).url;
    const target = tab.target ?? rootTarget(login);
    const isUsable =
      !hasPath(target.url, signInPath) ||
      (target.url === checkedUrl && !opensForm);
    const url = isUsable ? target.url : (target.previousUrl ?? rootUrl);
    loadInTab(webContents, url === avoidUrl ? rootUrl : url);
  }

  function returnWaitingTabs(
    login: BrowserLogin,
    outcome: PasswordSignIn,
  ): void {
    for (const [webContents, { url, target }] of waitingTabs) {
      if (webContents.isDestroyed()) {
        waitingTabs.delete(webContents);
        continue;
      }
      if (URL.parse(url)?.origin !== login.origin) continue;
      waitingTabs.delete(webContents);
      void returnToRequestedPage(webContents, { target }, login, url, outcome);
    }
  }

  async function offerSignIn(
    { webContents, hostWebContentsId, url }: BrowserMainFrameEvent,
    tab: TabState,
    origin: string,
    signal: AbortSignal,
  ): Promise<void> {
    if (tab.offeredOrigin !== origin) tab.offeredOrigin = null;
    const found = await watchTabForm(
      webContents,
      (page) => asksToSignIn(page, origin, url),
      signal,
    );
    if (!found || signal.aborted || found.origin !== origin) return;
    if (found.form === "none") tab.offeredOrigin = null;
    if (!asksToSignIn(found, origin, url)) return;
    const edited = await runInPage(webContents, hasEditedField, null).catch(
      () => true,
    );
    if (signal.aborted || webContents.isDestroyed()) return;
    const { unsavedUrl } = tab;
    waitingTabs.set(webContents, {
      url,
      target: {
        url:
          unsavedUrl !== null && URL.parse(unsavedUrl)?.origin === origin
            ? unsavedUrl
            : url,
        previousUrl: null,
        asked: false,
      },
    });
    if (
      edited ||
      tab.offeredOrigin === origin ||
      store.findByOrigin(origin) ||
      !store.isOffered(origin)
    )
      return;
    tab.offeredOrigin = origin;
    onSignInForm({ hostWebContentsId, loginUrl: url });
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
      if (isDifferentForm(recent.signInForm, found.passwordForm)) {
        pauseUrl(url);
        return;
      }
      await writeStatus(
        login,
        { state: "needs-user", at: now(), reason: "repeated" },
        { revision: store.revision(login.id) ?? 0 },
      );
      return;
    }
    tab.waiting = true;
    try {
      const target = tab.target ?? rootTarget(login);
      const outcome: SignInOutcome = recent
        ? {
            ok: true,
            password: "confirmed",
            avoidUrl: recent.avoidUrl,
            signInPath: recent.signInPath,
            signInForm: recent.signInForm,
          }
        : await attemptSignIn(login, target, found.passwordForm ?? null);
      if (!outcome.ok) {
        if (outcome.reason === "unexpected-form") pauseUrl(url);
        return;
      }
      if (isDifferentForm(outcome.signInForm, found.passwordForm)) {
        pauseUrl(url);
        return;
      }
      const unused = outcome.password === "unused";
      if (unused) pauseUrl(url);
      const isSignInPage =
        isLoginPath(url, login) || hasPath(url, outcome.signInPath);
      const belongsToSite =
        !isSignInPage &&
        (!target.asked || (target.url === url && outcome.avoidUrl !== url));
      if ((unused || belongsToSite) && !(await isSignedInAt(login, url))) {
        pauseUrl(url);
        return;
      }
      if (!findById(login.id)?.enabled) return;
      await returnToRequestedPage(webContents, tab, login, url, outcome);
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
      const outcome = await attemptSignIn(login, rootTarget(login), null);
      return outcome.ok ? "signed-in" : "needs-user";
    },
    async retry(id) {
      const stopped = findById(id);
      if (!stopped) return "not-saved";
      if (!stopped.enabled || lifetime.signal.aborted) return "needs-user";
      lastSignIns.delete(id);
      unconfirmed.delete(id);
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
      const outcome = await attemptSignIn(login, rootTarget(login), null);
      return outcome.ok ? "signed-in" : "needs-user";
    },
    async signInOnce(input) {
      const login = unsavedLogin(input.loginUrl);
      const outcome = await withTimeLimit(
        new AbortController(),
        (signal, limit) =>
          withHiddenPage(login.origin, signal, (page) =>
            withCodeRequests(login, input.username, limit, signal, (askCode) =>
              signInWithPassword({
                page,
                login,
                credentials: input,
                returnUrl: rootTarget(login).url,
                returnUrlAsked: false,
                tabForm: null,
                unconfirmed: false,
                askCode,
                signal,
              }),
            ),
          ),
      ).catch(() => null);
      if (outcome?.ok) {
        returnWaitingTabs(login, outcome);
        return { ok: true };
      }
      switch (outcome?.reason) {
        case "rejected":
        case "no-form":
        case "extra-step":
          return { ok: false, reason: outcome.reason };
        default:
          return { ok: false, reason: "not-confirmed" };
      }
    },
    beginManualSignIn(id) {
      watches.set(id, {
        until: now() + MANUAL_SIGN_IN_WATCH_MS,
        checking: false,
        checkAgain: false,
      });
    },
    codeRequests: () =>
      [...pendingCodes.values()].map(({ request }) => request),
    enterCode(requestId, code) {
      const compact = cleanCode(code);
      if (compact !== "") pendingCodes.get(requestId)?.answer?.(compact);
    },
    async cancelCode(requestId) {
      const pending = pendingCodes.get(requestId);
      if (!pending?.answer) return;
      pending.answer(null);
      const { origin } = new URL(pending.request.loginUrl);
      await attempts.get(origin)?.outcome;
    },
    isSigningIn: (id) =>
      [...attempts.values()].some((attempt) => attempt.id === id),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    handleMainFrame(event) {
      if (lifetime.signal.aborted) return;
      const { webContents, kind, url } = event;
      const { origin, protocol } = URL.parse(url) ?? {};
      const login = origin ? store.findByOrigin(origin) : null;
      const tab = tabState(webContents);
      tab.check?.abort();
      tab.check = null;
      waitingTabs.delete(webContents);
      if (kind === "requested") {
        const isSignInRedirect =
          hasSegment(url, SIGN_IN_SEGMENT) &&
          tab.unsavedUrl !== null &&
          URL.parse(tab.unsavedUrl)?.origin === origin;
        if (login || hasSegment(url, SIGN_OUT_SEGMENT)) tab.unsavedUrl = null;
        else if (!isSignInRedirect) tab.unsavedUrl = url;
        order += 1;
        tab.requestOrder = order;
        tab.landedUrl = null;
        if (login && hasSegment(url, SIGN_OUT_SEGMENT)) {
          tab.requested = null;
          tab.previous = null;
        } else if (login && !isLoginPath(url, login)) {
          const { requested } = tab;
          if (requested && !hasPath(url, new URL(requested.url).pathname))
            tab.previous = requested;
          tab.requested = { url, at: now(), order };
        }
        return;
      }
      tab.landedUrl ??= url;
      if (!login && origin && ["http:", "https:"].includes(protocol ?? "")) {
        const check = new AbortController();
        tab.check = check;
        void offerSignIn(
          event,
          tab,
          origin,
          AbortSignal.any([check.signal, lifetime.signal]),
        );
        return;
      }
      if (!login || (!mayStart(login) && !activeWatch(login))) return;
      rememberTarget(tab, login, url);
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
      waitingTabs.clear();
      lifetime.abort();
    },
  };
}
