import { contextBridge, ipcRenderer } from "electron";
import {
  PULT_DESKTOP_BROWSER_GUEST_MESSAGE_CHANNEL,
  PULT_DESKTOP_BROWSER_PAGE_BRIDGE_KEY,
  PULT_DESKTOP_BROWSER_PAGE_WORLD_ID,
} from "./desktop-browser-ipc.js";

contextBridge.exposeInIsolatedWorld(
  PULT_DESKTOP_BROWSER_PAGE_WORLD_ID,
  PULT_DESKTOP_BROWSER_PAGE_BRIDGE_KEY,
  {
    postMessage(channel: unknown, data: unknown): void {
      ipcRenderer.send(PULT_DESKTOP_BROWSER_GUEST_MESSAGE_CHANNEL, {
        channel,
        data,
      });
    },
  },
);
