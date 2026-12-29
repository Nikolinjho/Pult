import { useEffect, useRef, useState } from "react";
import type {
  PultBrowserLoginInput,
  PultBrowserLoginSaveResult,
  PultBrowserSignInOnceResult,
  PultDesktopBrowserLoginsApi,
} from "@pult/desktop-contract";
import { useAtom, useStore } from "jotai";
import { appToast } from "@/components/ui/app-toast";
import { useTranslate } from "@/lib/i18n";
import { getDesktopBrowserApi } from "@/lib/pult-desktop";
import {
  browserLoginFormAtom,
  useCheckBrowserLogin,
  type BrowserLoginForm,
} from "./browser-login-form";
import { BrowserLoginCodes } from "./BrowserLoginCodeDialog";
import { BrowserLoginDialog } from "./BrowserLoginDialog";

function originOf(loginUrl: string): string | undefined {
  return URL.parse(loginUrl)?.origin;
}

function isWaiting(
  form: BrowserLoginForm,
  waiting: readonly BrowserLoginForm[],
): boolean {
  const origin = originOf(form.loginUrl);
  return waiting.some((other) => originOf(other.loginUrl) === origin);
}

export function BrowserLoginFormHost() {
  const logins = getDesktopBrowserApi()?.logins;
  return logins ? (
    <>
      <BrowserLoginForms logins={logins} />
      <BrowserLoginCodes logins={logins} />
    </>
  ) : null;
}

export function BrowserLoginForms({
  logins,
}: {
  logins: PultDesktopBrowserLoginsApi;
}) {
  const t = useTranslate();
  const store = useStore();
  const [form, setForm] = useAtom(browserLoginFormAtom);
  const [current, setCurrent] = useState(form?.login ?? null);
  const [formId, setFormId] = useState(0);
  const [shownForm, setShownForm] = useState(form);
  const waitingRef = useRef<BrowserLoginForm[]>([]);
  const check = useCheckBrowserLogin(logins);

  if (form !== shownForm) {
    setShownForm(form);
    setCurrent(form?.login ?? null);
    setFormId((id) => id + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    const open = async (
      source: BrowserLoginForm["source"],
      loginUrl: string,
    ) => {
      const state = await logins.get().catch(() => null);
      if (controller.signal.aborted) return;
      const origin = originOf(loginUrl);
      const login =
        state?.logins.find((entry) => entry.origin === origin) ?? null;
      if (source === "page" && login) return;
      const next = { source, login, loginUrl };
      const shown = store.get(browserLoginFormAtom);
      if (shown === null) store.set(browserLoginFormAtom, next);
      else if (
        source === "page" &&
        !isWaiting(next, [shown, ...waitingRef.current])
      )
        waitingRef.current.push(next);
    };
    const unsubscribeRequests = logins.onOpenForm(
      (loginUrl) => void open("request", loginUrl ?? ""),
    );
    const unsubscribePages = logins.onSignInForm?.(
      (loginUrl) => void open("page", loginUrl),
    );
    return () => {
      controller.abort();
      unsubscribeRequests();
      unsubscribePages?.();
    };
  }, [logins, store]);

  const openLoginId = form?.login?.id;
  useEffect(() => {
    if (openLoginId === undefined) return;
    return logins.onChanged((state) =>
      setCurrent(
        (previous) =>
          state.logins.find((entry) => entry.id === openLoginId) ?? previous,
      ),
    );
  }, [logins, openLoginId]);

  if (form === null) return null;

  const close = () => {
    if (store.get(browserLoginFormAtom) !== form) return;
    setForm(waitingRef.current.shift() ?? null);
  };

  const save = async (
    input: PultBrowserLoginInput,
  ): Promise<PultBrowserLoginSaveResult> => {
    const result = await logins.save(input);
    if (!result.ok) return result;
    close();
    const { origin } = new URL(input.loginUrl);
    if (form.login && form.login.origin !== origin)
      logins
        .remove(form.login.id)
        .catch(() => appToast.error(t("Couldn't save the change. Try again.")));
    const saved = await logins.get().catch(() => null);
    const login = saved?.logins.find((entry) => entry.origin === origin);
    if (login) void check(login);
    return result;
  };

  const { signInOnce, stopOffering } = logins;
  const canSignInOnce = form.source !== "settings" && form.login === null;

  async function signIn(
    send: NonNullable<PultDesktopBrowserLoginsApi["signInOnce"]>,
    input: PultBrowserLoginInput,
  ): Promise<PultBrowserSignInOnceResult> {
    const result = await send(input);
    if (result.ok) close();
    return result;
  }

  return (
    <BrowserLoginDialog
      key={formId}
      login={current}
      loginUrl={form.loginUrl}
      unprompted={form.source !== "settings"}
      findInKeychain={logins.findInKeychain}
      onSave={save}
      onSignInOnce={
        signInOnce && canSignInOnce
          ? (input) => signIn(signInOnce, input)
          : null
      }
      onStopOffering={
        stopOffering && form.source === "page"
          ? () => {
              close();
              stopOffering(form.loginUrl).catch(() =>
                appToast.error(t("Couldn't save the change. Try again.")),
              );
            }
          : null
      }
      onClose={close}
    />
  );
}
