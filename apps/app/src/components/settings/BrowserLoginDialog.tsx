import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type {
  PultBrowserLogin,
  PultBrowserLoginInput,
  PultBrowserLoginSaveResult,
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
import { useTranslate } from "@/lib/i18n";

const SAVE_ERRORS = {
  "invalid-url":
    "Check the address: it needs https:// or http:// and no username or password.",
  "http-not-allowed": "Allow HTTP to save this site.",
  keychain: "Couldn't save the password to Keychain. Try again.",
  unknown: "Couldn't save the site. Try again.",
} as const;

interface BrowserLoginDialogProps {
  login: PultBrowserLogin | null;
  loginUrl: string;
  onSave: (input: PultBrowserLoginInput) => Promise<PultBrowserLoginSaveResult>;
  onClose: () => void;
}

export function BrowserLoginDialog({
  login,
  loginUrl: initialLoginUrl,
  onSave,
  onClose,
}: BrowserLoginDialogProps) {
  const t = useTranslate();
  const fieldId = useId();
  const [loginUrl, setLoginUrl] = useState(initialLoginUrl);
  const [editedUsername, setEditedUsername] = useState<string | null>(null);
  const username = editedUsername ?? login?.username ?? "";
  const [password, setPassword] = useState("");
  const [allowedOrigin, setAllowedOrigin] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<keyof typeof SAVE_ERRORS | null>(null);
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
  const canSave =
    !saving &&
    (allowHttp || url?.protocol === "https:") &&
    username !== "" &&
    password !== "";

  const closable = !saving;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    onSave({ loginUrl: loginUrl.trim(), allowHttp, username, password })
      .then((result) => (result.ok ? null : result.reason))
      .catch(() => "unknown" as const)
      .then((reason) => {
        if (!mounted.current) return;
        setSaving(false);
        setError(reason);
      });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && closable) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-md"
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
            <DialogTitle>
              {t(
                saving
                  ? "Saving…"
                  : login
                    ? "Change username and password"
                    : "Add site",
              )}
            </DialogTitle>
            <DialogDescription>
              {t(
                saving
                  ? "This only takes a moment."
                  : "The password is stored in Keychain on this Mac. An agent with terminal access can read it from there. Don't save passwords for email, banks or Google.",
              )}
            </DialogDescription>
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
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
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
          {error ? (
            <p role="alert" className="text-xs text-destructive-text">
              {t(SAVE_ERRORS[error])}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={!closable}
              onClick={onClose}
            >
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!canSave}>
              {t("Save and check")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
