import { useEffect } from "react";
import { atom, useSetAtom } from "jotai";
import { useLocation } from "react-router-dom";
import { useRouteNavigate } from "@/components/ui/app-route-anchor";
import { getDesktopBrowserApi } from "@/lib/pult-desktop";
import { getSettingsSectionRoutePath } from "./settings-sections";

export const browserLoginFormRequestAtom = atom<{
  loginUrl: string | null;
} | null>(null);

export function BrowserLoginFormRequests() {
  const setRequest = useSetAtom(browserLoginFormRequestAtom);
  const navigate = useRouteNavigate();
  const { pathname } = useLocation();
  useEffect(
    () =>
      getDesktopBrowserApi()?.logins?.onOpenForm((loginUrl) => {
        setRequest({ loginUrl });
        const path = getSettingsSectionRoutePath("browser");
        if (pathname !== path) navigate(path);
      }),
    [navigate, pathname, setRequest],
  );
  return null;
}
