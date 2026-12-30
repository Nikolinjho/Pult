import type { ConsoleMessage, Page, Request, Response } from "playwright-core";
import type { PageError } from "./contracts.js";

const maxErrors = 100;
const maxText = 1000;
const maxUrl = 500;
const maxInput = 10_000;
const failedResource = "Failed to load resource:";

export interface PageErrorLog {
  restore(): Promise<void>;
  list(secrets: readonly string[]): {
    errors: PageError[];
    truncated: boolean;
  };
  clear(): void;
  record(error: Omit<PageError, "count">): void;
  dispose(): void;
}

export function cleanUrl(value: string): string | null {
  if (!value) return null;
  if (value.startsWith("data:")) return "data:";
  try {
    const url = new URL(value);
    url.search = "";
    url.hash = "";
    url.username = "";
    url.password = "";
    return url.href.slice(0, maxUrl);
  } catch {
    return null;
  }
}

export function cleanText(value: string): string {
  return value
    .slice(0, maxInput)
    .replace(/\bdata:[^\s"'<>)]{0,10000}/giu, "data:")
    .replace(/\b(?:https?|wss?):\/\/[^\s"'<>)]+/giu, (match) => {
      const position = /[?#]/u.test(match)
        ? (/(?::\d+){1,2}$/u.exec(match)?.[0] ?? "")
        : "";
      return `${cleanUrl(match) ?? "[address]"}${position}`;
    })
    .replace(
      /\b(authorization|cookie|set-cookie)\b["']?\s*[:=]\s*[^\r\n]+/giu,
      "$1: [redacted]",
    )
    .replace(/\b(bearer|basic)\s+[\w.~+/=-]{6,}/giu, "$1 [redacted]")
    .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/gu, "[redacted]")
    .replace(
      /\b([\w-]{0,40}(?:token|secret|password|passwd|key))\b(["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s&,;"'}\]]+)/giu,
      "$1$2[redacted]",
    );
}

export function createPageErrorLog(page: Page): PageErrorLog {
  let errors = new Map<string, PageError>();
  let truncated = false;
  let navigation: {
    request: Request;
    error: Omit<PageError, "count"> | null;
  } | null = null;

  const record = (error: Omit<PageError, "count">) => {
    const bounded = {
      kind: error.kind,
      text: cleanText(error.text).slice(0, maxText),
      url: error.url === null ? null : cleanUrl(error.url),
      status: error.status,
    };
    const key = JSON.stringify(bounded);
    const existing = errors.get(key);
    if (existing) existing.count++;
    else if (errors.size >= maxErrors) truncated = true;
    else errors.set(key, { ...bounded, count: 1 });
  };
  const clear = () => {
    errors = new Map();
    truncated = false;
  };
  const isMainNavigation = (request: Request) => {
    if (!request.isNavigationRequest()) return false;
    try {
      return request.frame().parentFrame() === null;
    } catch {
      return true;
    }
  };
  const report = (request: Request, error: Omit<PageError, "count">) => {
    if (navigation?.request === request) navigation.error = error;
    else record(error);
  };
  const onRequest = (request: Request) => {
    if (isMainNavigation(request)) navigation = { request, error: null };
  };
  const onResponse = (response: Response) => {
    const status = response.status();
    if (status < 400) return;
    const request = response.request();
    report(request, {
      kind: "request",
      text: `${request.method()} ${status} ${response.statusText()}`.trim(),
      url: request.url(),
      status,
    });
  };
  const onRequestFailed = (request: Request) => {
    const reason = request.failure()?.errorText ?? "Request failed";
    if (reason === "net::ERR_ABORTED") {
      if (navigation?.request === request) navigation = null;
      return;
    }
    report(request, {
      kind: "request",
      text: `${request.method()} ${reason}`,
      url: request.url(),
      status: null,
    });
  };
  let liveMessages = 0;
  let liveExceptions = 0;
  const recordMessage = (message: ConsoleMessage) => {
    if (message.type() !== "error") return;
    record({
      kind: "console",
      text: message.text(),
      url: message.location().url,
      status: null,
    });
  };
  const onConsole = (message: ConsoleMessage) => {
    liveMessages++;
    recordMessage(message);
  };
  const recordException = (error: Error) => {
    const message = error.message || String(error);
    const position = error.stack
      ?.slice(0, maxInput)
      .split("\n")
      .find((line) => /^\s*at\s/u.test(line))
      ?.trim();
    record({
      kind: "exception",
      text: position ? `${message.slice(0, 800)}\n${position}` : message,
      url: null,
      status: null,
    });
  };
  const onPageError = (error: Error) => {
    liveExceptions++;
    recordException(error);
  };
  const onNavigated = (frame: { parentFrame(): unknown }) => {
    if (!navigation || frame.parentFrame() !== null) return;
    const { error } = navigation;
    navigation = null;
    clear();
    if (error) record(error);
  };

  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfailed", onRequestFailed);
  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("framenavigated", onNavigated);

  return {
    async restore() {
      const messagesBefore = liveMessages;
      const exceptionsBefore = liveExceptions;
      const [messages, exceptions] = await Promise.all([
        page.consoleMessages().then((earlier) => ({
          earlier,
          live: liveMessages - messagesBefore,
        })),
        page.pageErrors().then((earlier) => ({
          earlier,
          live: liveExceptions - exceptionsBefore,
        })),
      ]);
      for (const message of messages.earlier.slice(
        0,
        Math.max(0, messages.earlier.length - messages.live),
      ))
        recordMessage(message);
      for (const error of exceptions.earlier.slice(
        0,
        Math.max(0, exceptions.earlier.length - exceptions.live),
      ))
        recordException(error);
    },
    list(secrets) {
      const hide = (text: string) =>
        secrets.reduce(
          (result, secret) => result.replaceAll(secret, "[redacted]"),
          text,
        );
      const failed = new Set(
        [...errors.values()]
          .filter((error) => error.kind === "request")
          .map((error) => error.url),
      );
      return {
        errors: [...errors.values()]
          .filter(
            (error) =>
              error.kind !== "console" ||
              !error.text.startsWith(failedResource) ||
              !failed.has(error.url),
          )
          .map((error) => ({
            ...error,
            text: hide(error.text).slice(0, maxText),
            url: error.url === null ? null : hide(error.url).slice(0, maxUrl),
          })),
        truncated,
      };
    },
    clear,
    record,
    dispose() {
      page.removeListener("request", onRequest);
      page.removeListener("response", onResponse);
      page.removeListener("requestfailed", onRequestFailed);
      page.removeListener("console", onConsole);
      page.removeListener("pageerror", onPageError);
      page.removeListener("framenavigated", onNavigated);
    },
  };
}
