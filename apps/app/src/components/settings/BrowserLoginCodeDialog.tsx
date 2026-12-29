import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type {
  PultBrowserCodeRequest,
  PultDesktopBrowserLoginsApi,
} from "@pult/desktop-contract";
import { Button } from "@pult/shared-ui/button";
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
import { appToast } from "@/components/ui/app-toast";
import { useOpenComposeBrowserTab } from "@/lib/compose-browser-tab";
import { fillTemplate, useTranslate } from "@/lib/i18n";

const MAX_CODE_LENGTH = 64;

function isTextEntry(element: Element | null): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    element.matches("input, textarea, [contenteditable]")
  );
}

interface BrowserLoginCodeDialogProps {
  request: PultBrowserCodeRequest;
  onSubmit: (code: string) => void;
  onCancel: () => void;
  onSignInManually: (() => void) | null;
}

export function BrowserLoginCodeDialog({
  request,
  onSubmit,
  onCancel,
  onSignInManually,
}: BrowserLoginCodeDialogProps) {
  const t = useTranslate();
  const fieldId = useId();
  const [code, setCode] = useState("");
  const [shownState, setShownState] = useState(request.state);
  const inputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const checking = request.state === "checking";
  const rejected = request.state === "rejected";

  if (request.state !== shownState) {
    setShownState(request.state);
    if (rejected) setCode("");
  }

  useEffect(() => {
    if (rejected) inputRef.current?.focus();
  }, [rejected]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!checking && code.trim() !== "") onSubmit(code);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !checking) onCancel();
      }}
    >
      <DialogContent
        ref={contentRef}
        className="sm:max-w-md"
        hideCloseButton={checking}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const { activeElement } = document;
          if (activeElement instanceof HTMLElement)
            previousFocusRef.current = activeElement;
          if (isTextEntry(activeElement)) contentRef.current?.focus();
          else inputRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (previousFocusRef.current?.isConnected)
            previousFocusRef.current.focus();
        }}
        onEscapeKeyDown={(event) => {
          if (checking) event.preventDefault();
        }}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="wrap-anywhere">
              {fillTemplate(t("Code for {name}"), {
                name: new URL(request.loginUrl).host,
              })}
            </DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {fillTemplate(
                t(
                  "The site asks for a one-time code for {username}. Look for it in your authenticator app, SMS or email.",
                ),
                { username: request.username },
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={`${fieldId}-code`}>{t("One-time code")}</Label>
            <Input
              ref={inputRef}
              id={`${fieldId}-code`}
              autoComplete="one-time-code"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={MAX_CODE_LENGTH}
              aria-invalid={rejected}
              aria-describedby={rejected ? `${fieldId}-error` : undefined}
              disabled={checking}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            {rejected ? (
              <p
                id={`${fieldId}-error`}
                role="alert"
                className="text-xs text-destructive-text"
              >
                {t("The code didn't work. Enter a new one.")}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            {onSignInManually ? (
              <Button
                type="button"
                variant="ghost"
                className="text-muted-foreground sm:-ml-4 sm:mr-auto"
                disabled={checking}
                onClick={onSignInManually}
              >
                {t("Sign in manually")}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              disabled={checking}
              onClick={onCancel}
            >
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={checking || code.trim() === ""}>
              {t(checking ? "Signing in…" : "Sign in")}
            </Button>
          </DialogFooter>
          {onSignInManually ? (
            <p className="text-xs text-subtle-foreground">
              {t(
                "If you sign in manually, Pult remembers the sign-in but not the password.",
              )}
            </p>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BrowserLoginCodes({
  logins,
}: {
  logins: PultDesktopBrowserLoginsApi;
}) {
  const t = useTranslate();
  const openBrowserTab = useOpenComposeBrowserTab();
  const [requests, setRequests] = useState<readonly PultBrowserCodeRequest[]>(
    [],
  );

  useEffect(() => {
    let active = true;
    let updated = false;
    const unsubscribe = logins.onChanged((state) => {
      updated = true;
      setRequests(state.codeRequests ?? []);
    });
    logins
      .get()
      .then((state) => {
        if (active && !updated) setRequests(state.codeRequests ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [logins]);

  const { enterCode, cancelCode } = logins;
  const request = requests[0];
  if (!request || !enterCode || !cancelCode) return null;

  const report = (action: Promise<unknown>) => {
    action.catch(() =>
      appToast.error(t("Couldn't finish signing in. Try again.")),
    );
  };
  const signInManually = async (loginId: string) => {
    await cancelCode(request.id);
    await logins.signInManually(loginId);
    openBrowserTab(request.loginUrl);
  };
  const { loginId } = request;

  return (
    <BrowserLoginCodeDialog
      key={request.id}
      request={request}
      onSubmit={(code) => report(enterCode(request.id, code))}
      onCancel={() => report(cancelCode(request.id))}
      onSignInManually={
        loginId === null ? null : () => report(signInManually(loginId))
      }
    />
  );
}
