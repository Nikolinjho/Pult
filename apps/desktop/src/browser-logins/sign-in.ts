import type { WebContents } from "electron";
import { runCodeStep, type CodeStep } from "./code-page.js";
import {
  fillLogin,
  inspectLoginPage,
  pageCall,
  type LoginPageInspection,
  type PasswordForm,
} from "./login-page.js";
import type { BrowserLogin, NeedsUserReason } from "./login-store.js";

const SIGN_IN_WORLD_ID = 1718;
const FORM_WAIT_MS = 5_000;
const NO_FORM_QUIET_MS = 2_000;
const FORM_POLL_MS = 250;
const NAVIGATION_WAIT_MS = 10_000;
const CODE_AUTO_SUBMIT_WAIT_MS = 500;
const CODE_ANSWER_POLL_MS = 1_000;

export interface BlockedRequests {
  page: number;
  frame: number;
}

export interface SignInPage {
  load(url: string): Promise<"loaded" | "unreachable">;
  url(): string;
  run<TInput, TResult>(
    fn: (input: TInput) => TResult,
    input: TInput,
  ): Promise<TResult>;
  waitForNavigation(timeoutMs: number): Promise<"navigated" | "idle">;
  answerStatus(): number | null;
  blockedRequests(): BlockedRequests;
  close(): void;
}

export type SignInOutcome =
  | {
      ok: true;
      password: "confirmed" | "unconfirmed" | "unused";
      avoidUrl: string | null;
      signInPath: string | null;
      signInForm: PasswordForm | null;
    }
  | { ok: false; reason: NeedsUserReason }
  | { ok: false; reason: "cancelled"; passwordSent: boolean }
  | { ok: false; reason: "unreachable" | "unexpected-form" };

export interface PageForm {
  origin: string;
  path: string;
  form: LoginPageInspection["form"] | "code";
  passwordForm?: PasswordForm;
}

export function hasEditedField(): boolean {
  return [
    ...document.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >("input, textarea, select"),
  ].some((field) => {
    if (
      field.type === "hidden" ||
      !field.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      return false;
    if (field instanceof HTMLSelectElement) {
      const initial = [...field.options].filter(
        (option) => option.defaultSelected,
      );
      if (initial.length === 0 && !field.multiple)
        return field.selectedIndex > 0;
      return [...field.options].some(
        (option) => option.selected !== option.defaultSelected,
      );
    }
    if (field.type === "checkbox" || field.type === "radio")
      return (
        field instanceof HTMLInputElement &&
        field.checked !== field.defaultChecked
      );
    if (field.type === "password") return field.value !== "";
    if (["range", "color"].includes(field.type) && !field.hasAttribute("value"))
      return false;
    return field.value !== field.defaultValue;
  });
}

export async function runInPage<TInput, TResult>(
  webContents: WebContents,
  fn: (input: TInput) => TResult,
  input: TInput,
): Promise<TResult> {
  return webContents.executeJavaScriptInIsolatedWorld(SIGN_IN_WORLD_ID, [
    { code: pageCall(fn, input) },
  ]);
}

export function isLoginPath(url: string, login: BrowserLogin): boolean {
  const current = URL.parse(url);
  const saved = new URL(login.loginUrl);
  return (
    current?.origin === saved.origin && current.pathname === saved.pathname
  );
}

export function startsSignIn(found: PageForm, login: BrowserLogin): boolean {
  if (found.origin !== login.origin) return false;
  return (
    found.form === "password" ||
    (found.form === "identifier" && isOnLoginPage(found, login))
  );
}

function isOnLoginPage(found: PageForm, login: BrowserLogin): boolean {
  return (
    found.origin === login.origin &&
    found.path === new URL(login.loginUrl).pathname
  );
}

function asksToSignIn(found: PageForm, login: BrowserLogin): boolean {
  if (found.form === "none") return false;
  return (
    found.form === "password" ||
    isOnLoginPage(found, login) ||
    (found.form === "identifier" && found.origin !== login.origin)
  );
}

export function isDifferentForm(
  first: PasswordForm | null | undefined,
  second: PasswordForm | null | undefined,
): boolean {
  if (!first || !second) return false;
  return (
    first.field !== second.field ||
    (first.action !== null &&
      second.action !== null &&
      first.action !== second.action)
  );
}

function untilAborted<T>(
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    work()
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

async function pause(signal: AbortSignal): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await untilAborted(
      signal,
      () =>
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, FORM_POLL_MS);
        }),
    );
  } finally {
    clearTimeout(timer);
  }
}

async function readPageForm(
  page: Pick<SignInPage, "run" | "url">,
): Promise<PageForm | null> {
  try {
    const { origin, form, passwordForm } = await page.run(
      inspectLoginPage,
      null,
    );
    const path = URL.parse(page.url())?.pathname;
    if (origin === "null" || path === undefined) return null;
    if (
      form !== "password" &&
      (await page.run(runCodeStep, { step: "find" })) === "found"
    )
      return { origin, path, form: "code" };
    return { origin, path, form, passwordForm };
  } catch {
    return null;
  }
}

export async function waitForPageForm(options: {
  page: Pick<SignInPage, "run" | "url">;
  accepts: (found: PageForm) => boolean;
  signal: AbortSignal;
  quietMs?: number;
}): Promise<PageForm | null> {
  const { page, accepts, signal, quietMs = FORM_WAIT_MS } = options;
  let quietSince = Date.now();
  let url = page.url();
  let previous: PageForm | null = null;
  for (;;) {
    const found = await untilAborted(signal, () => readPageForm(page));
    if (page.url() !== url) {
      url = page.url();
      quietSince = Date.now();
    }
    const accepted = found !== null && accepts(found);
    if (accepted && previous?.form === found.form) return found;
    if (!accepted && Date.now() - quietSince >= quietMs) return found;
    previous = accepted ? found : null;
    await pause(signal);
  }
}

export async function checkSignedIn(options: {
  page: SignInPage;
  login: BrowserLogin;
  url: string;
  signal: AbortSignal;
}): Promise<"signed-in" | "form" | "extra-step" | "unreachable"> {
  const { page, login, url, signal } = options;
  const blockedBefore = page.blockedRequests().page;
  if ((await untilAborted(signal, () => page.load(url))) === "unreachable")
    return "unreachable";
  const found = await waitForPageForm({
    page,
    signal,
    quietMs: NO_FORM_QUIET_MS,
    accepts: (form) => form.form === "code" || asksToSignIn(form, login),
  });
  if (page.blockedRequests().page > blockedBefore) return "extra-step";
  if (!found) return "unreachable";
  if (found.form === "code") return "extra-step";
  return asksToSignIn(found, login) ? "form" : "signed-in";
}

export function isCancelled(signal: AbortSignal): boolean {
  return (
    signal.aborted &&
    !(
      signal.reason instanceof DOMException &&
      signal.reason.name === "TimeoutError"
    )
  );
}

export async function signInWithPassword(options: {
  page: SignInPage;
  login: BrowserLogin;
  credentials: { username: string; password: string };
  returnUrl: string;
  returnUrlAsked: boolean;
  tabForm: PasswordForm | null;
  unconfirmed: boolean;
  askCode: (rejected: boolean) => Promise<string | null>;
  signal: AbortSignal;
}): Promise<SignInOutcome> {
  const { page, login, credentials, returnUrl, unconfirmed, askCode, signal } =
    options;
  const rootUrl = `${login.origin}/`;
  let passwordSent = false;
  let signInPath: string | null = null;
  let signInForm: PasswordForm | null = null;

  const stop = (reason: NeedsUserReason): SignInOutcome => ({
    ok: false,
    reason,
  });
  const check = (url: string) => checkSignedIn({ page, login, url, signal });

  async function signInWithoutPassword(): Promise<SignInOutcome> {
    const result = await check(returnUrl);
    if (result === "signed-in")
      return {
        ok: true,
        password: "unused",
        avoidUrl: null,
        signInPath,
        signInForm,
      };
    return {
      ok: false,
      reason: result === "unreachable" ? "unreachable" : "unexpected-form",
    };
  }

  async function submit(
    password: string | null,
  ): Promise<SignInOutcome | null> {
    const { outcome } = await untilAborted(signal, () => {
      passwordSent = password !== null;
      return page.run(fillLogin, {
        expectedOrigin: login.origin,
        username: credentials.username,
        password,
      });
    });
    return outcome === "submitted" ? null : stop("no-form");
  }

  async function sendCode(code: string): Promise<boolean> {
    const run = (step: CodeStep) =>
      untilAborted(signal, () => page.run(runCodeStep, step));
    const expectedOrigin = login.origin;
    const filled = await run({ step: "fill", expectedOrigin, code });
    if (filled === "submitted") return true;
    if (filled !== "filled") return false;
    const navigation = await untilAborted(signal, () =>
      page.waitForNavigation(CODE_AUTO_SUBMIT_WAIT_MS),
    );
    if (navigation === "navigated") return true;
    const submitted = await run({ step: "submit", expectedOrigin });
    return submitted === "submitted" || submitted === "none";
  }

  async function waitForCodeAnswer(): Promise<PageForm | null> {
    const deadline = Date.now() + NAVIGATION_WAIT_MS;
    while (Date.now() < deadline) {
      const navigation = await untilAborted(signal, () =>
        page.waitForNavigation(CODE_ANSWER_POLL_MS),
      );
      if (navigation === "navigated") break;
      const found = await untilAborted(signal, () => readPageForm(page));
      if (found && found.form !== "code") break;
    }
    return waitForPageForm({
      page,
      signal,
      quietMs: NO_FORM_QUIET_MS,
      accepts: (form) => form.form === "code" || asksToSignIn(form, login),
    });
  }

  async function passCode(): Promise<SignInOutcome | null> {
    for (let rejected = false; ; rejected = true) {
      const code = await untilAborted(signal, () => askCode(rejected));
      if (code === null) return stop("extra-step");
      const blockedBefore = page.blockedRequests().page;
      if (!(await sendCode(code))) return stop("extra-step");
      const found = await waitForCodeAnswer();
      if (page.blockedRequests().page > blockedBefore)
        return stop("extra-step");
      if (!found) return stop("timeout");
      if (found.origin === login.origin && found.form === "code") continue;
      return found.form === "code" || asksToSignIn(found, login)
        ? stop("extra-step")
        : null;
    }
  }

  function answerCodeForm(found: PageForm): Promise<SignInOutcome | null> {
    return found.origin === login.origin
      ? passCode()
      : Promise.resolve(stop("extra-step"));
  }

  async function readAnswer(
    blockedBefore: BlockedRequests,
  ): Promise<SignInOutcome | null> {
    const navigation = await untilAborted(signal, () =>
      page.waitForNavigation(NAVIGATION_WAIT_MS),
    );
    const blocked = page.blockedRequests();
    if (blocked.page > blockedBefore.page) return stop("extra-step");
    if (navigation === "idle") {
      if (blocked.frame > blockedBefore.frame) return stop("extra-step");
      const found = await untilAborted(signal, () => readPageForm(page));
      if (found?.form === "code") return answerCodeForm(found);
      return stop(found && asksToSignIn(found, login) ? "rejected" : "timeout");
    }
    const status = page.answerStatus();
    if (status === 401 || status === 403) return stop("rejected");
    const found = await waitForPageForm({
      page,
      signal,
      quietMs: NO_FORM_QUIET_MS,
      accepts: (form) => form.form === "code" || asksToSignIn(form, login),
    });
    if (page.blockedRequests().page > blockedBefore.page)
      return stop("extra-step");
    if (!found) return stop("timeout");
    if (found.form === "code") return answerCodeForm(found);
    return asksToSignIn(found, login) ? stop("rejected") : null;
  }

  async function verify(asked: {
    returnUrl: boolean;
    root: boolean;
  }): Promise<SignInOutcome> {
    const startsWithRoot = !asked.returnUrl && asked.root;
    const checkedUrl = startsWithRoot ? rootUrl : returnUrl;
    let result = await check(checkedUrl);
    if (result === "extra-step") {
      const found = await untilAborted(signal, () => readPageForm(page));
      if (found?.form !== "code") return stop("extra-step");
      const failure = await answerCodeForm(found);
      if (failure) return failure;
      result = await check(checkedUrl);
    }
    if (result === "extra-step") return stop("extra-step");
    if (result === "unreachable") return stop("timeout");
    if (result === "signed-in")
      return {
        ok: true,
        password: asked.returnUrl || asked.root ? "confirmed" : "unconfirmed",
        avoidUrl: null,
        signInPath,
        signInForm,
      };
    if (startsWithRoot || !asked.root || returnUrl === rootUrl)
      return stop("rejected");
    return (await check(rootUrl)) === "signed-in"
      ? {
          ok: true,
          password: "confirmed",
          avoidUrl: returnUrl,
          signInPath,
          signInForm,
        }
      : stop("rejected");
  }

  async function attempt(): Promise<SignInOutcome> {
    const returnResult = await check(returnUrl);
    const returnForm =
      returnResult === "form" && returnUrl !== login.loginUrl
        ? await untilAborted(signal, () => readPageForm(page))
        : null;
    const asked = {
      returnUrl: options.returnUrlAsked || returnResult === "form",
      root: false,
    };
    asked.root =
      returnUrl === rootUrl
        ? asked.returnUrl
        : (await check(rootUrl)) === "form";

    const loaded = await untilAborted(signal, () => page.load(login.loginUrl));
    if (loaded === "unreachable") return { ok: false, reason: "unreachable" };
    const first = await waitForPageForm({
      page,
      signal,
      accepts: (found) => found.form !== "none",
    });
    if (!first) return { ok: false, reason: "unreachable" };
    if (first.form === "code")
      return (await answerCodeForm(first)) ?? (await verify(asked));
    if (!asksToSignIn(first, login)) return signInWithoutPassword();
    if (first.origin !== login.origin) return stop("no-form");
    if (first.form === "unsupported") return stop("no-form");
    if (unconfirmed && !asked.returnUrl && !asked.root) return stop("repeated");

    let current = first;
    const blockedBefore = page.blockedRequests();
    if (first.form === "identifier") {
      const failure = await submit(null);
      if (failure) return failure;
      const next = await waitForPageForm({
        page,
        signal,
        accepts: (found) => found.form === "password" || found.form === "code",
      });
      if (page.blockedRequests().page > blockedBefore.page)
        return stop("extra-step");
      if (!next) return { ok: false, reason: "unreachable" };
      if (next.form === "code")
        return (await answerCodeForm(next)) ?? (await verify(asked));
      if (next.form !== "password" || next.origin !== login.origin)
        return stop("no-form");
      current = next;
    }

    if (
      isDifferentForm(options.tabForm, current.passwordForm) ||
      (returnForm?.origin === login.origin &&
        isDifferentForm(returnForm.passwordForm, current.passwordForm))
    )
      return { ok: false, reason: "unexpected-form" };
    signInPath = URL.parse(page.url())?.pathname ?? null;
    signInForm = current.passwordForm ?? null;
    const beforePassword = page.blockedRequests();
    return (
      (await submit(credentials.password)) ??
      (await readAnswer(beforePassword)) ??
      (await verify(asked))
    );
  }

  try {
    return await attempt();
  } catch {
    if (isCancelled(signal))
      return { ok: false, reason: "cancelled", passwordSent };
    return { ok: false, reason: passwordSent ? "timeout" : "unreachable" };
  }
}
