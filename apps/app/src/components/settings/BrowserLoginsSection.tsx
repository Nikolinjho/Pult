import { useEffect, useId, useRef, useState } from "react";
import type {
  PultBrowserLogin,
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
import { useAtom, useAtomValue } from "jotai";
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
import {
  browserLoginFormAtom,
  checkingBrowserLoginIdsAtom,
  useCheckBrowserLogin,
} from "./browser-login-form";
import { settingDescriptions } from "./setting-descriptions";

const CLOCK_INTERVAL_MS = 60_000;
const SECTION_TITLE = "Automatic sign-in";
const KEEP_SESSIONS_LABEL = "Keep sessions between restarts";

type NeedsUserReason = Extract<
  PultBrowserLogin["status"],
  { state: "needs-user" }
>["reason"];

const REASONS: Record<
  NeedsUserReason,
  { text: string; canRetry: boolean; needsCode?: true }
> = {
  rejected: { text: "Needs you: the password was rejected", canRetry: true },
  "no-form": {
    text: "Needs you: the page has no sign-in form",
    canRetry: false,
  },
  "extra-step": {
    text: "Needs you: the site asks for a code",
    canRetry: false,
    needsCode: true,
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

interface LoginRowProps {
  login: PultBrowserLogin;
  signingIn: boolean;
  now: number;
  canEnterCode: boolean;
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
  canEnterCode,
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
            {reason.needsCode && canEnterCode ? (
              <Button
                size="sm"
                variant="outline"
                aria-describedby={nameId}
                onClick={onCheck}
              >
                {t("Enter code")}
              </Button>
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
  const [form, setForm] = useAtom(browserLoginFormAtom);
  const checkingIds = useAtomValue(checkingBrowserLoginIdsAtom);
  const check = useCheckBrowserLogin(logins);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const wasFormOpenRef = useRef(false);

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
    if (form?.source === "settings") {
      wasFormOpenRef.current = true;
      return;
    }
    if (form !== null || !wasFormOpenRef.current) return;
    wasFormOpenRef.current = false;
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    const timer = window.setTimeout(() =>
      (target?.isConnected ? target : addButtonRef.current)?.focus(),
    );
    return () => window.clearTimeout(timer);
  }, [form]);

  const openForm = (
    login: PultBrowserLogin | null,
    trigger: HTMLElement | null,
  ) => {
    returnFocusRef.current = trigger;
    setForm({
      source: "settings",
      login,
      loginUrl: login?.loginUrl ?? "",
    });
  };

  const reportFailure = (action: Promise<unknown>) => {
    action.catch(() =>
      appToast.error(t("Couldn't save the change. Try again.")),
    );
  };

  const signInManually = async (login: PultBrowserLogin) => {
    await logins.signInManually(login.id);
    openBrowserTab(login.loginUrl);
  };

  return (
    <SettingsSection
      title={SECTION_TITLE}
      description={settingDescriptions[SECTION_TITLE]}
      action={
        <Button
          ref={addButtonRef}
          variant="outline"
          size="sm"
          disabled={state.status !== "ready"}
          onClick={(event) => openForm(null, event.currentTarget)}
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
              canEnterCode={logins.enterCode !== undefined}
              onCheck={() => void check(login)}
              onEdit={(trigger) => openForm(login, trigger)}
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
  );
}
