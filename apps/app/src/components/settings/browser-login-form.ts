import type {
  PultBrowserLogin,
  PultDesktopBrowserLoginsApi,
} from "@pult/desktop-contract";
import { atom, useSetAtom } from "jotai";
import { useCallback } from "react";
import { appToast } from "@/components/ui/app-toast";
import { fillTemplate, useTranslate } from "@/lib/i18n";

export interface BrowserLoginForm {
  source: "settings" | "request" | "page";
  login: PultBrowserLogin | null;
  loginUrl: string;
}

export const browserLoginFormAtom = atom<BrowserLoginForm | null>(null);
export const checkingBrowserLoginIdsAtom = atom<ReadonlySet<string>>(
  new Set<string>(),
);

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

export function useCheckBrowserLogin(
  logins: PultDesktopBrowserLoginsApi | undefined,
): (login: PultBrowserLogin) => Promise<void> {
  const t = useTranslate();
  const setCheckingIds = useSetAtom(checkingBrowserLoginIdsAtom);
  return useCallback(
    async (login) => {
      if (!logins) return;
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
          { name: new URL(login.origin).host },
        ),
      );
    },
    [logins, setCheckingIds, t],
  );
}
