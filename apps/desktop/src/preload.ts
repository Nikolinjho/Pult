import {
  MACOS_TRAFFIC_LIGHT_INSET_PX,
  MACOS_TRAFFIC_LIGHT_TOP_INSET_PX,
  macEventSoundSchema,
} from "@pult/desktop-contract";
import { contextBridge, ipcRenderer, webFrame } from "electron";
import { appCommandIdSchema, type AppCommandId } from "@pult/domain";
import {
  desktopBrowserImportOutcomeSchema,
  desktopBrowserImportSourceSchema,
} from "@pult/host-daemon-contract";
import { z } from "zod";
import {
  pultBrowserLoginCheckResultSchema,
  pultBrowserLoginKeychainItemSchema,
  pultBrowserLoginSaveResultSchema,
  pultBrowserSignInOnceResultSchema,
  pultBrowserLoginsStateSchema,
  pultDesktopBrowserEvaluateResultSchema,
  pultDesktopBrowserFindResultSchema,
  pultDesktopBrowserOpenTabRequestSchema,
  pultDesktopBrowserPageMessageSchema,
  pultDesktopBrowserScopedOpenTabRequestSchema,
  pultDesktopBrowserTabRefSchema,
  pultDesktopBrowserSnapshotSchema,
  pultDesktopBrowserStateSchema,
  pultDesktopBrowserTargetSchema,
  pultDesktopBrowserControlStateSchema,
  pultDesktopBrowserRevealRequestSchema,
  type PultDesktopBrowserControlState,
  type PultDesktopClipboardContent,
  type PultDesktopBrowserRevealRequest,
  pultDesktopInfoSchema,
  pultDesktopWindowStateSchema,
  type PultDesktopApi,
  type DesktopNotificationResponse,
  type PultDesktopAppCommandHandler,
  type PultBrowserLoginsState,
  type PultDesktopBrowserApi,
  type PultDesktopBrowserLoginsApi,
  type PultDesktopBrowserFindResultHandler,
  type PultDesktopWindowFindRequest,
  type PultDesktopBrowserPageMessageHandler,
  type PultDesktopBrowserOpenTabHandler,
  type PultDesktopBrowserScopedOpenTabHandler,
  type PultDesktopBrowserFocusHandler,
  type PultDesktopBrowserSnapshotHandler,
  type PultDesktopBrowserStateHandler,
  type PultDesktopBrowserState,
  type PultDesktopBrowserUnsubscribe,
  type PultDesktopBrowserViewBounds,
  type PultDesktopCloseWindowRequestHandler,
  pultDesktopUpdateProgressSchema,
  type PultDesktopUpdateProgress,
  type PultDesktopInfo,
  type PultDesktopInfoChangeHandler,
  type PultDesktopInfoUnsubscribe,
  type PultDesktopOpenNewTabHandler,
  type PultDesktopTheme,
  type PultDesktopWindowState,
  type PultDesktopWindowStateChangeHandler,
  type PultDesktopZoomChangeHandler,
} from "@pult/desktop-contract";
import {
  PULT_DESKTOP_CHECK_FOR_UPDATES_CHANNEL,
  PULT_DESKTOP_INSTALL_UPDATE_CHANNEL,
  PULT_DESKTOP_GET_INFO_CHANNEL,
  PULT_DESKTOP_INFO_CHANGED_CHANNEL,
  PULT_DESKTOP_OPEN_EXTERNAL_URL_CHANNEL,
  PULT_DESKTOP_OPEN_APPLICATION_URL_CHANNEL,
  PULT_DESKTOP_SET_THEME_CHANNEL,
  PULT_DESKTOP_ZOOM_CHANGED_CHANNEL,
  PULT_DESKTOP_ZOOM_COMMAND_CHANNEL,
  PULT_DESKTOP_GET_UPDATE_PROGRESS_CHANNEL,
  PULT_DESKTOP_UPDATE_PROGRESS_CHANNEL,
} from "./desktop-update-ipc.js";
import {
  PULT_DESKTOP_BROWSER_ATTACH_CHANNEL,
  PULT_DESKTOP_BROWSER_TARGET_CHANNEL,
  PULT_DESKTOP_BROWSER_GET_CONTROL_CHANNEL,
  PULT_DESKTOP_BROWSER_CONTROL_CHANNEL,
  PULT_DESKTOP_BROWSER_RELEASE_CONTROL_CHANNEL,
  PULT_DESKTOP_BROWSER_REVEAL_CHANNEL,
  PULT_DESKTOP_BROWSER_DETACH_CHANNEL,
  PULT_DESKTOP_BROWSER_LIST_THREADS_WITH_TABS_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_THREAD_DISCARDED_CHANNEL,
  PULT_DESKTOP_BROWSER_FOCUS_CHANNEL,
  PULT_DESKTOP_BROWSER_FOCUSED_CHANNEL,
  PULT_DESKTOP_BROWSER_FIND_IN_PAGE_CHANNEL,
  PULT_DESKTOP_BROWSER_FIND_RESULT_CHANNEL,
  PULT_DESKTOP_BROWSER_GO_BACK_CHANNEL,
  PULT_DESKTOP_BROWSER_GO_FORWARD_CHANNEL,
  PULT_DESKTOP_BROWSER_NAVIGATE_CHANNEL,
  PULT_DESKTOP_BROWSER_OPEN_TAB_CHANNEL,
  PULT_DESKTOP_BROWSER_RELOAD_CHANNEL,
  PULT_DESKTOP_BROWSER_CHROME_FOCUS_CHANNEL,
  PULT_DESKTOP_BROWSER_SCOPED_OPEN_TAB_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_BOUNDS_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_VISIBLE_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_VISIBLE_WITHOUT_FOCUS_CHANNEL,
  PULT_DESKTOP_BROWSER_SNAPSHOT_CHANNEL,
  PULT_DESKTOP_BROWSER_STATE_CHANNEL,
  PULT_DESKTOP_BROWSER_STOP_CHANNEL,
  PULT_DESKTOP_BROWSER_STOP_FIND_IN_PAGE_CHANNEL,
  PULT_DESKTOP_BROWSER_LIST_IMPORT_SOURCES_CHANNEL,
  PULT_DESKTOP_BROWSER_IMPORT_COOKIES_CHANNEL,
  PULT_DESKTOP_BROWSER_OPEN_LOGIN_FORM_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_CANCEL_CODE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_CHANGED_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_ENTER_CODE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_FIND_IN_KEYCHAIN_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_REMOVE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_RETRY_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SET_ENABLED_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SET_PERSIST_SESSIONS_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_MANUALLY_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_ONCE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_STOP_OFFERING_CHANNEL,
  PULT_DESKTOP_BROWSER_SIGN_IN_FORM_CHANNEL,
  PULT_DESKTOP_BROWSER_OPEN_FULL_DISK_ACCESS_SETTINGS_CHANNEL,
  PULT_DESKTOP_BROWSER_EVALUATE_CHANNEL,
  PULT_DESKTOP_BROWSER_PAGE_MESSAGE_CHANNEL,
} from "./desktop-browser-ipc.js";
import {
  PULT_DESKTOP_CLOSE_NOTIFICATION_CHANNEL,
  PULT_DESKTOP_SHOW_ACTIONABLE_NOTIFICATION_CHANNEL,
  PULT_DESKTOP_SHOW_NOTIFICATION_CHANNEL,
  PULT_DESKTOP_APP_COMMAND_CHANNEL,
  PULT_DESKTOP_OPEN_WINDOW_FIND_CHANNEL,
  PULT_DESKTOP_RELOAD_WINDOW_CHANNEL,
  PULT_DESKTOP_SET_SPLIT_NAVIGATION_ENABLED_CHANNEL,
  PULT_DESKTOP_CLOSE_WINDOW_REQUEST_CHANNEL,
  PULT_DESKTOP_CLOSE_WINDOW_RESPONSE_CHANNEL,
  PULT_DESKTOP_FOCUS_WINDOW_CHANNEL,
  PULT_DESKTOP_SET_ATTENTION_THREADS_CHANNEL,
  PULT_DESKTOP_GET_WINDOW_STATE_CHANNEL,
  PULT_DESKTOP_OPEN_NEW_TAB_CHANNEL,
  PULT_DESKTOP_OPEN_DATA_DIRECTORY_CHANNEL,
  PULT_DESKTOP_OPEN_SERVER_DAEMON_LOGS_CHANNEL,
  PULT_DESKTOP_WINDOW_STATE_CHANGED_CHANNEL,
  PULT_DESKTOP_WRITE_CLIPBOARD_CHANNEL,
} from "./desktop-window-command-ipc.js";
import {
  getDesktopVersion,
  resolvePultDesktopPlatform,
} from "./desktop-platform.js";
import { STARTUP_ACTION_CHANNEL } from "./local-view.js";

function isDesktopNotificationResponse(
  value: unknown,
): value is DesktopNotificationResponse {
  if (typeof value !== "object" || value === null || !("kind" in value)) {
    return false;
  }
  if (value.kind === "click" || value.kind === "closed") return true;
  if (value.kind === "action") {
    return "index" in value && Number.isInteger(value.index);
  }
  return (
    value.kind === "reply" && "text" in value && typeof value.text === "string"
  );
}

function createInitialDesktopInfo(): PultDesktopInfo {
  return {
    downloadState: "idle",
    lastCheckedAt: null,
    latestVersion: null,
    pendingVersion: null,
    platform: resolvePultDesktopPlatform(process.platform),
    updateAvailable: false,
    updateDownloaded: false,
    version: getDesktopVersion(process.env.PULT_DESKTOP_VERSION),
  };
}

function createInitialDesktopWindowState(): PultDesktopWindowState {
  return {
    isFullScreen: false,
  };
}

const listeners = new Set<PultDesktopInfoChangeHandler>();
const updateProgressListeners = new Set<
  (progress: PultDesktopUpdateProgress) => void
>();
const appCommandListeners = new Set<PultDesktopAppCommandHandler>();
const windowStateListeners = new Set<PultDesktopWindowStateChangeHandler>();
let currentInfo = createInitialDesktopInfo();
let currentWindowState = createInitialDesktopWindowState();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener(currentInfo);
  }
}

function notifyWindowStateListeners(): void {
  for (const listener of windowStateListeners) {
    listener(currentWindowState);
  }
}

function applyDesktopInfoPayload(payload: unknown): PultDesktopInfo | null {
  const parsed = pultDesktopInfoSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }
  currentInfo = parsed.data;
  notifyListeners();
  return currentInfo;
}

function applyDesktopWindowStatePayload(
  payload: unknown,
): PultDesktopWindowState | null {
  const parsed = pultDesktopWindowStateSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }
  currentWindowState = parsed.data;
  notifyWindowStateListeners();
  return currentWindowState;
}

async function invokeDesktopInfo(channel: string): Promise<PultDesktopInfo> {
  try {
    const payload: unknown = await ipcRenderer.invoke(channel);
    return applyDesktopInfoPayload(payload) ?? currentInfo;
  } catch {
    return currentInfo;
  }
}

async function invokeDesktopWindowState(): Promise<PultDesktopWindowState> {
  const previous = currentWindowState;
  try {
    const payload: unknown = await ipcRenderer.invoke(
      PULT_DESKTOP_GET_WINDOW_STATE_CHANNEL,
    );
    if (previous !== currentWindowState) return currentWindowState;
    return applyDesktopWindowStatePayload(payload) ?? currentWindowState;
  } catch {
    return currentWindowState;
  }
}

const browserStateListeners = new Set<PultDesktopBrowserStateHandler>();
const browserStates = new Map<string, PultDesktopBrowserState>();
browserStateListeners.add((state) => {
  browserStates.delete(state.tabId);
  browserStates.set(state.tabId, state);
  if (browserStates.size > 100) {
    const oldest = browserStates.keys().next().value;
    if (oldest !== undefined) browserStates.delete(oldest);
  }
});
const browserControlListeners = new Set<
  (state: PultDesktopBrowserControlState) => void
>();
const browserRevealListeners = new Set<
  (request: PultDesktopBrowserRevealRequest) => void
>();
const browserOpenTabListeners = new Set<PultDesktopBrowserOpenTabHandler>();
const browserScopedOpenTabListeners =
  new Set<PultDesktopBrowserScopedOpenTabHandler>();
const browserFocusListeners = new Set<PultDesktopBrowserFocusHandler>();
const browserPageMessageListeners =
  new Set<PultDesktopBrowserPageMessageHandler>();
const browserSnapshotListeners = new Set<PultDesktopBrowserSnapshotHandler>();
const browserFindResultListeners =
  new Set<PultDesktopBrowserFindResultHandler>();
const browserLoginsListeners = new Set<
  (state: PultBrowserLoginsState) => void
>();
const browserSignInFormListeners = new Set<
  (request: { loginUrl: string }) => void
>();
const browserLoginFormListeners = new Set<
  (request: { loginUrl: string | null }) => void
>();
const closeWindowRequestListeners =
  new Set<PultDesktopCloseWindowRequestHandler>();
const openNewTabListeners = new Set<PultDesktopOpenNewTabHandler>();
const zoomListeners = new Set<PultDesktopZoomChangeHandler>();
let lastZoomFactor = webFrame.getZoomFactor();

function publishZoomFactor(factor: number): void {
  document.documentElement.style.setProperty("--pult-zoom", String(factor));
  ipcRenderer.send(PULT_DESKTOP_ZOOM_CHANGED_CHANNEL);
}

function notifyZoomChangeIfChanged(): void {
  const zoomFactor = webFrame.getZoomFactor();
  if (zoomFactor === lastZoomFactor) {
    return;
  }
  lastZoomFactor = zoomFactor;
  publishZoomFactor(zoomFactor);
  for (const listener of zoomListeners) {
    listener(zoomFactor);
  }
}

function addListener<T>(listeners: Set<T>, listener: T): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function forwardParsed<T>(
  channel: string,
  schema: z.ZodType<T>,
  listeners: Set<(value: T) => void>,
): void {
  ipcRenderer.on(channel, (_event, payload: unknown) => {
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      return;
    }
    for (const listener of listeners) {
      listener(parsed.data);
    }
  });
}

function browserViewBoundsAtWindowScale(
  bounds: PultDesktopBrowserViewBounds,
): PultDesktopBrowserViewBounds {
  const zoomFactor = webFrame.getZoomFactor();
  if (zoomFactor === 1) {
    return bounds;
  }
  const x = Math.round(bounds.x * zoomFactor);
  const y = Math.round(bounds.y * zoomFactor);
  return {
    x,
    y,
    width: Math.max(0, Math.round((bounds.x + bounds.width) * zoomFactor) - x),
    height: Math.max(
      0,
      Math.round((bounds.y + bounds.height) * zoomFactor) - y,
    ),
  };
}

const pultBrowserLoginsApi: PultDesktopBrowserLoginsApi = {
  async get() {
    return pultBrowserLoginsStateSchema.parse(
      await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL),
    );
  },
  async findInKeychain(loginUrl) {
    return pultBrowserLoginKeychainItemSchema
      .nullable()
      .parse(
        await ipcRenderer.invoke(
          PULT_DESKTOP_BROWSER_LOGINS_FIND_IN_KEYCHAIN_CHANNEL,
          { loginUrl },
        ),
      );
  },
  async save(input) {
    return pultBrowserLoginSaveResultSchema.parse(
      await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL, input),
    );
  },
  async signInOnce(input) {
    return pultBrowserSignInOnceResultSchema.parse(
      await ipcRenderer.invoke(
        PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_ONCE_CHANNEL,
        input,
      ),
    );
  },
  async stopOffering(loginUrl) {
    await ipcRenderer.invoke(
      PULT_DESKTOP_BROWSER_LOGINS_STOP_OFFERING_CHANNEL,
      { loginUrl },
    );
  },
  async setEnabled(id, enabled) {
    await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_LOGINS_SET_ENABLED_CHANNEL, {
      id,
      enabled,
    });
  },
  async remove(id) {
    await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_LOGINS_REMOVE_CHANNEL, {
      id,
    });
  },
  async retry(id) {
    return pultBrowserLoginCheckResultSchema.parse(
      await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_LOGINS_RETRY_CHANNEL, {
        id,
      }),
    );
  },
  async signInManually(id) {
    await ipcRenderer.invoke(
      PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_MANUALLY_CHANNEL,
      { id },
    );
  },
  async enterCode(requestId, code) {
    await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_LOGINS_ENTER_CODE_CHANNEL, {
      requestId,
      code,
    });
  },
  async cancelCode(requestId) {
    await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_LOGINS_CANCEL_CODE_CHANNEL, {
      requestId,
    });
  },
  async setPersistSessions(enabled) {
    await ipcRenderer.invoke(
      PULT_DESKTOP_BROWSER_LOGINS_SET_PERSIST_SESSIONS_CHANNEL,
      { enabled },
    );
  },
  onChanged(listener) {
    return addListener(browserLoginsListeners, listener);
  },
  onOpenForm(listener) {
    return addListener(browserLoginFormListeners, ({ loginUrl }) =>
      listener(loginUrl),
    );
  },
  onSignInForm(listener) {
    return addListener(browserSignInFormListeners, ({ loginUrl }) =>
      listener(loginUrl),
    );
  },
};

const pultBrowserApi: PultDesktopBrowserApi = {
  ...(process.platform === "darwin" ? { logins: pultBrowserLoginsApi } : {}),
  async getTarget() {
    return pultDesktopBrowserTargetSchema
      .nullable()
      .parse(await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_TARGET_CHANNEL));
  },
  async getControl(tabId) {
    return pultDesktopBrowserControlStateSchema.nullable().parse(
      await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_GET_CONTROL_CHANNEL, {
        tabId,
      }),
    );
  },
  releaseControl(tabId) {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_RELEASE_CONTROL_CHANNEL, { tabId });
  },
  onControl(listener) {
    return addListener(browserControlListeners, listener);
  },
  onReveal(listener) {
    return addListener(browserRevealListeners, listener);
  },
  async evaluate(request) {
    return pultDesktopBrowserEvaluateResultSchema.parse(
      await ipcRenderer.invoke(PULT_DESKTOP_BROWSER_EVALUATE_CHANNEL, request),
    );
  },
  onPageMessage(listener) {
    return addListener(browserPageMessageListeners, listener);
  },
  attach(request): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_ATTACH_CHANNEL, {
      ...request,
      bounds: browserViewBoundsAtWindowScale(request.bounds),
    });
  },
  detach(tabId): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_DETACH_CHANNEL, { tabId });
  },
  setThreadDiscarded(request): void {
    ipcRenderer.send(
      PULT_DESKTOP_BROWSER_SET_THREAD_DISCARDED_CHANNEL,
      request,
    );
  },
  async listThreadIdsWithTabs() {
    return z
      .array(z.string().min(1))
      .parse(
        await ipcRenderer.invoke(
          PULT_DESKTOP_BROWSER_LIST_THREADS_WITH_TABS_CHANNEL,
        ),
      );
  },
  navigate(request): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_NAVIGATE_CHANNEL, request);
  },
  goBack(tabId): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_GO_BACK_CHANNEL, { tabId });
  },
  goForward(tabId): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_GO_FORWARD_CHANNEL, { tabId });
  },
  reload(tabId): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_RELOAD_CHANNEL, { tabId });
  },
  setChromeFocus(tabId, focused): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_CHROME_FOCUS_CHANNEL, {
      tabId,
      focused,
    });
  },
  stop(tabId): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_STOP_CHANNEL, { tabId });
  },
  focus(tabId): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_FOCUS_CHANNEL, { tabId });
  },
  setBounds(request): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_SET_BOUNDS_CHANNEL, {
      ...request,
      bounds: browserViewBoundsAtWindowScale(request.bounds),
    });
  },
  setVisible(request): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_SET_VISIBLE_CHANNEL, request);
  },
  setVisibleWithoutFocus(request): void {
    ipcRenderer.send(
      PULT_DESKTOP_BROWSER_SET_VISIBLE_WITHOUT_FOCUS_CHANNEL,
      request,
    );
  },
  onState(listener): PultDesktopBrowserUnsubscribe {
    const unsubscribe = addListener(browserStateListeners, listener);
    for (const state of browserStates.values()) listener(state);
    return unsubscribe;
  },
  onOpenTab(listener): PultDesktopBrowserUnsubscribe {
    return addListener(browserOpenTabListeners, listener);
  },
  onScopedOpenTab(listener): PultDesktopBrowserUnsubscribe {
    return addListener(browserScopedOpenTabListeners, listener);
  },
  onFocus(listener): PultDesktopBrowserUnsubscribe {
    return addListener(browserFocusListeners, listener);
  },
  onSnapshot(listener): PultDesktopBrowserUnsubscribe {
    return addListener(browserSnapshotListeners, listener);
  },
  findInPage(request): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_FIND_IN_PAGE_CHANNEL, request);
  },
  stopFindInPage(request): void {
    ipcRenderer.send(PULT_DESKTOP_BROWSER_STOP_FIND_IN_PAGE_CHANNEL, request);
  },
  onFindResult(listener): PultDesktopBrowserUnsubscribe {
    return addListener(browserFindResultListeners, listener);
  },
  async listImportSources() {
    const payload: unknown = await ipcRenderer.invoke(
      PULT_DESKTOP_BROWSER_LIST_IMPORT_SOURCES_CHANNEL,
    );
    return z
      .object({ sources: z.array(desktopBrowserImportSourceSchema) })
      .parse(payload);
  },
  async importCookies(request) {
    const payload: unknown = await ipcRenderer.invoke(
      PULT_DESKTOP_BROWSER_IMPORT_COOKIES_CHANNEL,
      request,
    );
    return desktopBrowserImportOutcomeSchema.parse(payload);
  },
  openFullDiskAccessSettings() {
    ipcRenderer.send(
      PULT_DESKTOP_BROWSER_OPEN_FULL_DISK_ACCESS_SETTINGS_CHANNEL,
    );
  },
};

const pultDesktopApi: PultDesktopApi = {
  browser: pultBrowserApi,
  get lastCheckedAt() {
    return currentInfo.lastCheckedAt;
  },
  get latestVersion() {
    return currentInfo.latestVersion;
  },
  get pendingVersion() {
    return currentInfo.pendingVersion;
  },
  macosTrafficLightInset: MACOS_TRAFFIC_LIGHT_INSET_PX,
  macosTrafficLightTopInset: MACOS_TRAFFIC_LIGHT_TOP_INSET_PX,
  platform: resolvePultDesktopPlatform(process.platform),
  get serverDaemonLogsAvailable() {
    return currentInfo.serverDaemonLogsAvailable;
  },
  get updateAvailable() {
    return currentInfo.updateAvailable;
  },
  get updateDownloaded() {
    return currentInfo.updateDownloaded;
  },
  version: currentInfo.version,
  checkForUpdates() {
    return invokeDesktopInfo(PULT_DESKTOP_CHECK_FOR_UPDATES_CHANNEL);
  },
  getInfo() {
    return invokeDesktopInfo(PULT_DESKTOP_GET_INFO_CHANNEL);
  },
  setAttentionThreads(threads) {
    ipcRenderer.send(PULT_DESKTOP_SET_ATTENTION_THREADS_CHANNEL, threads);
  },
  notificationEventSounds: macEventSoundSchema.options,
  async showNotification(request) {
    const clicked: unknown = await ipcRenderer.invoke(
      PULT_DESKTOP_SHOW_NOTIFICATION_CHANNEL,
      request,
    );
    return clicked === true;
  },
  async showActionableNotification(request) {
    const response: unknown = await ipcRenderer.invoke(
      PULT_DESKTOP_SHOW_ACTIONABLE_NOTIFICATION_CHANNEL,
      request,
    );
    return isDesktopNotificationResponse(response)
      ? response
      : { kind: "closed" };
  },
  closeNotification(tag) {
    ipcRenderer.send(PULT_DESKTOP_CLOSE_NOTIFICATION_CHANNEL, tag);
  },
  focusWindow() {
    ipcRenderer.send(PULT_DESKTOP_FOCUS_WINDOW_CHANNEL);
  },
  getWindowState() {
    return invokeDesktopWindowState();
  },
  async installUpdate(version, language) {
    const result: unknown = await ipcRenderer.invoke(
      PULT_DESKTOP_INSTALL_UPDATE_CHANNEL,
      version,
      language,
    );
    if (result === "started" || result === "cancelled") return result;
    throw new Error("Unexpected update response.");
  },
  async getUpdateProgress() {
    const parsed = pultDesktopUpdateProgressSchema.safeParse(
      await ipcRenderer.invoke(PULT_DESKTOP_GET_UPDATE_PROGRESS_CHANNEL),
    );
    return parsed.success ? parsed.data : null;
  },
  onUpdateProgress(listener): PultDesktopInfoUnsubscribe {
    return addListener(updateProgressListeners, listener);
  },
  onChange(listener: PultDesktopInfoChangeHandler): PultDesktopInfoUnsubscribe {
    return addListener(listeners, listener);
  },
  onWindowStateChange(
    listener: PultDesktopWindowStateChangeHandler,
  ): PultDesktopInfoUnsubscribe {
    return addListener(windowStateListeners, listener);
  },
  onZoomChange(listener): PultDesktopInfoUnsubscribe {
    return addListener(zoomListeners, listener);
  },
  zoom(command): void {
    ipcRenderer.send(PULT_DESKTOP_ZOOM_COMMAND_CHANNEL, command);
  },
  onOpenNewTab(listener): PultDesktopInfoUnsubscribe {
    return addListener(openNewTabListeners, listener);
  },
  onAppCommand(listener): PultDesktopInfoUnsubscribe {
    return addListener(appCommandListeners, listener);
  },
  onCloseWindowRequest(listener): PultDesktopInfoUnsubscribe {
    return addListener(closeWindowRequestListeners, listener);
  },
  openWindowFind(request): void {
    ipcRenderer.send(PULT_DESKTOP_OPEN_WINDOW_FIND_CHANNEL, {
      topOffset: Math.round(request.topOffset * webFrame.getZoomFactor()),
    } satisfies PultDesktopWindowFindRequest);
  },
  async openDataDirectory(): Promise<void> {
    await ipcRenderer.invoke(PULT_DESKTOP_OPEN_DATA_DIRECTORY_CHANNEL);
  },
  async openApplicationUrl(url: string): Promise<void> {
    await ipcRenderer.invoke(PULT_DESKTOP_OPEN_APPLICATION_URL_CHANNEL, url);
  },
  openExternalUrl(url: string): void {
    ipcRenderer.send(PULT_DESKTOP_OPEN_EXTERNAL_URL_CHANNEL, url);
  },
  async openServerDaemonLogs(): Promise<void> {
    await ipcRenderer.invoke(PULT_DESKTOP_OPEN_SERVER_DAEMON_LOGS_CHANNEL);
  },
  reloadWindow(): void {
    ipcRenderer.send(PULT_DESKTOP_RELOAD_WINDOW_CHANNEL);
  },
  setSplitNavigationEnabled(
    enabled: boolean,
    directionalCommands?: readonly AppCommandId[],
  ): void {
    ipcRenderer.send(
      PULT_DESKTOP_SET_SPLIT_NAVIGATION_ENABLED_CHANNEL,
      enabled,
      directionalCommands,
    );
  },
  setTheme(theme: PultDesktopTheme): void {
    ipcRenderer.send(PULT_DESKTOP_SET_THEME_CHANNEL, theme);
  },
  async writeClipboard(content: PultDesktopClipboardContent): Promise<void> {
    await ipcRenderer.invoke(PULT_DESKTOP_WRITE_CLIPBOARD_CHANNEL, content);
  },
};

ipcRenderer.on(
  PULT_DESKTOP_INFO_CHANGED_CHANNEL,
  (_event, payload: unknown) => {
    applyDesktopInfoPayload(payload);
  },
);

ipcRenderer.on(
  PULT_DESKTOP_UPDATE_PROGRESS_CHANNEL,
  (_event, payload: unknown) => {
    const parsed = pultDesktopUpdateProgressSchema.safeParse(payload);
    if (!parsed.success) return;
    for (const listener of updateProgressListeners) listener(parsed.data);
  },
);

ipcRenderer.on(
  PULT_DESKTOP_WINDOW_STATE_CHANGED_CHANNEL,
  (_event, payload: unknown) => {
    applyDesktopWindowStatePayload(payload);
  },
);

ipcRenderer.on(PULT_DESKTOP_OPEN_NEW_TAB_CHANNEL, () => {
  for (const listener of openNewTabListeners) {
    listener();
  }
});

forwardParsed(
  PULT_DESKTOP_APP_COMMAND_CHANNEL,
  appCommandIdSchema,
  appCommandListeners,
);

ipcRenderer.on(PULT_DESKTOP_CLOSE_WINDOW_REQUEST_CHANNEL, () => {
  let handled = false;
  for (const listener of closeWindowRequestListeners) {
    handled = listener() || handled;
  }
  ipcRenderer.send(PULT_DESKTOP_CLOSE_WINDOW_RESPONSE_CHANNEL, {
    handled,
    language: document.documentElement.lang === "ru" ? "ru" : "en",
  });
});

forwardParsed(
  PULT_DESKTOP_BROWSER_LOGINS_CHANGED_CHANNEL,
  pultBrowserLoginsStateSchema,
  browserLoginsListeners,
);

forwardParsed(
  PULT_DESKTOP_BROWSER_OPEN_LOGIN_FORM_CHANNEL,
  z.object({ loginUrl: z.string().nullable() }).strict(),
  browserLoginFormListeners,
);

forwardParsed(
  PULT_DESKTOP_BROWSER_SIGN_IN_FORM_CHANNEL,
  z.object({ loginUrl: z.string() }).strict(),
  browserSignInFormListeners,
);

forwardParsed(
  PULT_DESKTOP_BROWSER_STATE_CHANNEL,
  pultDesktopBrowserStateSchema,
  browserStateListeners,
);

forwardParsed(
  PULT_DESKTOP_BROWSER_CONTROL_CHANNEL,
  pultDesktopBrowserControlStateSchema,
  browserControlListeners,
);

forwardParsed(
  PULT_DESKTOP_BROWSER_REVEAL_CHANNEL,
  pultDesktopBrowserRevealRequestSchema,
  browserRevealListeners,
);

ipcRenderer.on(
  PULT_DESKTOP_BROWSER_FOCUSED_CHANNEL,
  (_event, payload: unknown) => {
    const parsed = pultDesktopBrowserTabRefSchema.safeParse(payload);
    if (!parsed.success) {
      return;
    }
    for (const listener of browserFocusListeners) {
      listener(parsed.data.tabId);
    }
  },
);

forwardParsed(
  PULT_DESKTOP_BROWSER_OPEN_TAB_CHANNEL,
  pultDesktopBrowserOpenTabRequestSchema,
  browserOpenTabListeners,
);

forwardParsed(
  PULT_DESKTOP_BROWSER_SCOPED_OPEN_TAB_CHANNEL,
  pultDesktopBrowserScopedOpenTabRequestSchema,
  browserScopedOpenTabListeners,
);

forwardParsed(
  PULT_DESKTOP_BROWSER_SNAPSHOT_CHANNEL,
  pultDesktopBrowserSnapshotSchema,
  browserSnapshotListeners,
);

forwardParsed(
  PULT_DESKTOP_BROWSER_PAGE_MESSAGE_CHANNEL,
  pultDesktopBrowserPageMessageSchema,
  browserPageMessageListeners,
);

forwardParsed(
  PULT_DESKTOP_BROWSER_FIND_RESULT_CHANNEL,
  pultDesktopBrowserFindResultSchema,
  browserFindResultListeners,
);

if (typeof window !== "undefined" && typeof document !== "undefined") {
  window.addEventListener("resize", notifyZoomChangeIfChanged);
  window.addEventListener("DOMContentLoaded", () => {
    publishZoomFactor(webFrame.getZoomFactor());
    for (const button of document.querySelectorAll<HTMLElement>(
      "[data-startup-action]",
    )) {
      button.addEventListener("click", () => {
        ipcRenderer.send(STARTUP_ACTION_CHANNEL, button.dataset.startupAction);
      });
    }
  });
}

void invokeDesktopInfo(PULT_DESKTOP_GET_INFO_CHANNEL);
void invokeDesktopWindowState();

contextBridge.exposeInMainWorld("pultDesktop", pultDesktopApi);
