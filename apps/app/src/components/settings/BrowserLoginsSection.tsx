import { useEffect, useId, useRef, useState } from "react";
import type {
  PultBrowserLogin,
  PultBrowserLoginInput,
  PultBrowserLoginSaveResult,
  PultBrowserLoginsState,
  PultDesktopBrowserLoginsApi,
} from "@pult/desktop-contract";
import type { InterfaceLanguage } from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { Switch } from "@pult/shared-ui/switch";
import { useAtom } from "jotai";
import { appToast } from "@/components/ui/app-toast";
import {
  SettingsLoadError,
  SettingsRow,
  SettingsRowList,
  SettingsSection,
  SettingsWithControl,
} from "@/components/ui/settings-section";
import { useOpenComposeBrowserTab } from "@/lib/compose-browser-tab";
import {
  fillTemplate,
  useLanguage,
  useTranslate,
  type Translate,
} from "@/lib/i18n";
import { browserLoginFormRequestAtom } from "./browser-login-form-request";
import { BrowserLoginDialog } from "./BrowserLoginDialog";
import { settingDescriptions } from "./setting-descriptions";

const CLOCK_INTERVAL_MS = 60_000;
const SECTION_TITLE = "Automatic sign-in";
const KEEP_SESSIONS_LABEL = "Keep sessions between restarts";

type NeedsUserReason = Extract<
  PultBrowserLogin["status"],
  { state: "needs-user" }
>["reason"];

const REASONS: Record<NeedsUserReason, { text: string; canRetry: boolean }> = {
  rejected: { text: "Needs you: the password was rejected", canRetry: true },
  "no-form": {
    text: "Needs you: the page has no sign-in form",
    canRetry: false,
  },
  "extra-step": {
    text: "Needs you: the site asks for a code",
    canRetry: false,
  },
  timeout: {
    text: "Needs you: couldn't confirm the sign-in",
    canRetry: true,
  },
  repeated: {
    text: "Needs you: the site asked to sign in again",
    canRetry: true,
  },
  keychain: {
    text: "Needs you: couldn't read the password from Keychain",
    canRetry: true,
  },
};

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; value: PultBrowserLoginsState };

interface OpenForm {
  login: PultBrowserLogin | null;
  loginUrl: string;
}

function siteName(login: PultBrowserLogin): string {
  return new URL(login.origin).host;
}

function signedInText(
  at: number,
  now: number,
  t: Translate,
  language: InterfaceLanguage,
): string {
  if (now - at < CLOCK_INTERVAL_MS) return t("Signed in just now");
  const locale = language === "ru" ? "ru" : undefined;
  const date = new Date(at);
  const time = date.toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
  if (date.toDateString() === new Date(now).toDateString())
    return fillTemplate(t("Signed in today at {time}"), { time });
  return fillTemplate(t("Signed in on {date} at {time}"), {
    date: date.toLocaleDateString(locale, { month: "short", day: "numeric" }),
    time,
  });
}

function presentStatus(
  login: PultBrowserLogin,
  signingIn: boolean,
  now: number,
  t: Translate,
  language: InterfaceLanguage,
): { text: string; dotClass: string; attention: boolean } {
  const idle = "border border-muted-foreground";
  if (signingIn)
    return {
      text: t("Signing in…"),
      dotClass: "bg-muted-foreground animate-pulse motion-reduce:animate-none",
      attention: false,
    };
  if (!login.enabled)
    return { text: t("Turned off"), dotClass: idle, attention: false };
  switch (login.status.state) {
    case "never":
      return { text: t("Not signed in yet"), dotClass: idle, attention: false };
    case "signed-in":
      return {
        text: signedInText(login.status.at, now, t, language),
        dotClass: "bg-success",
        attention: false,
      };
    case "needs-user":
      return {
        text: t(REASONS[login.status.reason].text),
        dotClass: "bg-warning",
        attention: true,
      };
  }
}

async function attemptSignIn(
  logins: PultDesktopBrowserLoginsApi,
  login: PultBrowserLogin,
): Promise<boolean> {
  if (!login.enabled) await logins.setEnabled(login.id, true);
  if ((await logins.retry(login.id)) !== "needs-user") return true;
  const { logins: current } = await logins.get();
  const after = current.find((entry) => entry.id === login.id);
  return !after || after.status.state === "needs-user";
}

interface LoginRowProps {
  login: PultBrowserLogin;
  signingIn: boolean;
  now: number;
  onCheck: () => void;
  onEdit: (trigger: HTMLElement | null) => void;
  onRemove: () => void;
  onSetEnabled: (enabled: boolean) => void;
  onSignInManually: () => void;
}

function LoginRow({
  login,
  signingIn,
  now,
  onCheck,
  onEdit,
  onRemove,
  onSetEnabled,
  onSignInManually,
}: LoginRowProps) {
  const t = useTranslate();
  const language = useLanguage();
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const nameId = useId();
  const name = siteName(login);
  const status = presentStatus(login, signingIn, now, t, language);
  const reason =
    status.attention && login.status.state === "needs-user"
      ? REASONS[login.status.reason]
      : null;
  return (
    <SettingsRow className="items-start">
      <div className="min-w-0 flex-1">
        <p id={nameId} className="wrap-anywhere font-medium text-foreground">
          {name}
        </p>
        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-subtle-foreground">
          <span
            role="status"
            className={cn(
              "inline-flex min-w-0 items-center gap-1.5",
              status.attention && "text-warning-text",
            )}
          >
            <span
              aria-hidden
              className={cn("size-1.5 shrink-0 rounded-full", status.dotClass)}
            />
            {status.text}
          </span>
          {login.username ? (
            <span className="min-w-0 wrap-anywhere">{login.username}</span>
          ) : null}
          {login.origin.startsWith("http:") ? (
            <span>{t("HTTP allowed")}</span>
          ) : null}
        </div>
        {reason ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {reason.canRetry ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  aria-describedby={nameId}
                  onClick={(event) => onEdit(event.currentTarget)}
                >
                  {t("Update password")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  aria-describedby={nameId}
                  onClick={onCheck}
                >
                  {t("Retry")}
                </Button>
              </>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              aria-describedby={nameId}
              onClick={onSignInManually}
            >
              {t("Sign in manually")}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Switch
          checked={login.enabled}
          onCheckedChange={onSetEnabled}
          aria-label={fillTemplate(t("Automatic sign-in for {name}"), { name })}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuTriggerRef}
              variant="ghost"
              size="icon"
              className="-my-1.5 size-8 shrink-0 text-muted-foreground data-[state=open]:bg-state-active data-[state=open]:text-foreground"
              aria-label={fillTemplate(t("Actions for {name}"), { name })}
            >
              <Icon name="MoreHorizontal" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" mobileTitle={name}>
            <DropdownMenuItem disabled={signingIn} onSelect={onCheck}>
              {t("Sign in now")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onEdit(menuTriggerRef.current)}>
              {t("Change username and password")}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={onRemove}>
              {t("Remove")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </SettingsRow>
  );
}

export function BrowserLoginsSection({
  logins,
}: {
  logins: PultDesktopBrowserLoginsApi;
}) {
  const t = useTranslate();
  const openBrowserTab = useOpenComposeBrowserTab();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [form, setForm] = useState<OpenForm | null>(null);
  const [checkingIds, setCheckingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [request, setRequest] = useAtom(browserLoginFormRequestAtom);
  const [handledRequest, setHandledRequest] = useState<typeof request>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const wasFormOpenRef = useRef(false);

  if (
    request !== null &&
    request !== handledRequest &&
    state.status === "ready"
  ) {
    setHandledRequest(request);
    if (form === null) {
      const loginUrl = request.loginUrl ?? "";
      const origin = URL.parse(loginUrl)?.origin;
      const login =
        state.value.logins.find((entry) => entry.origin === origin) ?? null;
      setForm({ login, loginUrl });
    }
  }

  useEffect(() => {
    if (handledRequest !== null) setRequest(null);
  }, [handledRequest, setRequest]);

  useEffect(() => {
    let active = true;
    let updated = false;
    const show = (value: PultBrowserLoginsState) => {
      setNow(Date.now());
      setState({ status: "ready", value });
    };
    const unsubscribe = logins.onChanged((value) => {
      updated = true;
      show(value);
    });
    logins
      .get()
      .then((value) => {
        if (active && !updated) show(value);
      })
      .catch(() => {
        if (active && !updated) setState({ status: "error" });
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [attempt, logins]);

  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(Date.now()),
      CLOCK_INTERVAL_MS,
    );
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (form !== null) {
      wasFormOpenRef.current = true;
      return;
    }
    if (!wasFormOpenRef.current) return;
    wasFormOpenRef.current = false;
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    const timer = window.setTimeout(() =>
      (target?.isConnected ? target : addButtonRef.current)?.focus(),
    );
    return () => window.clearTimeout(timer);
  }, [form]);

  const formLogin =
    (state.status === "ready" &&
      state.value.logins.find((entry) => entry.id === form?.login?.id)) ||
    (form?.login ?? null);

  const openForm = (next: OpenForm, trigger: HTMLElement | null) => {
    returnFocusRef.current = trigger;
    setForm(next);
  };

  const reportFailure = (action: Promise<unknown>) => {
    action.catch(() =>
      appToast.error(t("Couldn't save the change. Try again.")),
    );
  };

  const check = async (login: PultBrowserLogin) => {
    setCheckingIds((current) => new Set(current).add(login.id));
    const settled = await attemptSignIn(logins, login).catch(() => false);
    setCheckingIds((current) => {
      const next = new Set(current);
      next.delete(login.id);
      return next;
    });
    if (settled) return;
    appToast.error(
      fillTemplate(
        t(
          "Couldn't sign in to {name}. Check that the site opens, then try again.",
        ),
        { name: siteName(login) },
      ),
    );
  };

  const save = async (
    opened: OpenForm,
    input: PultBrowserLoginInput,
  ): Promise<PultBrowserLoginSaveResult> => {
    const result = await logins.save(input);
    if (!result.ok) return result;
    setForm((current) => (current === opened ? null : current));
    const { origin } = new URL(input.loginUrl);
    if (opened.login && opened.login.origin !== origin)
      reportFailure(logins.remove(opened.login.id));
    const saved = await logins.get().catch(() => null);
    const login = saved?.logins.find((entry) => entry.origin === origin);
    if (login) void check(login);
    return result;
  };

  const signInManually = async (login: PultBrowserLogin) => {
    await logins.signInManually(login.id);
    openBrowserTab(login.loginUrl);
  };

  return (
    <>
      <SettingsSection
        title={SECTION_TITLE}
        description={settingDescriptions[SECTION_TITLE]}
        action={
          <Button
            ref={addButtonRef}
            variant="outline"
            size="sm"
            disabled={state.status !== "ready"}
            onClick={(event) =>
              openForm({ login: null, loginUrl: "" }, event.currentTarget)
            }
          >
            {t("Add site")}
          </Button>
        }
      >
        {state.status === "loading" ? (
          <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : state.status === "error" ? (
          <SettingsLoadError
            message="Couldn't load the sites."
            retryLabel="Retry"
            onRetry={() => {
              setState({ status: "loading" });
              setAttempt((current) => current + 1);
            }}
          />
        ) : (
          <SettingsRowList>
            {state.value.logins.length === 0 ? (
              <SettingsRow className="text-subtle-foreground">
                {t(
                  "No sites yet. Add a site, and Pult will sign in to it for you.",
                )}
              </SettingsRow>
            ) : null}
            {state.value.logins.map((login) => (
              <LoginRow
                key={login.id}
                login={login}
                signingIn={login.signingIn || checkingIds.has(login.id)}
                now={now}
                onCheck={() => void check(login)}
                onEdit={(trigger) =>
                  openForm({ login, loginUrl: login.loginUrl }, trigger)
                }
                onRemove={() =>
                  reportFailure(
                    logins
                      .remove(login.id)
                      .then(() => addButtonRef.current?.focus()),
                  )
                }
                onSetEnabled={(enabled) =>
                  reportFailure(logins.setEnabled(login.id, enabled))
                }
                onSignInManually={() => reportFailure(signInManually(login))}
              />
            ))}
            <SettingsRow>
              <SettingsWithControl
                label={KEEP_SESSIONS_LABEL}
                description={settingDescriptions[KEEP_SESSIONS_LABEL]}
              >
                <Switch
                  checked={state.value.persistSessions}
                  onCheckedChange={(enabled) =>
                    reportFailure(logins.setPersistSessions(enabled))
                  }
                  aria-label={t(KEEP_SESSIONS_LABEL)}
                />
              </SettingsWithControl>
            </SettingsRow>
          </SettingsRowList>
        )}
      </SettingsSection>
      {form ? (
        <BrowserLoginDialog
          login={formLogin}
          loginUrl={form.loginUrl}
          findInKeychain={logins.findInKeychain}
          onSave={(input) => save(form, input)}
          onClose={() => setForm(null)}
        />
      ) : null}
    </>
  );
}
