import type { WebContents } from "electron";
import {
  fillLogin,
  inspectLoginPage,
  pageCall,
  type LoginPageInspection,
} from "./login-page.js";
import type { BrowserLogin, NeedsUserReason } from "./login-store.js";

const SIGN_IN_WORLD_ID = 1718;
const FORM_WAIT_MS = 5_000;
const FORM_POLL_MS = 250;
const NAVIGATION_WAIT_MS = 30_000;

export interface SignInPage {
  load(url: string): Promise<"loaded" | "unreachable">;
  url(): string;
  run<TInput, TResult>(
    fn: (input: TInput) => TResult,
    input: TInput,
  ): Promise<TResult>;
  waitForNavigation(timeoutMs: number): Promise<"navigated" | "idle">;
  close(): void;
}

export type SignInOutcome =
  | { ok: true }
  | { ok: false; reason: NeedsUserReason }
  | { ok: false; reason: "unreachable" | "cancelled" | "unexpected-form" };

export interface PageForm {
  origin: string;
  path: string;
  form: LoginPageInspection["form"] | "code";
}

export function hasCodeField(): boolean {
  return [...document.querySelectorAll("input")].some((field) => {
    if (!["text", "tel", "number", "password"].includes(field.type))
      return false;
    if (
      field.disabled ||
      !field.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      return false;
    const autocomplete = (field.getAttribute("autocomplete") ?? "")
      .toLowerCase()
      .split(/\s+/);
    if (autocomplete.includes("one-time-code")) return true;
    return [field.name, field.id].some((name) => {
      const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      return (
        words === "code" ||
        /(?:^|[^a-z])(?:otp|totp|mfa|2fa|passcode)(?:[^a-z]|$)/.test(words) ||
        /(?:one[-_ ]?time|verification|security|factor)[-_ ]?(?:pass)?code/.test(
          words,
        )
      );
    });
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
    const { origin, form } = await page.run(inspectLoginPage, null);
    const path = URL.parse(page.url())?.pathname;
    if (origin === "null" || path === undefined) return null;
    if (form !== "password" && (await page.run(hasCodeField, null)))
      return { origin, path, form: "code" };
    return { origin, path, form };
  } catch {
    return null;
  }
}

export async function waitForPageForm(options: {
  page: Pick<SignInPage, "run" | "url">;
  accepts: (found: PageForm) => boolean;
  signal: AbortSignal;
}): Promise<PageForm | null> {
  const { page, accepts, signal } = options;
  const startedAt = Date.now();
  let previous: PageForm | null = null;
  for (;;) {
    const found = await untilAborted(signal, () => readPageForm(page));
    const accepted = found !== null && accepts(found);
    if (accepted && previous?.form === found.form) return found;
    if (!accepted && Date.now() - startedAt >= FORM_WAIT_MS) return found;
    previous = accepted ? found : null;
    await pause(signal);
  }
}

export async function checkSignedIn(options: {
  page: SignInPage;
  login: BrowserLogin;
  url: string;
  signal: AbortSignal;
}): Promise<"signed-in" | "form" | "code" | "unreachable"> {
  const { page, login, url, signal } = options;
  if ((await untilAborted(signal, () => page.load(url))) === "unreachable")
    return "unreachable";
  const found = await waitForPageForm({
    page,
    signal,
    accepts: (form) => form.form === "code" || asksToSignIn(form, login),
  });
  if (!found) return "unreachable";
  if (found.form === "code") return "code";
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
  signal: AbortSignal;
}): Promise<SignInOutcome> {
  const { page, login, credentials, returnUrl, signal } = options;
  let passwordSent = false;

  async function attempt(): Promise<SignInOutcome> {
    const loaded = await untilAborted(signal, () => page.load(login.loginUrl));
    if (loaded === "unreachable") return { ok: false, reason: "unreachable" };
    const first = await waitForPageForm({
      page,
      signal,
      accepts: (found) => found.form !== "none",
    });
    if (!first) return { ok: false, reason: "unreachable" };
    if (!asksToSignIn(first, login)) {
      const result = await checkSignedIn({
        page,
        login,
        url: returnUrl,
        signal,
      });
      if (result === "signed-in") return { ok: true };
      return {
        ok: false,
        reason: result === "unreachable" ? "unreachable" : "unexpected-form",
      };
    }
    if (first.origin !== login.origin) return { ok: false, reason: "no-form" };
    if (first.form === "code") return { ok: false, reason: "extra-step" };
    if (first.form === "unsupported") return { ok: false, reason: "no-form" };

    if (first.form === "identifier") {
      const { outcome } = await untilAborted(signal, () =>
        page.run(fillLogin, {
          expectedOrigin: login.origin,
          username: credentials.username,
          password: null,
        }),
      );
      if (outcome !== "submitted") return { ok: false, reason: "no-form" };
      const next = await waitForPageForm({
        page,
        signal,
        accepts: (found) => found.form === "password" || found.form === "code",
      });
      if (!next) return { ok: false, reason: "unreachable" };
      if (next.form === "code") return { ok: false, reason: "extra-step" };
      if (next.form !== "password" || next.origin !== login.origin)
        return { ok: false, reason: "no-form" };
    }

    const { outcome } = await untilAborted(signal, () => {
      passwordSent = true;
      return page.run(fillLogin, {
        expectedOrigin: login.origin,
        username: credentials.username,
        password: credentials.password,
      });
    });
    if (outcome !== "submitted") return { ok: false, reason: "no-form" };
    const navigation = await untilAborted(signal, () =>
      page.waitForNavigation(NAVIGATION_WAIT_MS),
    );
    if (navigation === "idle") return { ok: false, reason: "timeout" };
    const after = await waitForPageForm({
      page,
      signal,
      accepts: (found) => found.form === "code" || asksToSignIn(found, login),
    });
    if (!after) return { ok: false, reason: "timeout" };
    if (after.form === "code") return { ok: false, reason: "extra-step" };
    if (asksToSignIn(after, login)) return { ok: false, reason: "rejected" };
    const result = await checkSignedIn({ page, login, url: returnUrl, signal });
    if (result === "signed-in") return { ok: true };
    if (result === "code") return { ok: false, reason: "extra-step" };
    return { ok: false, reason: result === "form" ? "rejected" : "timeout" };
  }

  try {
    return await attempt();
  } catch {
    if (isCancelled(signal)) return { ok: false, reason: "cancelled" };
    return { ok: false, reason: passwordSent ? "timeout" : "unreachable" };
  }
}
