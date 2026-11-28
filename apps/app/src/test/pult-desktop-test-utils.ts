import type {
  PultDesktopApi,
  PultDesktopBrowserApi,
  PultDesktopInfo,
} from "@pult/desktop-contract";

export function createNoopDesktopBrowserApi(): PultDesktopBrowserApi {
  return {
    attach() {},
    detach() {},
    navigate() {},
    goBack() {},
    goForward() {},
    reload() {},
    stop() {},
    focus() {},
    setBounds() {},
    setVisible() {},
    setVisibleWithoutFocus() {},
    onState() {
      return () => {};
    },
    onOpenTab() {
      return () => {};
    },
    onFocus() {
      return () => {};
    },
  };
}

export function createPultDesktopApi(
  info: PultDesktopInfo,
  browser: PultDesktopBrowserApi = createNoopDesktopBrowserApi(),
): PultDesktopApi {
  return {
    ...info,
    browser,
    async checkForUpdates() {
      return info;
    },
    async getInfo() {
      return info;
    },
    async installUpdate() {},
    onChange() {
      return () => {};
    },
    setTheme() {},
    openExternalUrl() {},
  };
}
