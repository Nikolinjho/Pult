import { registerDesktopUpdateIpc } from "./desktop-update.js";
import { resolvePultAppRuntimeState } from "../../../packages/pult-app/src/launcher.js";
import { pathToFileURL } from "node:url";
import { hostToolchain } from "@pult/process-utils";
import { openApplicationUrl } from "./application-url.js";
import { createDesktopLogger } from "./desktop-logger.js";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { arch, homedir, release, type as osType } from "node:os";
import { join, resolve } from "node:path";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  net,
  session,
  shell,
  webContents as electronWebContents,
  type Event,
  type IpcMainInvokeEvent,
  type WebContents,
} from "electron";
import {
  APP_SURFACE_DESKTOP,
  APP_SURFACE_ENV_NAME,
} from "@pult/config/app-surface";
import { resolveProdDataDir } from "@pult/config/runtime";
import {
  appCommandIdSchema,
  type AppCommandId,
  type AppKeybindings,
} from "@pult/domain";
import {
  pultDesktopBrowserImportCookiesRequestSchema,
  type PultBrowserLoginsState,
  pultDesktopThemeSchema,
  type PultDesktopInfo,
  type PultDesktopUpdateProgress,
  type PultDesktopWindowState,
} from "@pult/desktop-contract";
import {
  serverMessageLenientSchema,
  type ClientMessage,
} from "@pult/server-contract";
import { z } from "zod";
import { registerDesktopClipboardIpc } from "./desktop-clipboard.js";
import { registerDesktopNotificationIpc } from "./desktop-notifications.js";
import { registerDesktopAttentionIpc } from "./desktop-attention.js";
import {
  createDesktopQuitConfirmation,
  QUIT_DETAILS_TIMEOUT_MS,
} from "./desktop-quit-confirmation.js";
import { createDesktopWindowClose } from "./desktop-window-close.js";
import { registerDesktopWindowFocusIpc } from "./desktop-window-focus.js";
import {
  assertPathExists,
  resolveDesktopBridgePath,
  resolveDesktopIconPath,
  type DesktopPathContext,
} from "./app-paths.js";
import {
  resolvePultAppProcessRuntime,
  type PultAppProcess,
  type PultAppProcessExit,
  startPultAppProcess,
} from "./pult-process.js";
import {
  createLocalViewUrl,
  STARTUP_ACTION_CHANNEL,
  startupActionIdSchema,
  type StartupAction,
  type StartupActionId,
} from "./local-view.js";
import { installApplicationMenu } from "./menu.js";
import {
  DEFAULT_APPLICATION_MENU_ACCELERATORS,
  resolveApplicationMenuAccelerators,
} from "./desktop-menu-shortcuts.js";
import {
  clearOwnedRuntimePidFile,
  reapStaleOwnedRuntime,
  writeOwnedRuntimePidFile,
} from "./owned-runtime-supervisor.js";
import {
  probePultServer,
  waitForCompatibleServer,
  type ServerProbeResult,
} from "./server-probe.js";
import { registerDesktopShutdownSignalHandlers } from "./desktop-shutdown.js";
import {
  registerDesktopWindowRequests,
  type DesktopWindowRequests,
} from "./desktop-window-requests.js";
import {
  createDesktopWindowFactory,
  type DesktopBrowserWindow,
  type DesktopBrowserWindowCreator,
  type DesktopWindowFactory,
} from "./desktop-window-factory.js";
import {
  hasLinuxWindowArgument,
  LINUX_FRAMELESS_WINDOW_ARGUMENT,
  LINUX_TRANSPARENT_WINDOW_ARGUMENT,
} from "./desktop-linux-window-options.js";
import {
  createDesktopAboutDialogOptions,
  createDesktopAboutPanelOptions,
  type DesktopAboutFacts,
} from "./desktop-about-panel.js";
import { registerDesktopContextMenu } from "./desktop-context-menu.js";
import {
  getDesktopVersion,
  resolvePultDesktopPlatform,
} from "./desktop-platform.js";
import {
  createPultDesktopEnvironment,
  PULT_DESKTOP_APP_ID,
  PULT_DESKTOP_NAME,
} from "./pult-runtime.js";
import {
  PULT_DESKTOP_GET_INFO_CHANNEL,
  PULT_DESKTOP_INFO_CHANGED_CHANNEL,
  PULT_DESKTOP_OPEN_EXTERNAL_URL_CHANNEL,
  PULT_DESKTOP_OPEN_APPLICATION_URL_CHANNEL,
  PULT_DESKTOP_SET_THEME_CHANNEL,
  PULT_DESKTOP_ZOOM_COMMAND_CHANNEL,
  PULT_DESKTOP_UPDATE_PROGRESS_CHANNEL,
} from "./desktop-update-ipc.js";
import {
  PULT_DESKTOP_APP_COMMAND_CHANNEL,
  PULT_DESKTOP_OPEN_WINDOW_FIND_CHANNEL,
  PULT_DESKTOP_RELOAD_WINDOW_CHANNEL,
  PULT_DESKTOP_SET_SPLIT_NAVIGATION_ENABLED_CHANNEL,
  PULT_DESKTOP_CLOSE_WINDOW_REQUEST_CHANNEL,
  PULT_DESKTOP_CLOSE_WINDOW_RESPONSE_CHANNEL,
  PULT_DESKTOP_GET_WINDOW_STATE_CHANNEL,
  PULT_DESKTOP_OPEN_NEW_TAB_CHANNEL,
  PULT_DESKTOP_OPEN_DATA_DIRECTORY_CHANNEL,
  PULT_DESKTOP_OPEN_SERVER_DAEMON_LOGS_CHANNEL,
  PULT_DESKTOP_WINDOW_STATE_CHANGED_CHANNEL,
} from "./desktop-window-command-ipc.js";
import {
  createDesktopBrowserViewManager,
  PULT_BROWSER_PARTITION,
  type DesktopBrowserViewManager,
} from "./desktop-browser-view.js";
import { resolveDesktopBrowserAppCommand } from "./desktop-browser-shortcuts.js";
import { registerDesktopBrowserIpc } from "./desktop-browser-main-ipc.js";
import { resolveDesktopExternalUrl } from "./desktop-external-url.js";
import {
  createDesktopFindViewManager,
  type DesktopFindViewManager,
} from "./desktop-find-view.js";
import { createKeychainItems } from "./browser-logins/keychain-items.js";
import { createKeychainStore } from "./browser-logins/keychain.js";
import {
  createLoginService,
  type LoginService,
  type SignInForm,
} from "./browser-logins/login-service.js";
import { registerBrowserLoginsIpc } from "./browser-logins/login-ipc.js";
import { createLoginNotifications } from "./browser-logins/login-notifications.js";
import {
  createLoginSettings,
  type LoginSettings,
} from "./browser-logins/login-settings.js";
import {
  createLoginStore,
  type LoginStore,
} from "./browser-logins/login-store.js";
import {
  isOpeningSignInWindow,
  openSignInWindow,
} from "./browser-logins/sign-in-window.js";
import {
  createSessionCookieStore,
  settleWithin,
  type SessionCookieStore,
} from "./browser-logins/session-cookies.js";
import { createBrowserImportService } from "./browser-import/browser-import.js";
import { readMacAppIcon } from "./browser-import/mac-app-icon.js";
import {
  createDesktopBrowserBroker,
  type DesktopBrowserBroker,
} from "./desktop-browser-broker.js";
import { createDesktopBrowserBrokerClient } from "./desktop-browser-broker-client.js";
import {
  pultDesktopBrowserTabRefSchema,
  pultDesktopZoomCommandSchema,
  pultDesktopWindowFindRequestSchema,
  type PultDesktopZoomCommand,
} from "@pult/desktop-contract";
import { nextZoomFactor } from "./desktop-zoom.js";
import {
  PULT_DESKTOP_BROWSER_TARGET_CHANNEL,
  PULT_DESKTOP_BROWSER_GET_CONTROL_CHANNEL,
  PULT_DESKTOP_BROWSER_RELEASE_CONTROL_CHANNEL,
  PULT_DESKTOP_BROWSER_LIST_IMPORT_SOURCES_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_CHANGED_CHANNEL,
  PULT_DESKTOP_BROWSER_SIGN_IN_FORM_CHANNEL,
  PULT_DESKTOP_BROWSER_OPEN_TAB_CHANNEL,
  PULT_DESKTOP_BROWSER_IMPORT_COOKIES_CHANNEL,
  PULT_DESKTOP_BROWSER_OPEN_FULL_DISK_ACCESS_SETTINGS_CHANNEL,
} from "./desktop-browser-ipc.js";
import { parseDesktopSystemConfig } from "./desktop-system-config.js";
import {
  STARTUP_RELOAD_KEYBINDINGS,
  resolveDesktopReloadShortcut,
} from "./desktop-reload-shortcut.js";
import {
  type RendererCrashRecovery,
  watchRendererCrashes,
} from "./desktop-renderer-recovery.js";
import {
  createLogTailer,
  createLogLineBuffer,
  createLogViewerViewUrl,
  LOG_VIEWER_IPC_BATCH_INTERVAL_MS,
  LOG_VIEWER_IPC_BATCH_LINE_LIMIT,
  type LogLineBuffer,
  type LogTailer,
} from "./log-viewer.js";
import {
  LOG_VIEWER_APPEND_CHANNEL,
  LOG_VIEWER_COPY_CHANNEL,
  LOG_VIEWER_OPEN_LOGS_FOLDER_CHANNEL,
  LOG_VIEWER_SNAPSHOT_CHANNEL,
  LOG_VIEWER_VISIBLE_LINE_LIMIT,
  type LogViewerLine,
  type LogViewerCopyRequest,
  type LogViewerOpenLogsFolderResult,
} from "./log-viewer-contract.js";
import {
  ATTACH_PROBE_TIMEOUT_MS,
  PROCESS_LOG_LINE_LIMIT,
  STARTUP_POLL_INTERVAL_MS,
  STARTUP_TIMEOUT_MS,
  type RuntimeOwnership,
  type WindowStateKey,
} from "./types.js";
const pultDesktopEnvironment = createPultDesktopEnvironment({
  env: process.env,
  homeDir: homedir(),
});
Object.assign(process.env, pultDesktopEnvironment.env);

const OWNED_RUNTIME_STOP_TIMEOUT_MS = 6_000;
const OWNED_RUNTIME_KILL_TIMEOUT_MS = 1_000;
const SESSION_RESTORE_TIMEOUT_MS = 10_000;
const SESSION_FLUSH_TIMEOUT_MS = 3_000;
interface DesktopRuntime {
  pultProcess: PultAppProcess | null;
  ownership: RuntimeOwnership;
  serverUrl: string;
  userDataPath: string | null;
}

interface LoadStartupErrorArgs {
  actions: StartupAction[];
  details: string;
  logs: string;
  title: string;
}

interface StartupErrorPage {
  actions: StartupActionId[];
  url: string;
}

interface LoadWindowUrlArgs {
  url: string;
}

interface CreateApplicationWindowArgs {
  initialUrl: string | null;
  stateKey: WindowStateKey | null;
}

interface StartOwnedRuntimeArgs {
  bridgePath: string;
  serverUrl: string;
  userDataPath: string;
}

interface OwnedRuntime {
  pultProcess: PultAppProcess;
  runtime: DesktopRuntime;
}

interface SendLogViewerSnapshotArgs {
  browserWindow: BrowserWindow;
  lines: LogViewerLine[];
  logDir: string;
}

interface LoadLogViewerWindowArgs {
  logDir: string;
  preloadPath: string;
}

type StartupRaceResult =
  | ProcessExitedStartupRaceResult
  | ServerProbeStartupRaceResult;

interface ProcessExitedStartupRaceResult {
  exit: PultAppProcessExit;
  kind: "process-exited";
}

interface ServerProbeStartupRaceResult {
  kind: "server-probe";
  result: ServerProbeResult;
}

interface ResolveDataDirFromEnvArgs {
  env: NodeJS.ProcessEnv;
  homeDir: string;
}

interface ResolveDesktopWindowUrlArgs {
  env: NodeJS.ProcessEnv;
  serverUrl: string;
}

interface SystemConfigRequestArgs {
  fetchImpl: typeof fetch;
  serverUrl: string;
}

interface SystemConfigSync {
  stop(): void;
}

const logViewerCopyRequestSchema = z
  .object({
    text: z.string(),
  })
  .strict();

const BROWSER_SETTINGS_PATH = "/settings/browser";
const INTERFACE_LANGUAGE_TIMEOUT_MS = 2_000;
const runningThreadsResponseSchema = z.array(z.object({ id: z.string() }));
const interfaceLanguageResponseSchema = z.object({
  preferences: z.object({
    "appearance.language": z.object({ value: z.enum(["en", "ru"]) }),
  }),
});

let desktopWindowFactory: DesktopWindowFactory | null = null;
let desktopWindowRequests: DesktopWindowRequests | null = null;
let desktopBrowserViewManager: DesktopBrowserViewManager | null = null;
let desktopFindViewManager: DesktopFindViewManager | null = null;
let desktopBrowserBroker: DesktopBrowserBroker | null = null;
let desktopBrowserBrokerClient: ReturnType<
  typeof createDesktopBrowserBrokerClient
> | null = null;
let sessionCookieStore: SessionCookieStore | null = null;
let loginService: LoginService | null = null;
let browserLoginStore: LoginStore | null = null;
let browserLoginSettings: LoginSettings | null = null;
let savingBrowserSessions = false;
let currentAppKeybindings: AppKeybindings = STARTUP_RELOAD_KEYBINDINGS;
let currentApplicationMenuAccelerators = DEFAULT_APPLICATION_MENU_ACCELERATORS;
let currentRuntime: DesktopRuntime | null = null;
let currentWindowUrl: string | null = null;
let logViewerLineBuffer: LogLineBuffer | null = null;
let logViewerPreloadPath: string | null = null;
let logViewerTailer: LogTailer | null = null;
let logViewerWindow: BrowserWindow | null = null;
let systemConfigSync: SystemConfigSync | null = null;
let systemConfigRefreshToken = 0;
const applicationWindowWebContentsIds = new Set<number>();
const windowCrashRecoveries = new Map<number, RendererCrashRecovery>();
const splitNavigationEnabledWebContentsIds = new Set<number>();
const splitNavigationCommandsByWebContentsId = new Map<
  number,
  readonly AppCommandId[]
>();
let pultAppLoaded = false;
let startupErrorPage: StartupErrorPage | null = null;
let startupActionPending = false;
let stoppingForQuit = false;
let quitting = false;
let desktopRuntimeArgs: InitializeRuntimeArgs | null = null;

function resolveDesktopWindowUrl(args: ResolveDesktopWindowUrlArgs): string {
  const rawAppUrl = app.isPackaged
    ? undefined
    : args.env.PULT_DESKTOP_APP_URL?.trim();
  if (rawAppUrl === undefined || rawAppUrl.length === 0) {
    return args.serverUrl;
  }
  let parsedAppUrl: URL;
  try {
    parsedAppUrl = new URL(rawAppUrl);
  } catch {
    throw new Error("PULT_DESKTOP_APP_URL must be a valid URL");
  }
  if (parsedAppUrl.protocol !== "http:" && parsedAppUrl.protocol !== "https:") {
    throw new Error("PULT_DESKTOP_APP_URL must be an http(s) URL");
  }
  if (!["localhost", "127.0.0.1", "[::1]"].includes(parsedAppUrl.hostname)) {
    throw new Error("The Pult renderer must be served over loopback");
  }
  return rawAppUrl;
}

function readDesktopAboutFacts(applicationName: string): DesktopAboutFacts {
  return {
    applicationName,
    buildDate: process.env.PULT_DESKTOP_BUILD_DATE ?? "",
    channel: "latest",
    commit: process.env.PULT_DESKTOP_COMMIT ?? "",
    electronVersion: process.versions.electron,
    osArch: arch(),
    osRelease: release(),
    osType: osType(),
    platform: process.platform,
    pluginSdkVersion: process.env.PULT_DESKTOP_PLUGIN_SDK_VERSION ?? "",
    version: getDesktopVersion(process.env.PULT_DESKTOP_VERSION),
  };
}

function installAboutPanel(applicationName: string): void {
  app.setAboutPanelOptions(
    createDesktopAboutPanelOptions(readDesktopAboutFacts(applicationName)),
  );
}

async function showAboutDialog(): Promise<void> {
  const { copyButtonId, ...messageBoxOptions } =
    createDesktopAboutDialogOptions(
      readDesktopAboutFacts(app.getName()),
      Date.now(),
    );
  const parentWindow = getFocusedApplicationWindow();
  const result =
    parentWindow === null
      ? await dialog.showMessageBox(messageBoxOptions)
      : await dialog.showMessageBox(parentWindow, messageBoxOptions);
  if (result.response === copyButtonId) {
    await clipboard.writeText(messageBoxOptions.detail);
  }
}

function getCurrentDesktopInfo(): PultDesktopInfo {
  return {
    lastCheckedAt: null,
    latestVersion: null,
    pendingVersion: null,
    platform: resolvePultDesktopPlatform(process.platform),
    serverDaemonLogsAvailable: true,
    updateAvailable: false,
    updateDownloaded: false,
    version: getDesktopVersion(process.env.PULT_DESKTOP_VERSION),
  };
}

function resolveApplicationWindow(
  webContents: WebContents,
): BrowserWindow | null {
  return BrowserWindow.fromWebContents(webContents);
}

function zoomWebContents(
  target: WebContents | null | undefined,
  command: PultDesktopZoomCommand,
): void {
  if (!target) {
    return;
  }
  if (desktopWindowFactory?.zoom(target.id, command)) return;
  target.setZoomFactor(nextZoomFactor(target.getZoomFactor(), command));
}

function sendToApplicationRenderer(
  browserWindow: BrowserWindow,
  channel: string,
  payload: unknown,
): void {
  if (!browserWindow.webContents.isDestroyed()) {
    browserWindow.webContents.send(channel, payload);
  }
}

function registerApplicationRendererReloadShortcut(
  webContents: WebContents,
): void {
  webContents.on("before-input-event", (event, input) => {
    const shortcut = resolveDesktopReloadShortcut(
      input,
      currentAppKeybindings,
      process.platform,
    );
    if (shortcut === null) {
      return;
    }
    event.preventDefault();
    const browserWindow = resolveApplicationWindow(webContents);
    if (browserWindow !== null) {
      reloadFocusedSurface(browserWindow, shortcut === "force-reload");
    }
  });
}

function reloadFocusedSurface(
  browserWindow: BrowserWindow,
  ignoreCache: boolean,
): void {
  if (desktopBrowserViewManager?.reloadFocusedTab(browserWindow, ignoreCache)) {
    return;
  }
  reloadApplicationWindow(browserWindow, ignoreCache);
}

function reloadApplicationWindow(
  browserWindow: BrowserWindow,
  ignoreCache: boolean,
): void {
  desktopBrowserViewManager?.prepareWindowReload(browserWindow);
  if (
    windowCrashRecoveries.get(browserWindow.webContents.id)?.restoreCrashPage()
  ) {
    return;
  }
  if (ignoreCache) {
    browserWindow.webContents.reloadIgnoringCache();
  } else {
    browserWindow.webContents.reload();
  }
}

function sendDesktopInfoChanged(): void {
  const info = getCurrentDesktopInfo();
  for (const browserWindow of BrowserWindow.getAllWindows()) {
    if (applicationWindowWebContentsIds.has(browserWindow.webContents.id)) {
      sendToApplicationRenderer(
        browserWindow,
        PULT_DESKTOP_INFO_CHANGED_CHANNEL,
        info,
      );
    } else {
      browserWindow.webContents.send(PULT_DESKTOP_INFO_CHANGED_CHANNEL, info);
    }
  }
}

function sendBrowserLoginsChanged(state: PultBrowserLoginsState): void {
  for (const browserWindow of BrowserWindow.getAllWindows()) {
    if (applicationWindowWebContentsIds.has(browserWindow.webContents.id))
      sendToApplicationRenderer(
        browserWindow,
        PULT_DESKTOP_BROWSER_LOGINS_CHANGED_CHANNEL,
        state,
      );
  }
}

function sendBrowserSignInForm({
  hostWebContentsId,
  loginUrl,
}: SignInForm): void {
  const browserWindow = BrowserWindow.getAllWindows().find(
    (candidate) => candidate.webContents.id === hostWebContentsId,
  );
  if (
    browserWindow !== undefined &&
    applicationWindowWebContentsIds.has(hostWebContentsId)
  )
    sendToApplicationRenderer(
      browserWindow,
      PULT_DESKTOP_BROWSER_SIGN_IN_FORM_CHANNEL,
      { loginUrl },
    );
}

function sendDesktopUpdateProgress(progress: PultDesktopUpdateProgress): void {
  for (const browserWindow of BrowserWindow.getAllWindows()) {
    if (!applicationWindowWebContentsIds.has(browserWindow.webContents.id))
      continue;
    sendToApplicationRenderer(
      browserWindow,
      PULT_DESKTOP_UPDATE_PROGRESS_CHANNEL,
      progress,
    );
    browserWindow.setProgressBar(
      progress.phase === "downloading"
        ? progress.receivedBytes / progress.totalBytes
        : -1,
    );
  }
}

function getDesktopWindowState(
  browserWindow: BrowserWindow | null,
): PultDesktopWindowState {
  return {
    isFullScreen: browserWindow?.isFullScreen() ?? false,
    isFocused: browserWindow?.isFocused() ?? false,
  };
}

function getSenderDesktopWindowState(
  event: IpcMainInvokeEvent,
): PultDesktopWindowState {
  return getDesktopWindowState(resolveApplicationWindow(event.sender));
}

const desktopLogger = createDesktopLogger({ logDir: formatLogDirectory() });

function resolveDataDirFromEnv(args: ResolveDataDirFromEnvArgs): string {
  const rawDataDir = args.env.PULT_DATA_DIR?.trim();
  if (rawDataDir === undefined || rawDataDir.length === 0) {
    return resolveProdDataDir({ homeDir: args.homeDir });
  }
  if (rawDataDir === "~") {
    return args.homeDir;
  }
  if (rawDataDir.startsWith("~/")) {
    return resolve(args.homeDir, rawDataDir.slice(2));
  }
  return resolve(rawDataDir);
}

function formatLogDirectory(): string {
  return join(
    resolveDataDirFromEnv({
      env: process.env,
      homeDir: homedir(),
    }),
    "logs",
  );
}

function formatExitResult(result: PultAppProcessExit): string {
  if (result.code !== null) {
    return `exit code ${result.code}`;
  }
  return result.signal === null
    ? "without an exit code"
    : `signal ${result.signal}`;
}

function createDesktopPathContext(): DesktopPathContext {
  return {
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
  };
}

const desktopWindowClose = createDesktopWindowClose({
  requestRenderer(browserWindow) {
    sendToApplicationRenderer(
      browserWindow,
      PULT_DESKTOP_CLOSE_WINDOW_REQUEST_CHANNEL,
      null,
    );
  },
});

function closeFocusedDetachedDevTools(): void {
  for (const browserWindow of BrowserWindow.getAllWindows()) {
    if (browserWindow.webContents.isDevToolsFocused()) {
      browserWindow.webContents.closeDevTools();
      return;
    }
  }
}

function getFocusedApplicationWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow();
  if (
    focused !== null &&
    !focused.isDestroyed() &&
    applicationWindowWebContentsIds.has(focused.webContents.id)
  ) {
    return focused;
  }
  for (const browserWindow of BrowserWindow.getAllWindows()) {
    if (
      !browserWindow.isDestroyed() &&
      applicationWindowWebContentsIds.has(browserWindow.webContents.id)
    ) {
      return browserWindow;
    }
  }
  return null;
}

function showWindow(browserWindow: BrowserWindow): void {
  if (browserWindow.isMinimized()) browserWindow.restore();
  browserWindow.show();
  browserWindow.focus();
}

async function readInterfaceLanguage(serverUrl: string): Promise<"en" | "ru"> {
  const response = await fetch(new URL("/api/v1/preferences/ui", serverUrl), {
    signal: AbortSignal.timeout(INTERFACE_LANGUAGE_TIMEOUT_MS),
  });
  const { preferences } = interfaceLanguageResponseSchema.parse(
    await response.json(),
  );
  return preferences["appearance.language"].value;
}

async function countRunningThreads(serverUrl: string): Promise<number> {
  const response = await fetch(new URL("/api/v1/threads/running", serverUrl), {
    signal: AbortSignal.timeout(QUIT_DETAILS_TIMEOUT_MS),
  });
  return runningThreadsResponseSchema.parse(await response.json()).length;
}

function requireRuntimeServerUrl(): string {
  if (currentRuntime === null)
    throw new Error("The Pult server is not running");
  return currentRuntime.serverUrl;
}

const desktopQuitConfirmation = createDesktopQuitConfirmation({
  countRunningThreads: async () =>
    countRunningThreads(requireRuntimeServerUrl()),
  async openParentWindow() {
    if (getFocusedApplicationWindow() === null) {
      await createApplicationWindow({
        initialUrl: currentWindowUrl,
        stateKey: null,
      });
    }
    const browserWindow = getFocusedApplicationWindow();
    if (browserWindow !== null) showWindow(browserWindow);
    return browserWindow;
  },
  getRuntime: () =>
    currentRuntime?.ownership === "attached" ? "attached" : "owned",
  quit() {
    app.quit();
  },
  readLanguage: async () => readInterfaceLanguage(requireRuntimeServerUrl()),
});

function openApplicationWindow(): void {
  const browserWindow = getFocusedApplicationWindow();
  if (browserWindow !== null) {
    showWindow(browserWindow);
    return;
  }
  void createApplicationWindow({
    initialUrl: currentWindowUrl,
    stateKey: null,
  });
}

function openBrowserLoginSettings(): void {
  const browserWindow = getFocusedApplicationWindow();
  if (browserWindow !== null) {
    showWindow(browserWindow);
    sendToApplicationRenderer(
      browserWindow,
      PULT_DESKTOP_BROWSER_OPEN_TAB_CHANNEL,
      { url: BROWSER_SETTINGS_PATH },
    );
    return;
  }
  void createApplicationWindow({
    initialUrl:
      pultAppLoaded && currentWindowUrl !== null
        ? new URL(BROWSER_SETTINGS_PATH, currentWindowUrl).toString()
        : currentWindowUrl,
    stateKey: null,
  });
}

function refreshApplicationMenu(): void {
  installApplicationMenu({
    accelerators: currentApplicationMenuAccelerators,
    isMac: process.platform === "darwin",
    createNewWindow() {
      desktopWindowRequests?.openNewWindow();
    },
    openAbout() {
      void showAboutDialog();
    },
    openNewTab() {
      const browserWindow = getFocusedApplicationWindow();
      if (browserWindow !== null) {
        sendToApplicationRenderer(
          browserWindow,
          PULT_DESKTOP_OPEN_NEW_TAB_CHANNEL,
          null,
        );
        sendToApplicationRenderer(
          browserWindow,
          PULT_DESKTOP_APP_COMMAND_CHANNEL,
          "panel.newTab",
        );
      }
    },
    openNewThread() {
      const browserWindow = getFocusedApplicationWindow();
      if (browserWindow !== null) {
        sendToApplicationRenderer(
          browserWindow,
          PULT_DESKTOP_APP_COMMAND_CHANNEL,
          "thread.new",
        );
      }
    },
    reopenClosedTab() {
      const browserWindow = getFocusedApplicationWindow();
      if (browserWindow !== null) {
        sendToApplicationRenderer(
          browserWindow,
          PULT_DESKTOP_APP_COMMAND_CHANNEL,
          "panel.reopenClosedTab",
        );
      }
    },
    openSettings() {
      const browserWindow = getFocusedApplicationWindow();
      if (browserWindow !== null) {
        sendToApplicationRenderer(
          browserWindow,
          PULT_DESKTOP_APP_COMMAND_CHANNEL,
          "settings.open",
        );
      }
    },
    zoomFocusedPage(command) {
      zoomWebContents(electronWebContents.getFocusedWebContents(), command);
    },
    reloadWindow(browserWindow, ignoreCache) {
      if (!(browserWindow instanceof BrowserWindow)) {
        return;
      }
      reloadFocusedSurface(browserWindow, ignoreCache);
    },
    closeWindowOrSideTab(browserWindow) {
      if (browserWindow === undefined) {
        closeFocusedDetachedDevTools();
        return;
      }
      if (
        !(browserWindow instanceof BrowserWindow) ||
        browserWindow === logViewerWindow
      ) {
        browserWindow.close();
        return;
      }
      desktopWindowClose.request(browserWindow);
    },
    openLocalLogs() {
      void openLocalLogs();
    },
    requestQuit() {
      desktopQuitConfirmation.request();
    },
  });
}

function setCurrentRuntime(runtime: DesktopRuntime | null): void {
  currentRuntime = runtime;
  if (runtime === null) {
    stopSystemConfigSync();
  }
  refreshApplicationMenu();
  sendDesktopInfoChanged();
}

function formatApiUrl(serverUrl: string): string {
  const url = new URL(serverUrl);
  url.pathname = "/api/v1/system/config";
  url.search = "";
  url.hash = "";
  return url.toString();
}

function formatRealtimeUrl(serverUrl: string): string {
  const url = new URL(serverUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws";
  url.search = "";
  url.hash = "";
  return url.toString();
}

async function fetchSystemConfig(args: SystemConfigRequestArgs) {
  const response = await args.fetchImpl(formatApiUrl(args.serverUrl));
  if (!response.ok) {
    throw new Error(
      `System config request failed with HTTP ${response.status}`,
    );
  }
  const payload: unknown = await response.json();
  return parseDesktopSystemConfig(payload);
}

function createSystemConfigSync(serverUrl: string): SystemConfigSync {
  const realtimeUrl = formatRealtimeUrl(serverUrl);
  const subscribeMessage: ClientMessage = {
    type: "subscribe",
    target: { kind: "system" },
  };
  let reconnectTimer: NodeJS.Timeout | null = null;
  let socket: WebSocket | null = null;
  let stopped = false;

  function clearReconnectTimer(): void {
    if (reconnectTimer === null) {
      return;
    }
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  function scheduleReconnect(): void {
    if (stopped || reconnectTimer !== null) {
      return;
    }
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, 1_000);
  }

  function handleMessage(event: MessageEvent): void {
    if (typeof event.data !== "string") {
      return;
    }
    try {
      const parsed = serverMessageLenientSchema.safeParse(
        JSON.parse(event.data),
      );
      if (!parsed.success) {
        return;
      }
      if (
        parsed.data.entity === "system" &&
        parsed.data.changes.includes("config-changed")
      ) {
        void refreshSystemConfig({ fetchImpl: fetch, serverUrl });
      }
    } catch {
      return;
    }
  }

  function connect(): void {
    if (stopped) {
      return;
    }
    socket = new WebSocket(realtimeUrl);
    socket.addEventListener("open", () => {
      socket?.send(JSON.stringify(subscribeMessage));
      void refreshSystemConfig({ fetchImpl: fetch, serverUrl });
    });
    socket.addEventListener("message", handleMessage);
    socket.addEventListener("close", scheduleReconnect);
    socket.addEventListener("error", () => {
      socket?.close();
    });
  }

  connect();

  return {
    stop(): void {
      stopped = true;
      clearReconnectTimer();
      socket?.close();
      socket = null;
    },
  };
}

async function refreshSystemConfig(
  args: SystemConfigRequestArgs,
): Promise<void> {
  const token = systemConfigRefreshToken + 1;
  systemConfigRefreshToken = token;
  try {
    const config = await fetchSystemConfig(args);
    if (token !== systemConfigRefreshToken) {
      return;
    }
    currentAppKeybindings = config.keybindings;
    currentApplicationMenuAccelerators = resolveApplicationMenuAccelerators(
      currentAppKeybindings,
      process.platform,
    );
    refreshApplicationMenu();
  } catch (error) {
    if (token !== systemConfigRefreshToken) {
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    desktopLogger.warn(`Could not refresh system config: ${message}`);
  }
}

function stopSystemConfigSync(): void {
  systemConfigSync?.stop();
  systemConfigSync = null;
}

function startSystemConfigSync(serverUrl: string): void {
  systemConfigSync?.stop();
  systemConfigSync = createSystemConfigSync(serverUrl);
  void refreshSystemConfig({ fetchImpl: fetch, serverUrl });
}

function registerApplicationWindow(browserWindow: DesktopBrowserWindow): void {
  const webContentsId = browserWindow.webContents.id;
  applicationWindowWebContentsIds.add(webContentsId);
  const nativeWindow = BrowserWindow.fromId(browserWindow.id);
  if (nativeWindow !== null) {
    desktopBrowserBroker?.registerWindow(nativeWindow);
    nativeWindow.webContents.on(
      "did-start-navigation",
      (_event, _url, isInPlace, isMainFrame) => {
        if (isMainFrame && !isInPlace) {
          splitNavigationEnabledWebContentsIds.delete(webContentsId);
          splitNavigationCommandsByWebContentsId.delete(webContentsId);
          desktopFindViewManager?.close(nativeWindow);
        }
      },
    );
    const layoutFindView = () => {
      desktopFindViewManager?.layout(nativeWindow);
    };
    nativeWindow.on("resize", layoutFindView);
    nativeWindow.on("enter-full-screen", layoutFindView);
    nativeWindow.on("leave-full-screen", layoutFindView);
    const sendWindowState = () =>
      sendToApplicationRenderer(
        nativeWindow,
        PULT_DESKTOP_WINDOW_STATE_CHANGED_CHANNEL,
        getDesktopWindowState(nativeWindow),
      );
    nativeWindow.on("focus", sendWindowState);
    nativeWindow.on("blur", sendWindowState);
    nativeWindow.on("enter-full-screen", sendWindowState);
    nativeWindow.on("leave-full-screen", sendWindowState);
  }
  registerApplicationRendererReloadShortcut(
    (browserWindow as BrowserWindow).webContents,
  );
  registerDesktopContextMenu({ webContents: browserWindow.webContents });
  browserWindow.on("closed", () => {
    desktopFindViewManager?.releaseWindow(webContentsId);
    desktopBrowserBroker?.releaseWindow(webContentsId);
    applicationWindowWebContentsIds.delete(webContentsId);
    splitNavigationEnabledWebContentsIds.delete(webContentsId);
    splitNavigationCommandsByWebContentsId.delete(webContentsId);
  });
}

async function runStartupAction(action: StartupActionId): Promise<void> {
  if (
    action !== "retry" ||
    startupActionPending ||
    desktopRuntimeArgs === null
  ) {
    return;
  }
  startupActionPending = true;
  try {
    await loadLoadingView();
    await initializeRuntime(desktopRuntimeArgs);
  } catch (error) {
    await loadStartupError({
      actions: [{ id: "retry", label: "Try again" }],
      details: error instanceof Error ? error.message : String(error),
      logs: "",
      title: "Could not open Pult",
    });
  } finally {
    startupActionPending = false;
  }
}

function sendLogViewerSnapshot(args: SendLogViewerSnapshotArgs): void {
  if (args.browserWindow.isDestroyed()) {
    return;
  }
  args.browserWindow.webContents.send(LOG_VIEWER_SNAPSHOT_CHANNEL, {
    lines: args.lines,
    logDir: args.logDir,
  });
}

async function handleOpenLogsFolder(): Promise<LogViewerOpenLogsFolderResult> {
  const logDir = formatLogDirectory();
  const errorMessage = await shell.openPath(logDir);
  if (errorMessage.length > 0) {
    throw new Error(errorMessage);
  }
  return { path: logDir };
}

function installLogViewerIpcHandlers(): void {
  ipcMain.handle(
    LOG_VIEWER_COPY_CHANNEL,
    (_event, request: LogViewerCopyRequest) => {
      return clipboard.writeText(
        logViewerCopyRequestSchema.parse(request).text,
      );
    },
  );
  ipcMain.handle(LOG_VIEWER_OPEN_LOGS_FOLDER_CHANNEL, () =>
    handleOpenLogsFolder(),
  );
}

async function loadLogViewerWindow(
  args: LoadLogViewerWindowArgs,
): Promise<void> {
  const browserWindow = new BrowserWindow({
    height: 720,
    minHeight: 520,
    minWidth: 840,
    show: false,
    title: "Pult - Local Logs",
    titleBarStyle: "default",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: args.preloadPath,
      sandbox: true,
    },
    width: 1180,
  });
  const tailer = createLogTailer({
    logDir: args.logDir,
    onLines(lines) {
      logViewerLineBuffer?.append(lines);
    },
  });
  const lineBuffer = createLogLineBuffer({
    flushIntervalMs: LOG_VIEWER_IPC_BATCH_INTERVAL_MS,
    flushLineCount: LOG_VIEWER_IPC_BATCH_LINE_LIMIT,
    maxLines: LOG_VIEWER_VISIBLE_LINE_LIMIT,
    onFlush(lines) {
      if (logViewerWindow === null || logViewerWindow.isDestroyed()) {
        return;
      }
      logViewerWindow.webContents.send(LOG_VIEWER_APPEND_CHANNEL, {
        lines,
      });
    },
  });

  logViewerLineBuffer = lineBuffer;
  logViewerTailer = tailer;
  logViewerWindow = browserWindow;

  browserWindow.once("ready-to-show", () => {
    browserWindow.show();
  });
  browserWindow.on("closed", () => {
    if (logViewerTailer === tailer) {
      logViewerTailer = null;
      tailer.stop();
    }
    if (logViewerWindow === browserWindow) {
      logViewerWindow = null;
    }
    if (logViewerLineBuffer === lineBuffer) {
      logViewerLineBuffer = null;
    }
    lineBuffer.stop();
  });

  browserWindow.webContents.on("did-finish-load", () => {
    sendLogViewerSnapshot({
      browserWindow,
      lines: lineBuffer.lines(),
      logDir: args.logDir,
    });
  });
  await browserWindow.loadURL(createLogViewerViewUrl({ logDir: args.logDir }));
  await tailer.start();
}

async function openLocalLogs(): Promise<void> {
  if (logViewerPreloadPath === null) {
    return;
  }

  if (logViewerWindow !== null && !logViewerWindow.isDestroyed()) {
    logViewerWindow.focus();
    return;
  }

  await loadLogViewerWindow({
    logDir: formatLogDirectory(),
    preloadPath: logViewerPreloadPath,
  });
}

async function openDataDirectory(): Promise<void> {
  const dataDir = resolveDataDirFromEnv({
    env: process.env,
    homeDir: homedir(),
  });
  const errorMessage = await shell.openPath(dataDir);
  if (errorMessage.length > 0) {
    desktopLogger.error(
      `[desktop] could not open the data directory ${dataDir}: ${errorMessage}`,
    );
  }
}

async function loadWindowUrl(args: LoadWindowUrlArgs): Promise<void> {
  startupErrorPage = null;
  currentWindowUrl = args.url;
  if (desktopWindowFactory === null) {
    return;
  }

  await desktopWindowFactory.loadUrl({ url: args.url });
}

async function loadLoadingView(): Promise<void> {
  pultAppLoaded = false;
  await loadWindowUrl({
    url: createLocalViewUrl({
      viewModel: {
        kind: "loading",
        message: "Starting local services and opening the Pult workspace.",
        title: "Opening Pult",
      },
    }),
  });
}

async function loadStartupError(args: LoadStartupErrorArgs): Promise<void> {
  desktopLogger.error(
    args.logs.length === 0
      ? `[desktop] ${args.title}: ${args.details}`
      : `[desktop] ${args.title}: ${args.details}\nbb-app output:\n${args.logs}`,
  );
  await loadActionView({
    ...args,
    details:
      args.actions.length === 0
        ? `${args.details} Logs are under ${formatLogDirectory()}/.`
        : args.details,
  });
}

async function loadActionView(args: LoadStartupErrorArgs): Promise<void> {
  pultAppLoaded = false;
  const url = createLocalViewUrl({
    viewModel: {
      actions: args.actions,
      details: args.details,
      kind: "error",
      logText: args.logs,
      title: args.title,
    },
  });
  const loading = loadWindowUrl({ url });
  startupErrorPage =
    args.actions.length === 0
      ? null
      : { actions: args.actions.map((action) => action.id), url };
  await loading;
}

async function loadPultApp(serverUrl: string): Promise<void> {
  pultAppLoaded = true;
  await loadWindowUrl({ url: serverUrl });
  if (shouldOpenDevTools()) {
    desktopWindowFactory?.openDevTools();
  }
}

function shouldOpenDevTools(): boolean {
  return process.env.PULT_DESKTOP_OPEN_DEVTOOLS === "1";
}

async function createApplicationWindow(
  args: CreateApplicationWindowArgs,
): Promise<DesktopBrowserWindow | null> {
  if (desktopWindowFactory === null) {
    return null;
  }

  const browserWindow = await desktopWindowFactory.createWindow({
    initialUrl: args.initialUrl,
    stateKey: args.stateKey,
  });
  if (pultAppLoaded && shouldOpenDevTools()) {
    browserWindow.webContents.openDevTools({ mode: "detach" });
  }
  return browserWindow;
}

async function stopOwnedRuntime(): Promise<void> {
  const runtime = currentRuntime;
  if (runtime === null || runtime.ownership !== "spawned") {
    setCurrentRuntime(null);
    return;
  }

  setCurrentRuntime(null);
  try {
    await runtime.pultProcess?.stop({
      killSignal: "SIGKILL",
      killTimeoutMs: OWNED_RUNTIME_KILL_TIMEOUT_MS,
      signal: "SIGTERM",
      timeoutMs: OWNED_RUNTIME_STOP_TIMEOUT_MS,
    });
  } finally {
    if (runtime.userDataPath !== null) {
      await clearOwnedRuntimePidFile({ userDataPath: runtime.userDataPath });
    }
  }
}

function handleBeforeQuit(event: Event): void {
  quitting = true;
  desktopQuitConfirmation.dispose();
  if (stoppingForQuit) {
    if (savingBrowserSessions) event.preventDefault();
    return;
  }

  event.preventDefault();
  stoppingForQuit = true;
  void finishQuit().finally(() => app.quit());
}

async function saveBrowserSessions(): Promise<void> {
  if (sessionCookieStore === null) return;
  savingBrowserSessions = true;
  try {
    await settleWithin(sessionCookieStore.flush(), SESSION_FLUSH_TIMEOUT_MS);
  } finally {
    savingBrowserSessions = false;
    sessionCookieStore.dispose();
  }
}

async function finishQuit(): Promise<void> {
  browserLoginSettings?.dispose();
  loginService?.dispose();
  await saveBrowserSessions();
  desktopBrowserBrokerClient?.stop();
  desktopBrowserBroker?.dispose();
  stopSystemConfigSync();
  desktopBrowserViewManager?.destroyAll();
  desktopFindViewManager?.destroyAll();
  await desktopWindowFactory
    ?.persistOpenWindows()
    .catch((error) =>
      desktopLogger.error(
        `Could not save desktop window state: ${String(error)}`,
      ),
    );
  for (const browserWindow of BrowserWindow.getAllWindows()) {
    browserWindow.hide();
  }
  await stopOwnedRuntime();
}

function registerDesktopIpc(): void {
  registerDesktopUpdateIpc(
    applicationWindowWebContentsIds,
    () => currentRuntime?.serverUrl,
    getCurrentDesktopInfo,
    sendDesktopUpdateProgress,
  );
  registerDesktopWindowFocusIpc(applicationWindowWebContentsIds);
  registerDesktopAttentionIpc(applicationWindowWebContentsIds);
  registerDesktopNotificationIpc(applicationWindowWebContentsIds, {
    platform: process.platform,
    library: join(homedir(), "Library", "Sounds"),
    bundled: app.isPackaged
      ? process.resourcesPath
      : join(app.getAppPath(), "assets", "notification-sounds"),
    warn: (message) => desktopLogger.warn(message),
  });
  registerDesktopClipboardIpc(applicationWindowWebContentsIds);
  registerBrowserLoginsIpc(
    applicationWindowWebContentsIds,
    () => browserLoginSettings,
  );
  ipcMain.on(PULT_DESKTOP_ZOOM_COMMAND_CHANNEL, (event, payload: unknown) => {
    const parsed = pultDesktopZoomCommandSchema.safeParse(payload);
    if (parsed.success) {
      zoomWebContents(
        resolveApplicationWindow(event.sender)?.webContents,
        parsed.data,
      );
    }
  });
  ipcMain.handle(PULT_DESKTOP_GET_INFO_CHANNEL, () => {
    return getCurrentDesktopInfo();
  });
  ipcMain.handle(PULT_DESKTOP_GET_WINDOW_STATE_CHANNEL, (event) => {
    return getSenderDesktopWindowState(event);
  });
  ipcMain.handle(PULT_DESKTOP_OPEN_SERVER_DAEMON_LOGS_CHANNEL, async () => {
    await openLocalLogs();
  });
  ipcMain.handle(PULT_DESKTOP_OPEN_DATA_DIRECTORY_CHANNEL, async () => {
    await openDataDirectory();
  });
  ipcMain.on(
    PULT_DESKTOP_SET_SPLIT_NAVIGATION_ENABLED_CHANNEL,
    (event, enabled: unknown, directionalCommands: unknown) => {
      if (
        !applicationWindowWebContentsIds.has(event.sender.id) ||
        event.senderFrame !== event.sender.mainFrame ||
        typeof enabled !== "boolean"
      ) {
        return;
      }
      const parsed = appCommandIdSchema
        .array()
        .safeParse(directionalCommands ?? []);
      if (!parsed.success) return;
      if (enabled) {
        splitNavigationEnabledWebContentsIds.add(event.sender.id);
        if (directionalCommands !== undefined) {
          splitNavigationCommandsByWebContentsId.set(
            event.sender.id,
            parsed.data,
          );
        }
      } else {
        splitNavigationEnabledWebContentsIds.delete(event.sender.id);
        splitNavigationCommandsByWebContentsId.delete(event.sender.id);
      }
    },
  );
  ipcMain.on(PULT_DESKTOP_SET_THEME_CHANNEL, (_event, payload: unknown) => {
    const parsed = pultDesktopThemeSchema.safeParse(payload);
    if (!parsed.success) {
      return;
    }
    nativeTheme.themeSource = parsed.data;
  });
  ipcMain.on(STARTUP_ACTION_CHANNEL, (event, ...payload: unknown[]) => {
    const action = startupActionIdSchema.safeParse(payload[0]);
    const page = startupErrorPage;
    if (
      payload.length !== 1 ||
      !action.success ||
      page === null ||
      !page.actions.includes(action.data) ||
      !applicationWindowWebContentsIds.has(event.sender.id) ||
      event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame?.url !== page.url
    ) {
      return;
    }
    void runStartupAction(action.data);
  });

  ipcMain.on(PULT_DESKTOP_CLOSE_WINDOW_RESPONSE_CHANNEL, (event, payload) => {
    const browserWindow = resolveApplicationWindow(event.sender);
    if (browserWindow !== null) {
      desktopWindowClose.respond(browserWindow, payload);
    }
  });
  ipcMain.handle(
    PULT_DESKTOP_OPEN_APPLICATION_URL_CHANNEL,
    async (event, value: unknown) => {
      const owner = resolveApplicationWindow(event.sender);
      if (
        owner === null ||
        owner.webContents !== event.sender ||
        event.senderFrame !== event.sender.mainFrame
      )
        throw new Error("Application window is unavailable.");
      await openApplicationUrl(value);
    },
  );

  ipcMain.on(
    PULT_DESKTOP_OPEN_EXTERNAL_URL_CHANNEL,
    (_event, payload: unknown) => {
      const url = resolveDesktopExternalUrl(payload);
      if (url !== null) {
        void shell.openExternal(url);
      }
    },
  );
}

interface DesktopBrowserWindowLifecycleArgs {
  browserWindow: BrowserWindow;
  manager: DesktopBrowserViewManager;
}

const WINDOW_RESIZE_SETTLE_MS = 200;

function registerDesktopBrowserWindowLifecycle({
  browserWindow,
  manager,
}: DesktopBrowserWindowLifecycleArgs): void {
  const hostWebContentsId = browserWindow.webContents.id;
  let resizeSettleTimer: NodeJS.Timeout | null = null;
  const endWindowResize = () => {
    if (resizeSettleTimer !== null) {
      clearTimeout(resizeSettleTimer);
      resizeSettleTimer = null;
    }
    if (!browserWindow.isDestroyed()) {
      manager.endWindowResize(browserWindow);
    }
  };
  browserWindow.on("resize", () => {
    manager.beginWindowResize(browserWindow);
    if (resizeSettleTimer !== null) {
      clearTimeout(resizeSettleTimer);
    }
    resizeSettleTimer = setTimeout(endWindowResize, WINDOW_RESIZE_SETTLE_MS);
  });
  browserWindow.on("resized", endWindowResize);
  browserWindow.once("closed", () => {
    if (resizeSettleTimer !== null) {
      clearTimeout(resizeSettleTimer);
      resizeSettleTimer = null;
    }
    manager.releaseWindow(hostWebContentsId);
  });
}

async function spawnOwnedRuntime(
  args: StartOwnedRuntimeArgs,
): Promise<OwnedRuntime> {
  const pultProcess = startPultAppProcess({
    bridgePath: args.bridgePath,
    cwd: homedir(),
    env: {
      ...process.env,
      [APP_SURFACE_ENV_NAME]: APP_SURFACE_DESKTOP,
    },
    logLineLimit: PROCESS_LOG_LINE_LIMIT,
    runtime: resolvePultAppProcessRuntime({
      env: process.env,
      isPackaged: app.isPackaged,
      platform: process.platform,
      processExecPath: process.execPath,
    }),
  });
  const runtime: DesktopRuntime = {
    pultProcess,
    ownership: "spawned",
    serverUrl: args.serverUrl,
    userDataPath: args.userDataPath,
  };
  await writeOwnedRuntimePidFile({
    bridgePath: args.bridgePath,
    pid: pultProcess.pid,
    serverUrl: args.serverUrl,
    userDataPath: args.userDataPath,
  });
  setCurrentRuntime(runtime);
  void pultProcess.exit.then(() => {
    void clearOwnedRuntimePidFile({ userDataPath: args.userDataPath });
  });
  return { pultProcess, runtime };
}

function reportOwnedRuntimeExit({ pultProcess, runtime }: OwnedRuntime): void {
  void pultProcess.exit.then((exit) => {
    if (quitting || currentRuntime !== runtime) {
      return;
    }
    setCurrentRuntime(null);
    void loadStartupError({
      details: `The Electron-owned pult-app process stopped with ${formatExitResult(
        exit,
      )}.`,
      logs: pultProcess.logs.text(),
      actions: [],
      title: "Pult stopped",
    });
  });
}

async function waitForOwnedRuntimeReady(
  pultProcess: PultAppProcess,
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const result = await Promise.race([
    pultProcess.ready.then(() => "ready" as const),
    new Promise<"timed-out">((resolveTimeout) => {
      timer = setTimeout(() => resolveTimeout("timed-out"), STARTUP_TIMEOUT_MS);
    }),
  ]);
  clearTimeout(timer);
  if (result === "timed-out") {
    desktopLogger.warn(
      `[desktop] pult-app did not report this computer connected within ${STARTUP_TIMEOUT_MS}ms; opening Pult anyway`,
    );
  }
}

async function startOwnedRuntime(
  args: StartOwnedRuntimeArgs,
): Promise<DesktopRuntime | null> {
  const ownedRuntime = await spawnOwnedRuntime(args);
  const { pultProcess, runtime } = ownedRuntime;

  const raceResult = await Promise.race<StartupRaceResult>([
    waitForCompatibleServer({
      intervalMs: STARTUP_POLL_INTERVAL_MS,
      serverUrl: args.serverUrl,
      timeoutMs: STARTUP_TIMEOUT_MS,
    }).then(async (result) => {
      if (result.kind === "compatible") {
        await waitForOwnedRuntimeReady(pultProcess);
      }
      return { kind: "server-probe", result };
    }),
    pultProcess.exit.then((exit) => ({
      exit,
      kind: "process-exited",
    })),
  ]);

  if (raceResult.kind === "process-exited") {
    setCurrentRuntime(null);
    await loadStartupError({
      details: `pult-app exited before the server was ready with ${formatExitResult(
        raceResult.exit,
      )}.`,
      logs: pultProcess.logs.text(),
      actions: [{ id: "retry", label: "Try again" }],
      title: "Could not start Pult",
    });
    return null;
  }

  if (raceResult.result.kind === "compatible") {
    reportOwnedRuntimeExit(ownedRuntime);
    return runtime;
  }

  await loadStartupError({
    details:
      raceResult.result.kind === "incompatible"
        ? `Port ${args.serverUrl} is responding, but it does not look like Pult: ${raceResult.result.reason}.`
        : `Timed out waiting for Pult at ${args.serverUrl}: ${raceResult.result.reason}.`,
    logs: pultProcess.logs.text(),
    actions: [{ id: "retry", label: "Try again" }],
    title: "Could not start Pult",
  });
  await stopOwnedRuntime();
  return null;
}

interface InitializeRuntimeArgs {
  bridgePath: string;
  serverUrl: string;
  userDataPath: string;
}

async function initializeRuntime(args: InitializeRuntimeArgs): Promise<void> {
  const existingProbe = await probePultServer({
    serverUrl: args.serverUrl,
    timeoutMs: ATTACH_PROBE_TIMEOUT_MS,
  });

  if (existingProbe.kind === "compatible") {
    const dataDir = resolveDataDirFromEnv({
      env: process.env,
      homeDir: homedir(),
    });
    if (
      existingProbe.dataDir === null ||
      resolve(existingProbe.dataDir) !== dataDir
    ) {
      await loadStartupError({
        actions: [{ id: "retry", label: "Try again" }],
        details: `A different server is already listening at ${args.serverUrl}.`,
        logs: "",
        title: "Pult server port conflict",
      });
      return;
    }
    setCurrentRuntime({
      pultProcess: null,
      ownership: "attached",
      serverUrl: existingProbe.serverUrl,
      userDataPath: null,
    });
    await loadPultApp(
      resolveDesktopWindowUrl({
        env: process.env,
        serverUrl: existingProbe.serverUrl,
      }),
    );
    startSystemConfigSync(existingProbe.serverUrl);
    refreshApplicationMenu();
    return;
  }

  if (existingProbe.kind === "incompatible") {
    await loadStartupError({
      details: `Port ${args.serverUrl} is already in use, but it is not a compatible Pult server: ${existingProbe.reason}.`,
      logs: "",
      actions: [{ id: "retry", label: "Try again" }],
      title: "Port conflict",
    });
    return;
  }

  const runtime = await startOwnedRuntime({
    bridgePath: args.bridgePath,
    serverUrl: args.serverUrl,
    userDataPath: args.userDataPath,
  });
  if (runtime !== null) {
    await loadPultApp(
      resolveDesktopWindowUrl({
        env: process.env,
        serverUrl: runtime.serverUrl,
      }),
    );
    startSystemConfigSync(runtime.serverUrl);
    refreshApplicationMenu();
  }
}

async function runDesktopApp(): Promise<void> {
  const { userDataPath } = pultDesktopEnvironment;
  mkdirSync(userDataPath, { recursive: true });
  app.setPath("userData", userDataPath);
  app.setName(PULT_DESKTOP_NAME);
  app.setAppUserModelId(PULT_DESKTOP_APP_ID);
  installAboutPanel(PULT_DESKTOP_NAME);

  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  desktopWindowRequests = registerDesktopWindowRequests({
    appEvents: app,
    createWindow() {
      void createApplicationWindow({
        initialUrl: currentWindowUrl,
        stateKey: null,
      });
    },
    focusFirstWindow: () => desktopWindowFactory?.focusFirstWindow() === true,
    hasOpenWindows: () => desktopWindowFactory?.hasOpenWindows() !== false,
  });
  app.on("before-quit", handleBeforeQuit);
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
  app.on("browser-window-created", (_event, browserWindow) => {
    if (isOpeningSignInWindow()) return;
    const webContentsId = browserWindow.webContents.id;
    windowCrashRecoveries.set(
      webContentsId,
      watchRendererCrashes({
        describeWindow: () => `window "${browserWindow.getTitle()}"`,
        logger: desktopLogger,
        onRendererGone() {
          if (applicationWindowWebContentsIds.has(webContentsId)) {
            desktopBrowserViewManager?.prepareWindowReload(browserWindow);
          }
        },
        webContents: browserWindow.webContents,
      }),
    );
    browserWindow.once("closed", () => {
      windowCrashRecoveries.delete(webContentsId);
    });
    if (desktopBrowserViewManager === null) {
      return;
    }
    registerDesktopBrowserWindowLifecycle({
      browserWindow,
      manager: desktopBrowserViewManager,
    });
  });
  registerDesktopShutdownSignalHandlers({
    exitProcess(code) {
      process.exitCode = code;
    },
    processEvents: process,
    quitApplication() {
      app.quit();
    },
    async stopOwnedRuntime() {
      quitting = true;
      await stopOwnedRuntime();
    },
  });

  if (app.isPackaged) {
    await hostToolchain.refresh();
    Object.assign(process.env, hostToolchain.environment(process.env));
  }
  await app.whenReady();
  if (app.isPackaged) {
    await session.defaultSession.clearCache();
  }

  const paths = createDesktopPathContext();
  const iconPath = resolveDesktopIconPath(paths);
  const bridgePath = resolveDesktopBridgePath({ paths });
  const resolvedLogViewerPreloadPath = join(
    paths.appPath,
    "dist",
    "log-viewer-preload.cjs",
  );
  const preloadPath = join(paths.appPath, "dist", "preload.cjs");
  const browserPagePreloadPath = join(
    paths.appPath,
    "dist",
    "browser-page-preload.cjs",
  );
  const findBarPreloadPath = join(
    paths.appPath,
    "dist",
    "find-bar-preload.cjs",
  );
  const {
    context: { serverUrl },
  } = await resolvePultAppRuntimeState({
    entrypointUrl: pathToFileURL(bridgePath).href,
    env: process.env,
    homeDir: homedir(),
    options: { help: false },
    serverUrlMode: "local",
  });
  assertPathExists({ label: "pult-app bridge", path: bridgePath });
  assertPathExists({
    label: "log viewer preload script",
    path: resolvedLogViewerPreloadPath,
  });
  assertPathExists({ label: "preload script", path: preloadPath });
  assertPathExists({
    label: "browser page preload script",
    path: browserPagePreloadPath,
  });
  assertPathExists({
    label: "find bar preload script",
    path: findBarPreloadPath,
  });
  assertPathExists({ label: "app icon", path: iconPath });

  if (app.dock !== undefined && !app.isPackaged) {
    app.dock.setIcon(iconPath);
  }
  await reapStaleOwnedRuntime({
    signal: "SIGTERM",
    timeoutMs: 5_000,
    userDataPath,
  });

  const dataDir = resolveDataDirFromEnv({
    env: process.env,
    homeDir: homedir(),
  });
  registerDesktopIpc();
  desktopFindViewManager = createDesktopFindViewManager({
    logger: desktopLogger,
    preloadPath: findBarPreloadPath,
  });
  ipcMain.on(
    PULT_DESKTOP_OPEN_WINDOW_FIND_CHANNEL,
    (event, payload: unknown) => {
      if (
        !applicationWindowWebContentsIds.has(event.sender.id) ||
        event.senderFrame !== event.sender.mainFrame
      ) {
        return;
      }
      const parsed = pultDesktopWindowFindRequestSchema.safeParse(payload);
      const browserWindow = resolveApplicationWindow(event.sender);
      if (!parsed.success || browserWindow === null) {
        return;
      }
      desktopFindViewManager?.open(browserWindow, parsed.data);
    },
  );
  ipcMain.on(PULT_DESKTOP_RELOAD_WINDOW_CHANNEL, (event) => {
    if (
      !applicationWindowWebContentsIds.has(event.sender.id) ||
      event.senderFrame !== event.sender.mainFrame
    ) {
      return;
    }
    const browserWindow = resolveApplicationWindow(event.sender);
    if (browserWindow !== null) {
      reloadApplicationWindow(browserWindow, false);
    }
  });
  desktopBrowserViewManager = createDesktopBrowserViewManager({
    pagePreloadPath: browserPagePreloadPath,
    onMainFrame: (event) => loginService?.handleMainFrame(event),
    dispatchAppCommand({ command, hostWebContentsId }) {
      const browserWindow = BrowserWindow.getAllWindows().find(
        (candidate) => candidate.webContents.id === hostWebContentsId,
      );
      if (browserWindow === undefined) {
        return;
      }
      sendToApplicationRenderer(
        browserWindow,
        PULT_DESKTOP_APP_COMMAND_CHANNEL,
        command,
      );
    },
    focusHostWebContents(hostWebContentsId) {
      const browserWindow = BrowserWindow.getAllWindows().find(
        (candidate) => candidate.webContents.id === hostWebContentsId,
      );
      if (browserWindow !== undefined) {
        browserWindow.webContents.focus();
      }
    },
    resolveAppCommand(input, hostWebContentsId) {
      return resolveDesktopBrowserAppCommand({
        input,
        platform: process.platform,
        keybindings: currentAppKeybindings,
        splitNavigationEnabled:
          splitNavigationEnabledWebContentsIds.has(hostWebContentsId),
        splitNavigationCommands:
          splitNavigationCommandsByWebContentsId.get(hostWebContentsId),
      });
    },
  });
  registerDesktopBrowserIpc(desktopBrowserViewManager);
  const browserImportService = createBrowserImportService({
    context: {
      platform: process.platform,
      home: homedir(),
      configHome: process.env.XDG_CONFIG_HOME,
      excludedDirectories: [app.getPath("userData")],
    },
    resolveIcon: (appPath) => readMacAppIcon(appPath),
    log(message, details) {
      desktopLogger.info(
        `[desktop] ${message}${details ? ` ${JSON.stringify(details)}` : ""}`,
      );
    },
  });
  desktopBrowserBroker = createDesktopBrowserBroker({
    manager: desktopBrowserViewManager,
    product: `Chrome/${process.versions.chrome}`,
    browserImport: browserImportService,
    browserLogins: () =>
      loginService && browserLoginStore
        ? {
            store: browserLoginStore,
            service: loginService,
            showWindow(webContentsId) {
              const browserWindow = BrowserWindow.getAllWindows().find(
                (candidate) => candidate.webContents.id === webContentsId,
              );
              if (browserWindow !== undefined) showWindow(browserWindow);
            },
          }
        : null,
  });
  ipcMain.handle(
    PULT_DESKTOP_BROWSER_LIST_IMPORT_SOURCES_CHANNEL,
    async (event) => {
      if (!applicationWindowWebContentsIds.has(event.sender.id)) return null;
      return { sources: await browserImportService.listSources() };
    },
  );
  ipcMain.handle(
    PULT_DESKTOP_BROWSER_IMPORT_COOKIES_CHANNEL,
    async (event, payload: unknown) => {
      const parsed =
        pultDesktopBrowserImportCookiesRequestSchema.safeParse(payload);
      if (
        !parsed.success ||
        !applicationWindowWebContentsIds.has(event.sender.id)
      )
        return null;
      const manager = desktopBrowserViewManager;
      if (!manager) return null;
      return browserImportService.importCookies(
        {
          sourceId: parsed.data.sourceId,
          sourceProfileDirectory: parsed.data.sourceProfileDirectory,
        },
        manager.session(),
      );
    },
  );
  ipcMain.on(
    PULT_DESKTOP_BROWSER_OPEN_FULL_DISK_ACCESS_SETTINGS_CHANNEL,
    (event) => {
      if (
        !applicationWindowWebContentsIds.has(event.sender.id) ||
        process.platform !== "darwin"
      )
        return;
      void shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles",
      );
    },
  );
  ipcMain.handle(PULT_DESKTOP_BROWSER_TARGET_CHANNEL, (event) => {
    return applicationWindowWebContentsIds.has(event.sender.id)
      ? (desktopBrowserBroker?.getTarget(event.sender.id) ?? null)
      : null;
  });
  ipcMain.handle(
    PULT_DESKTOP_BROWSER_GET_CONTROL_CHANNEL,
    (event, payload: unknown) => {
      const parsed = pultDesktopBrowserTabRefSchema.safeParse(payload);
      return parsed.success &&
        applicationWindowWebContentsIds.has(event.sender.id)
        ? (desktopBrowserBroker?.getControl(
            event.sender.id,
            parsed.data.tabId,
          ) ?? null)
        : null;
    },
  );
  ipcMain.on(
    PULT_DESKTOP_BROWSER_RELEASE_CONTROL_CHANNEL,
    (event, payload: unknown) => {
      const parsed = pultDesktopBrowserTabRefSchema.safeParse(payload);
      if (
        parsed.success &&
        applicationWindowWebContentsIds.has(event.sender.id)
      )
        desktopBrowserBroker?.takeOver(event.sender.id, parsed.data.tabId);
    },
  );
  desktopBrowserBrokerClient = createDesktopBrowserBrokerClient({
    broker: desktopBrowserBroker,
    fetchImpl: (input, init) =>
      net.fetch(input instanceof URL ? input.toString() : input, init),
    dataDir,
    homeDir: homedir(),
    getServerUrl() {
      return currentRuntime?.serverUrl ?? serverUrl;
    },
  });

  const browserWindowCreator: DesktopBrowserWindowCreator = {
    create(options) {
      return new BrowserWindow(options);
    },
  };
  logViewerPreloadPath = resolvedLogViewerPreloadPath;
  desktopWindowFactory = createDesktopWindowFactory({
    browserWindowCreator,
    createWindowStateKey() {
      return `window-${randomUUID()}`;
    },
    shouldUseDarkColors() {
      return nativeTheme.shouldUseDarkColors;
    },
    displayWorkAreas: null,
    icon: nativeImage.createFromPath(iconPath),
    isLinuxTransparent: hasLinuxWindowArgument({
      argument: LINUX_TRANSPARENT_WINDOW_ARGUMENT,
      argv: process.argv,
      platform: process.platform,
    }),
    isMac: process.platform === "darwin",
    isLinuxFrameless: hasLinuxWindowArgument({
      argument: LINUX_FRAMELESS_WINDOW_ARGUMENT,
      argv: process.argv,
      platform: process.platform,
    }),
    isQuitting() {
      return quitting;
    },
    openExternalUrl(openArgs) {
      void shell.openExternal(openArgs.url);
    },
    onWindowCreated: registerApplicationWindow,
    preloadPath,
    userDataPath,
  });
  installLogViewerIpcHandlers();

  refreshApplicationMenu();
  await loadLoadingView();
  if (process.platform === "darwin") {
    const manager = desktopBrowserViewManager;
    const keychain = createKeychainStore();
    const log = (message: string) => desktopLogger.warn(`[desktop] ${message}`);
    const loginStore = await createLoginStore({
      file: join(userDataPath, "browser-logins.json"),
      keychain,
      log,
    }).catch((error: unknown) => {
      const reason =
        error instanceof Error && "code" in error
          ? error.code
          : "unknown error";
      log(`Automatic sign-in is off: the site list is unreadable (${reason})`);
      return null;
    });
    const store = createSessionCookieStore({
      cookies: manager.session().cookies,
      file: join(userDataPath, "browser-sessions.json"),
      keychain,
      enabled: loginStore?.persistSessions() ?? false,
      now: Date.now,
      log,
    });
    sessionCookieStore = store;
    await settleWithin(
      store.restore().then(() => store.start()),
      SESSION_RESTORE_TIMEOUT_MS,
    );
    if (loginStore && !stoppingForQuit) {
      browserLoginStore = loginStore;
      loginService = createLoginService({
        store: loginStore,
        openPage(origin) {
          manager.session();
          return openSignInWindow({
            partition: PULT_BROWSER_PARTITION,
            origin,
          });
        },
        loadInTab: manager.loadInTab,
        onSignInForm: sendBrowserSignInForm,
        now: Date.now,
        log,
      });
      const notifications = createLoginNotifications({
        language: () =>
          readInterfaceLanguage(currentRuntime?.serverUrl ?? serverUrl),
        openSection: openBrowserLoginSettings,
        openWindow: openApplicationWindow,
      });
      browserLoginSettings = createLoginSettings({
        store: loginStore,
        keychainItems: createKeychainItems(),
        service: loginService,
        setSessionsEnabled: (enabled) => store.setEnabled(enabled),
        onChanged: sendBrowserLoginsChanged,
        onStopped: (stop) => void notifications.show(stop),
        onSettled: (id) => notifications.close(id),
        onCodeRequest(request) {
          if (BrowserWindow.getFocusedWindow() === null)
            void notifications.showCodeRequest(request);
        },
        onCodeSettled: (requestId) => notifications.close(requestId),
      });
    }
  }
  await desktopWindowFactory.restoreSavedWindows({
    initialUrl: currentWindowUrl,
  });
  desktopWindowRequests.release();
  desktopRuntimeArgs = { bridgePath, serverUrl, userDataPath };
  await initializeRuntime(desktopRuntimeArgs);
}

void runDesktopApp().catch((error) => {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  void loadStartupError({
    details: message,
    logs: "",
    actions: [],
    title: "Could not open Pult",
  });
  desktopWindowRequests?.release();
});
