import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type {
  PultBrowserLogin,
  PultBrowserLoginInput,
  PultBrowserLoginKeychainItem,
  PultBrowserLoginSaveResult,
  PultBrowserSignInOnceResult,
  PultDesktopBrowserLoginsApi,
} from "@pult/desktop-contract";
import { Button } from "@pult/shared-ui/button";
import { Checkbox } from "@pult/shared-ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import { Input } from "@pult/shared-ui/input";
import { Label } from "@pult/shared-ui/label";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { fillTemplate, useTranslate } from "@/lib/i18n";

const KEYCHAIN_LOOKUP_DELAY_MS = 300;

const SAVE_ERRORS = {
  "invalid-url":
    "Check the address: it needs https:// or http:// and no username or password.",
  "http-not-allowed": "Allow HTTP to save this site.",
  keychain: "Couldn't save the password to Keychain. Try again.",
  "keychain-item":
    "Couldn't read the password from Keychain. Allow access or enter the password.",
  unknown: "Couldn't save the site. Try again.",
  rejected: "The site rejected the username or password.",
  "no-form": "Pult couldn't find a sign-in form at this address.",
  "extra-step": "The site asks for a code. Sign in on the page itself.",
  "not-confirmed": "Couldn't confirm the sign-in. Try again.",
} as const;

interface BrowserLoginDialogProps {
  login: PultBrowserLogin | null;
  loginUrl: string;
  findInKeychain: PultDesktopBrowserLoginsApi["findInKeychain"];
  onSave: (input: PultBrowserLoginInput) => Promise<PultBrowserLoginSaveResult>;
  onSignInOnce:
    | ((input: PultBrowserLoginInput) => Promise<PultBrowserSignInOnceResult>)
    | null;
  onStopOffering: (() => void) | null;
  unprompted: boolean;
  onClose: () => void;
}

export function BrowserLoginDialog({
  login,
  loginUrl: initialLoginUrl,
  findInKeychain,
  onSave,
  onSignInOnce,
  onStopOffering,
  unprompted,
  onClose,
}: BrowserLoginDialogProps) {
  const t = useTranslate();
  const fieldId = useId();
  const [loginUrl, setLoginUrl] = useState(initialLoginUrl);
  const [editedUsername, setEditedUsername] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [allowedOrigin, setAllowedOrigin] = useState<string | null>(null);
  const [remember, setRemember] = useState(true);
  const [saving, setSaving] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<keyof typeof SAVE_ERRORS | null>(null);
  const [lookup, setLookup] = useState<{
    origin: string;
    item: PultBrowserLoginKeychainItem | null;
  } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const url = URL.parse(loginUrl.trim());
  const usesHttp = url?.protocol === "http:";
  const allowHttp = usesHttp && allowedOrigin === url.origin;
  const siteOrigin = usesHttp || url?.protocol === "https:" ? url.origin : null;
  const lookupOrigin = useDebouncedValue(siteOrigin, KEYCHAIN_LOOKUP_DELAY_MS);
  useEffect(() => {
    if (lookupOrigin === null || !findInKeychain) return;
    let active = true;
    findInKeychain(lookupOrigin)
      .catch(() => null)
      .then((item) => {
        if (active) setLookup({ origin: lookupOrigin, item });
      });
    return () => {
      active = false;
    };
  }, [findInKeychain, lookupOrigin]);
  const foundItem = lookup?.origin === siteOrigin ? lookup.item : null;
  const username =
    editedUsername ?? login?.username ?? foundItem?.username ?? "";
  const keychainItem =
    foundItem && ["", username].includes(foundItem.username) ? foundItem : null;
  const usesKeychain = password === "" && keychainItem !== null;
  const canSave =
    !saving &&
    (allowHttp || url?.protocol === "https:") &&
    username !== "" &&
    (password !== "" || usesKeychain);

  const closable = !saving;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    const send = remember || !onSignInOnce ? onSave : onSignInOnce;
    send({
      loginUrl: loginUrl.trim(),
      allowHttp,
      username,
      password: usesKeychain ? null : password,
    })
      .then((result) => (result.ok ? null : result.reason))
      .catch(() => "unknown" as const)
      .then((reason) => {
        if (!mounted.current) return;
        setSaving(false);
        setError(reason);
      });
  };

  const signsInOnce = onSignInOnce !== null && !remember;
  const siteName = URL.parse(initialLoginUrl)?.host;
  const title = saving
    ? t(signsInOnce ? "Signing in…" : "Saving…")
    : login
      ? t("Change username and password")
      : onSignInOnce && siteName
        ? fillTemplate(t("Sign in to {name}"), { name: siteName })
        : t("Add site");
  const description = saving
    ? usesKeychain
      ? "If macOS asks, allow access to Keychain."
      : signsInOnce
        ? "This can take up to half a minute."
        : "This only takes a moment."
    : signsInOnce
      ? "Pult signs in once and doesn't keep the password."
      : "The password is stored in Keychain on this Mac. An agent with terminal access can read it from there. Don't save passwords for email, banks or Google.";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && closable) onClose();
      }}
    >
      <DialogContent
        ref={contentRef}
        className="sm:max-w-md"
        onOpenAutoFocus={(event) => {
          if (!unprompted) return;
          event.preventDefault();
          contentRef.current?.focus();
        }}
        hideCloseButton={!closable}
        onEscapeKeyDown={(event) => {
          if (!closable) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (!closable) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
            <DialogDescription>{t(description)}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldId}-url`}>
              {t("Sign-in page address")}
            </Label>
            <Input
              id={`${fieldId}-url`}
              inputMode="url"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://ci.example.test/login"
              value={loginUrl}
              onChange={(event) => setLoginUrl(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldId}-username`}>{t("Username")}</Label>
            <Input
              id={`${fieldId}-username`}
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(event) => setEditedUsername(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldId}-password`}>{t("Password")}</Label>
            <Input
              id={`${fieldId}-password`}
              type="password"
              autoComplete="new-password"
              aria-describedby={
                keychainItem ? `${fieldId}-keychain` : undefined
              }
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <p
              id={`${fieldId}-keychain`}
              role="status"
              className="wrap-anywhere text-xs text-subtle-foreground empty:hidden"
            >
              {keychainItem
                ? fillTemplate(
                    t(
                      "Found in Keychain: “{name}”. Leave the password empty, and Pult will take it from there. macOS may ask for permission.",
                    ),
                    { name: keychainItem.name },
                  )
                : null}
            </p>
          </div>
          {usesHttp ? (
            <div className="flex items-start gap-2">
              <Checkbox
                id={`${fieldId}-http`}
                checked={allowHttp}
                onCheckedChange={(checked) =>
                  setAllowedOrigin(checked === true ? url.origin : null)
                }
              />
              <Label
                htmlFor={`${fieldId}-http`}
                className="text-xs font-normal leading-normal text-warning-text"
              >
                {t(
                  "Allow HTTP. The password is sent as plain text, and anyone on the network can intercept it.",
                )}
              </Label>
            </div>
          ) : null}
          {onSignInOnce ? (
            <div className="flex items-center gap-2">
              <Checkbox
                id={`${fieldId}-remember`}
                checked={remember}
                disabled={saving}
                onCheckedChange={(checked) => setRemember(checked === true)}
              />
              <Label
                htmlFor={`${fieldId}-remember`}
                className="text-xs font-normal leading-normal"
              >
                {t("Save in Keychain and sign in automatically next time")}
              </Label>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-xs text-destructive-text">
              {t(SAVE_ERRORS[error])}
            </p>
          ) : null}
          <DialogFooter>
            {onStopOffering ? (
              <Button
                type="button"
                variant="ghost"
                className="text-muted-foreground sm:-ml-4 sm:mr-auto"
                disabled={saving}
                onClick={onStopOffering}
              >
                {t("Never for this site")}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              disabled={!closable}
              onClick={onClose}
            >
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!canSave}>
              {t(
                signsInOnce
                  ? "Sign in"
                  : onSignInOnce
                    ? "Save and sign in"
                    : "Save and check",
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
