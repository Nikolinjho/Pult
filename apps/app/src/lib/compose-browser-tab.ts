import { useCallback, useEffect } from "react";
import { atom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useRouteNavigate } from "@/components/ui/app-route-anchor";
import { getRootComposeRoutePath } from "@/lib/route-paths";

export const pendingComposeBrowserUrlAtom = atom<string | null>(null);

export function useOpenComposeBrowserTab(): (url: string) => void {
  const setPendingUrl = useSetAtom(pendingComposeBrowserUrlAtom);
  const navigate = useRouteNavigate();
  return useCallback(
    (url) => {
      setPendingUrl(url);
      navigate(getRootComposeRoutePath());
    },
    [navigate, setPendingUrl],
  );
}

export function usePendingComposeBrowserTab({
  isFocused,
  openBrowser,
}: {
  isFocused: boolean;
  openBrowser: ((url: string) => void) | null;
}): void {
  const store = useStore();
  const pendingUrl = useAtomValue(pendingComposeBrowserUrlAtom);
  useEffect(() => {
    if (!isFocused || openBrowser === null) return;
    const url = store.get(pendingComposeBrowserUrlAtom);
    if (url === null) return;
    store.set(pendingComposeBrowserUrlAtom, null);
    openBrowser(url);
  }, [isFocused, openBrowser, pendingUrl, store]);
}
