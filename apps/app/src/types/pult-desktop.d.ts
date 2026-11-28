import type { PultDesktopApi } from "@pult/desktop-contract";

declare global {
  interface Window {
    pultDesktop?: PultDesktopApi;
  }
}

export {};
