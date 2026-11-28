import { BrowserWindow, ipcMain, type IpcMainEvent } from "electron";
import { z } from "zod";
import {
  pultDesktopBrowserAttachRequestSchema,
  pultDesktopBrowserEvaluateRequestSchema,
  pultDesktopBrowserFindInPageRequestSchema,
  pultDesktopBrowserNavigateRequestSchema,
  pultDesktopBrowserSetBoundsRequestSchema,
  pultDesktopBrowserSetThreadDiscardedRequestSchema,
  pultDesktopBrowserSetVisibleRequestSchema,
  pultDesktopBrowserStopFindInPageRequestSchema,
  pultDesktopBrowserTabRefSchema,
  type PultDesktopBrowserEvaluateResult,
} from "@pult/desktop-contract";
import {
  PULT_DESKTOP_BROWSER_ATTACH_CHANNEL,
  PULT_DESKTOP_BROWSER_CHROME_FOCUS_CHANNEL,
  PULT_DESKTOP_BROWSER_DETACH_CHANNEL,
  PULT_DESKTOP_BROWSER_EVALUATE_CHANNEL,
  PULT_DESKTOP_BROWSER_FOCUS_CHANNEL,
  PULT_DESKTOP_BROWSER_FIND_IN_PAGE_CHANNEL,
  PULT_DESKTOP_BROWSER_GO_BACK_CHANNEL,
  PULT_DESKTOP_BROWSER_GO_FORWARD_CHANNEL,
  PULT_DESKTOP_BROWSER_NAVIGATE_CHANNEL,
  PULT_DESKTOP_BROWSER_RELOAD_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_BOUNDS_CHANNEL,
  PULT_DESKTOP_BROWSER_LIST_THREADS_WITH_TABS_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_THREAD_DISCARDED_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_VISIBLE_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_VISIBLE_WITHOUT_FOCUS_CHANNEL,
  PULT_DESKTOP_BROWSER_STOP_CHANNEL,
  PULT_DESKTOP_BROWSER_STOP_FIND_IN_PAGE_CHANNEL,
} from "./desktop-browser-ipc.js";
import type { DesktopBrowserViewManager } from "./desktop-browser-view.js";

function hostWindowFromBrowserIpcEvent(
  event: IpcMainEvent,
): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

function registerRequestCommand<T>(
  channel: string,
  schema: z.ZodType<T>,
  run: (args: { hostWindow: BrowserWindow; request: T }) => void,
): void {
  ipcMain.on(channel, (event, payload: unknown) => {
    const hostWindow = hostWindowFromBrowserIpcEvent(event);
    if (hostWindow === null) {
      return;
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      return;
    }
    run({ hostWindow, request: parsed.data });
  });
}

export function registerDesktopBrowserIpc(
  manager: DesktopBrowserViewManager,
): void {
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_ATTACH_CHANNEL,
    pultDesktopBrowserAttachRequestSchema,
    (args) => manager.attach(args),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_NAVIGATE_CHANNEL,
    pultDesktopBrowserNavigateRequestSchema,
    (args) => manager.navigate(args),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_SET_BOUNDS_CHANNEL,
    pultDesktopBrowserSetBoundsRequestSchema,
    (args) => manager.setBounds(args),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_SET_VISIBLE_CHANNEL,
    pultDesktopBrowserSetVisibleRequestSchema,
    (args) => manager.setVisible(args),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_SET_VISIBLE_WITHOUT_FOCUS_CHANNEL,
    pultDesktopBrowserSetVisibleRequestSchema,
    (args) => manager.setVisibleWithoutFocus(args),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_FIND_IN_PAGE_CHANNEL,
    pultDesktopBrowserFindInPageRequestSchema,
    (args) => manager.findInPage(args),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_STOP_FIND_IN_PAGE_CHANNEL,
    pultDesktopBrowserStopFindInPageRequestSchema,
    (args) => manager.stopFindInPage(args),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_DETACH_CHANNEL,
    pultDesktopBrowserTabRefSchema,
    ({ hostWindow, request }) =>
      manager.detach({ hostWindow, tabId: request.tabId }),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_SET_THREAD_DISCARDED_CHANNEL,
    pultDesktopBrowserSetThreadDiscardedRequestSchema,
    (args) => manager.setThreadDiscarded(args),
  );
  ipcMain.handle(PULT_DESKTOP_BROWSER_LIST_THREADS_WITH_TABS_CHANNEL, (event) => {
    if (BrowserWindow.fromWebContents(event.sender) === null) return [];
    const tabs = manager.listTabs({
      hostWebContentsId: event.sender.id,
      threadId: null,
    });
    return [...new Set(tabs.map((tab) => tab.threadId))];
  });
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_FOCUS_CHANNEL,
    pultDesktopBrowserTabRefSchema,
    ({ hostWindow, request }) =>
      manager.focus({ hostWindow, tabId: request.tabId }),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_GO_BACK_CHANNEL,
    pultDesktopBrowserTabRefSchema,
    ({ hostWindow, request }) =>
      manager.goBack({ hostWindow, tabId: request.tabId }),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_GO_FORWARD_CHANNEL,
    pultDesktopBrowserTabRefSchema,
    ({ hostWindow, request }) =>
      manager.goForward({ hostWindow, tabId: request.tabId }),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_RELOAD_CHANNEL,
    pultDesktopBrowserTabRefSchema,
    ({ hostWindow, request }) =>
      manager.reload({ hostWindow, tabId: request.tabId }),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_CHROME_FOCUS_CHANNEL,
    pultDesktopBrowserTabRefSchema.extend({ focused: z.boolean() }),
    ({ hostWindow, request }) =>
      manager.setChromeFocus({ hostWindow, ...request }),
  );
  registerRequestCommand(
    PULT_DESKTOP_BROWSER_STOP_CHANNEL,
    pultDesktopBrowserTabRefSchema,
    ({ hostWindow, request }) =>
      manager.stop({ hostWindow, tabId: request.tabId }),
  );
  ipcMain.handle(
    PULT_DESKTOP_BROWSER_EVALUATE_CHANNEL,
    async (
      event,
      payload: unknown,
    ): Promise<PultDesktopBrowserEvaluateResult> => {
      const hostWindow = BrowserWindow.fromWebContents(event.sender);
      if (hostWindow === null) {
        return { ok: false, error: "Browser host window is not available" };
      }
      const parsed = pultDesktopBrowserEvaluateRequestSchema.safeParse(payload);
      if (!parsed.success) {
        return { ok: false, error: "Invalid browser page evaluation request" };
      }
      return manager.evaluate({ hostWindow, request: parsed.data });
    },
  );
}
