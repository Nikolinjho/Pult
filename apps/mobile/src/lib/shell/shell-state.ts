import type { InterfaceLanguage } from "@pult/domain";
import type { SessionState } from "../session/session-scheduler";

export type ShellLoadPhase =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "failed" }
  | { kind: "http-error"; status: number };

export type ShellScreenState =
  | { kind: "loading"; message: string }
  | { kind: "no-profile" }
  | { kind: "webview"; serverErrorStatus: number | null }
  | {
      kind: "error";
      title: string;
      detail: string;
      action: "retry" | "re-pair";
    };

interface ShellScreenInput {
  storeReady: boolean;
  hasAnyProfile: boolean;
  hasProfile: boolean;
  requiresSession: boolean;
  session: SessionState;
  load: ShellLoadPhase;
}

export function resolveShellScreenState(
  input: ShellScreenInput,
  language: InterfaceLanguage = "en",
): ShellScreenState {
  const ru = language === "ru";
  if (!input.storeReady) {
    return {
      kind: "loading",
      message: ru ? "Открываем сервер" : "Opening server",
    };
  }
  if (!input.hasAnyProfile) {
    return { kind: "no-profile" };
  }
  if (!input.hasProfile) {
    return {
      kind: "loading",
      message: ru ? "Открываем сервер" : "Opening server",
    };
  }
  switch (input.session.status) {
    case "auth-required":
      return {
        kind: "error",
        title: ru ? "Не удалось войти" : "Could not sign in",
        detail: ru
          ? "Не удалось продлить сеанс. Подключите устройство заново."
          : "Cloud relay could not renew this phone’s sign-in. Pair again to reconnect.",
        action: "re-pair",
      };
    case "error":
      return {
        kind: "error",
        title: ru ? "Сервер недоступен" : "Cannot reach this server",
        detail: ru
          ? "Проверьте подключение к сети и повторите попытку."
          : "Check your network connection and try again.",
        action: "retry",
      };
    case "authenticating":
      return {
        kind: "loading",
        message: ru ? "Входим в аккаунт" : "Signing in",
      };
    case "idle":
      if (input.requiresSession) {
        return {
          kind: "loading",
          message: ru ? "Входим в аккаунт" : "Signing in",
        };
      }
      break;
    case "authenticated":
      break;
  }
  switch (input.load.kind) {
    case "failed":
      return {
        kind: "error",
        title: ru ? "Страница не загрузилась" : "The page did not load",
        detail: ru
          ? "Проверьте адрес сервера и подключение к сети."
          : "Check the server address and your network connection.",
        action: "retry",
      };
    case "http-error":
      return { kind: "webview", serverErrorStatus: input.load.status };
    case "loading":
    case "ready":
      return { kind: "webview", serverErrorStatus: null };
  }
}

export function revealsShellFailure(
  screen: ShellScreenState,
  requiresSession: boolean,
): boolean {
  if (screen.kind === "error") return true;
  if (screen.kind !== "webview" || screen.serverErrorStatus === null) {
    return false;
  }
  return !(
    requiresSession &&
    (screen.serverErrorStatus === 401 || screen.serverErrorStatus === 403)
  );
}

export function resolveShellLoadPath(input: {
  visitedPath: string | null;
  requestedPath: string | undefined;
}): string {
  if (input.visitedPath !== null) return input.visitedPath;
  if (input.requestedPath !== undefined && input.requestedPath.length > 0) {
    return input.requestedPath;
  }
  return "/";
}

export function shouldReloadForSession(
  previous: SessionState,
  next: SessionState,
  now: number,
  load: ShellLoadPhase,
): boolean {
  return (
    previous.status === "authenticated" &&
    next.status === "authenticated" &&
    previous !== next &&
    ((load.kind === "http-error" &&
      (load.status === 401 || load.status === 403)) ||
      (previous.expiresAt !== next.expiresAt && previous.expiresAt <= now))
  );
}
