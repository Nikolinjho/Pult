import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppCommandId } from "@pult/domain";
import type {
  PultDesktopApi,
  PultDesktopBrowserFindResult,
  PultDesktopBrowserOpenTabRequest,
  PultDesktopBrowserScopedOpenTabRequest,
  PultDesktopBrowserSnapshot,
  PultDesktopBrowserState,
  PultDesktopInfo,
  PultDesktopWindowState,
} from "@pult/desktop-contract";
import {
  PULT_DESKTOP_CHECK_FOR_UPDATES_CHANNEL,
  PULT_DESKTOP_GET_INFO_CHANNEL,
  PULT_DESKTOP_INFO_CHANGED_CHANNEL,
  PULT_DESKTOP_INSTALL_UPDATE_CHANNEL,
  PULT_DESKTOP_UPDATE_PROGRESS_CHANNEL,
  PULT_DESKTOP_SET_THEME_CHANNEL,
} from "../src/desktop-update-ipc.js";
import {
  PULT_DESKTOP_BROWSER_ATTACH_CHANNEL,
  PULT_DESKTOP_BROWSER_DETACH_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_THREAD_DISCARDED_CHANNEL,
  PULT_DESKTOP_BROWSER_FOCUS_CHANNEL,
  PULT_DESKTOP_BROWSER_FOCUSED_CHANNEL,
  PULT_DESKTOP_BROWSER_FIND_IN_PAGE_CHANNEL,
  PULT_DESKTOP_BROWSER_FIND_RESULT_CHANNEL,
  PULT_DESKTOP_BROWSER_GO_BACK_CHANNEL,
  PULT_DESKTOP_BROWSER_GO_FORWARD_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_CHANGED_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_FIND_IN_KEYCHAIN_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_REMOVE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_RETRY_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SET_ENABLED_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SET_PERSIST_SESSIONS_CHANNEL,
  PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_MANUALLY_CHANNEL,
  PULT_DESKTOP_BROWSER_NAVIGATE_CHANNEL,
  PULT_DESKTOP_BROWSER_OPEN_LOGIN_FORM_CHANNEL,
  PULT_DESKTOP_BROWSER_OPEN_TAB_CHANNEL,
  PULT_DESKTOP_BROWSER_RELOAD_CHANNEL,
  PULT_DESKTOP_BROWSER_SCOPED_OPEN_TAB_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_BOUNDS_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_VISIBLE_CHANNEL,
  PULT_DESKTOP_BROWSER_SET_VISIBLE_WITHOUT_FOCUS_CHANNEL,
  PULT_DESKTOP_BROWSER_SNAPSHOT_CHANNEL,
  PULT_DESKTOP_BROWSER_STATE_CHANNEL,
  PULT_DESKTOP_BROWSER_STOP_CHANNEL,
  PULT_DESKTOP_BROWSER_STOP_FIND_IN_PAGE_CHANNEL,
} from "../src/desktop-browser-ipc.js";
import {
  PULT_DESKTOP_APP_COMMAND_CHANNEL,
  PULT_DESKTOP_CLOSE_WINDOW_REQUEST_CHANNEL,
  PULT_DESKTOP_CLOSE_WINDOW_RESPONSE_CHANNEL,
  PULT_DESKTOP_FOCUS_WINDOW_CHANNEL,
  PULT_DESKTOP_GET_WINDOW_STATE_CHANNEL,
  PULT_DESKTOP_OPEN_NEW_TAB_CHANNEL,
  PULT_DESKTOP_OPEN_SERVER_DAEMON_LOGS_CHANNEL,
  PULT_DESKTOP_WINDOW_STATE_CHANGED_CHANNEL,
} from "../src/desktop-window-command-ipc.js";
const electronMock = vi.hoisted(() => {
  interface IpcRendererEvent {}

  interface SendCall {
    channel: string;
    payload: unknown;
  }

  type IpcRendererListener = (
    event: IpcRendererEvent,
    payload: unknown,
  ) => void;

  const desktopInfo: PultDesktopInfo = {
    lastCheckedAt: null,
    latestVersion: null,
    pendingVersion: null,
    platform: "macos",
    updateAvailable: false,
    updateDownloaded: false,
    version: "0.0.0-test",
  };
  const desktopWindowState: PultDesktopWindowState = {
    isFullScreen: false,
    isFocused: true,
  };
  const invokeCalls: string[] = [];
  const invokePayloads = new Map<string, unknown>();
  const invokeResults = new Map<string, unknown>();
  const listeners = new Map<string, IpcRendererListener>();
  const sendCalls: SendCall[] = [];
  let exposedApi: PultDesktopApi | null = null;
  let exposedName: string | null = null;
  let zoomFactor = 1;

  return {
    get exposedApi() {
      return exposedApi;
    },
    get exposedName() {
      return exposedName;
    },
    invokeCalls,
    invokePayloads,
    invokeResults,
    listeners,
    sendCalls,
    reset(): void {
      exposedApi = null;
      exposedName = null;
      invokeCalls.length = 0;
      invokePayloads.clear();
      invokeResults.clear();
      listeners.clear();
      sendCalls.length = 0;
      zoomFactor = 1;
    },
    setZoomFactor(nextZoomFactor: number): void {
      zoomFactor = nextZoomFactor;
    },
    contextBridge: {
      exposeInMainWorld(name: string, api: unknown): void {
        if (name === "pultDesktop") {
          exposedName = name;
          exposedApi = api as PultDesktopApi;
        }
      },
    },
    ipcRenderer: {
      invoke(channel: string, payload?: unknown): Promise<unknown> {
        invokeCalls.push(channel);
        invokePayloads.set(channel, payload);
        if (invokeResults.has(channel))
          return Promise.resolve(invokeResults.get(channel));
        if (channel === PULT_DESKTOP_INSTALL_UPDATE_CHANNEL)
          return Promise.resolve("started");
        if (channel === "pult-desktop:browser:list-threads-with-tabs") {
          return Promise.resolve(["thread-1", "thread-2"]);
        }
        if (channel === "pult-desktop:get-window-state") {
          return Promise.resolve(desktopWindowState);
        }
        return Promise.resolve(desktopInfo);
      },
      on(channel: string, listener: IpcRendererListener): void {
        listeners.set(channel, listener);
      },
      send(channel: string, payload: unknown): void {
        sendCalls.push({ channel, payload });
      },
    },
    webFrame: {
      getZoomFactor(): number {
        return zoomFactor;
      },
    },
  };
});

vi.mock("electron", () => ({
  contextBridge: electronMock.contextBridge,
  ipcRenderer: electronMock.ipcRenderer,
  webFrame: electronMock.webFrame,
}));

interface EmitIpcPayloadArgs {
  channel: string;
  payload: unknown;
}

async function loadPreload(
  platform: NodeJS.Platform = "darwin",
): Promise<PultDesktopApi> {
  electronMock.reset();
  vi.stubGlobal("process", { ...process, env: process.env, platform });
  vi.resetModules();
  process.env.PULT_DESKTOP_VERSION = "0.0.0-test";
  await import("../src/preload.js");
  const api = electronMock.exposedApi;
  expect(electronMock.exposedName).toBe("pultDesktop");
  expect(api).not.toBeNull();
  if (api === null) {
    throw new Error("Expected preload to expose window.pultDesktop.");
  }
  return api;
}

function emitIpcPayload(args: EmitIpcPayloadArgs): void {
  const listener = electronMock.listeners.get(args.channel);
  expect(listener).toBeDefined();
  if (listener === undefined) {
    throw new Error(`Expected listener for ${args.channel}.`);
  }
  listener({}, args.payload);
}

describe("desktop preload browser API", () => {
  let api: PultDesktopApi;

  beforeEach(async () => {
    vi.stubGlobal("document", { documentElement: { lang: "en" } });
    api = await loadPreload();
  }, 30_000);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("отдаёт автовход только на macOS", async () => {
    expect(api.browser.logins).toBeDefined();
    const linux = await loadPreload("linux");
    expect(linux.browser.logins).toBeUndefined();
  });

  it("отправляет пароль только в save и не возвращает его", async () => {
    const { logins } = api.browser;
    if (!logins) throw new Error("Expected the sign-in API");
    const input = {
      loginUrl: "https://ci.example.test/login",
      allowHttp: false,
      username: "robin",
      password: "s3cret",
    };
    const login = {
      id: "a",
      origin: "https://ci.example.test",
      loginUrl: input.loginUrl,
      allowHttp: false,
      enabled: true,
      status: { state: "never" },
      username: "robin",
      signingIn: false,
    };
    const state = { persistSessions: true, logins: [login] };
    const { invokePayloads, invokeResults } = electronMock;
    invokeResults.set(PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL, state);
    invokeResults.set(PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL, { ok: true });
    invokeResults.set(PULT_DESKTOP_BROWSER_LOGINS_RETRY_CHANNEL, "needs-user");

    await expect(logins.get()).resolves.toEqual(state);
    await expect(logins.save(input)).resolves.toEqual({ ok: true });
    await expect(logins.retry("a")).resolves.toBe("needs-user");
    const item = { name: "ci.example.test", username: "robin" };
    const find = PULT_DESKTOP_BROWSER_LOGINS_FIND_IN_KEYCHAIN_CHANNEL;
    invokeResults.set(find, item);
    await expect(logins.findInKeychain?.(input.loginUrl)).resolves.toEqual(
      item,
    );
    expect(invokePayloads.get(find)).toEqual({ loginUrl: input.loginUrl });
    invokeResults.set(find, { ...item, password: "s3cret" });
    await expect(logins.findInKeychain?.(input.loginUrl)).rejects.toThrow();
    await logins.setEnabled("a", false);
    await logins.remove("a");
    await logins.signInManually("a");
    await logins.setPersistSessions(false);

    expect(
      invokePayloads.get(PULT_DESKTOP_BROWSER_LOGINS_SAVE_CHANNEL),
    ).toEqual(input);
    expect(
      invokePayloads.get(PULT_DESKTOP_BROWSER_LOGINS_SET_ENABLED_CHANNEL),
    ).toEqual({ id: "a", enabled: false });
    expect(
      invokePayloads.get(
        PULT_DESKTOP_BROWSER_LOGINS_SET_PERSIST_SESSIONS_CHANNEL,
      ),
    ).toEqual({ enabled: false });
    for (const channel of [
      PULT_DESKTOP_BROWSER_LOGINS_RETRY_CHANNEL,
      PULT_DESKTOP_BROWSER_LOGINS_REMOVE_CHANNEL,
      PULT_DESKTOP_BROWSER_LOGINS_SIGN_IN_MANUALLY_CHANNEL,
    ])
      expect(invokePayloads.get(channel)).toEqual({ id: "a" });

    invokeResults.set(PULT_DESKTOP_BROWSER_LOGINS_GET_CHANNEL, {
      persistSessions: true,
      logins: [{ ...login, password: "s3cret" }],
    });
    await expect(logins.get()).rejects.toThrow();

    const changes = vi.fn();
    const forms = vi.fn();
    logins.onChanged(changes);
    logins.onOpenForm(forms);
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_LOGINS_CHANGED_CHANNEL,
      payload: { persistSessions: true, logins: [{ ...login, password: "x" }] },
    });
    expect(changes).not.toHaveBeenCalled();
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_LOGINS_CHANGED_CHANNEL,
      payload: state,
    });
    expect(changes).toHaveBeenCalledWith(state);
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_OPEN_LOGIN_FORM_CHANNEL,
      payload: { loginUrl: null },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_OPEN_LOGIN_FORM_CHANNEL,
      payload: { loginUrl: input.loginUrl },
    });
    expect(forms.mock.calls).toEqual([[null], [input.loginUrl]]);
  });

  it("сохраняет смену фокуса окна, пришедшую во время чтения состояния", async () => {
    const previous = api.getWindowState?.();
    emitIpcPayload({
      channel: PULT_DESKTOP_WINDOW_STATE_CHANGED_CHANNEL,
      payload: { isFullScreen: false, isFocused: false },
    });
    await expect(previous).resolves.toEqual({
      isFullScreen: false,
      isFocused: false,
    });
  });

  it("оставляет управление удалёнными серверами за пределами локального приложения", () => {
    expect(api.listServerChoices).toBeUndefined();
    expect(api.getServerChoices).toBeUndefined();
    expect(api.getServerList).toBeUndefined();
    expect(api.onServerChoicesChange).toBeUndefined();
    expect(api.onServerListChange).toBeUndefined();
    expect(api.selectServer).toBeUndefined();
    expect(api.addServer).toBeUndefined();
    expect(api.signInToConnect).toBeUndefined();
  });

  it("отправляет проверку и запрос установки по отдельным каналам", async () => {
    await api.checkForUpdates();
    expect(electronMock.invokeCalls).toContain(
      PULT_DESKTOP_CHECK_FOR_UPDATES_CHANNEL,
    );
    expect(electronMock.invokeCalls).not.toContain(
      PULT_DESKTOP_INSTALL_UPDATE_CHANNEL,
    );
    await expect(api.installUpdate("1.2.3", "ru")).resolves.toBe("started");
    expect(electronMock.invokeCalls.at(-1)).toBe(
      PULT_DESKTOP_INSTALL_UPDATE_CHANNEL,
    );
  });

  it("передаёт ход обновления подписчикам и отбрасывает неизвестные сообщения", () => {
    const seen: unknown[] = [];
    const unsubscribe = api.onUpdateProgress?.((next) => seen.push(next));
    const progress = {
      phase: "downloading",
      version: "1.2.3",
      receivedBytes: 5,
      totalBytes: 10,
    };
    const emit = (payload: unknown) =>
      electronMock.listeners.get(PULT_DESKTOP_UPDATE_PROGRESS_CHANNEL)?.(
        {} as never,
        payload,
      );
    emit(progress);
    emit("waiting");
    emit({ phase: "downloading", version: "1.2.3" });
    unsubscribe?.();
    emit(progress);
    expect(seen).toEqual([progress]);
  });

  it("exposes only the typed browser commands and forwards them over fixed channels", async () => {
    const attachRequest = {
      threadId: "thread-1",
      existingOnly: true as const,
      tabId: "browser:a",
      url: "http://localhost:5173/",
      bounds: { x: 0, y: 0, width: 800, height: 600 },
      visible: true,
    };
    const navigateRequest = {
      tabId: "browser:a",
      url: "https://example.com/",
    };
    const boundsRequest = {
      tabId: "browser:a",
      bounds: { x: 10, y: 20, width: 300, height: 200 },
    };
    const visibleRequest = {
      tabId: "browser:a",
      visible: false,
    };
    const findRequest = {
      tabId: "browser:a",
      text: "needle",
      forward: true,
      newSession: true,
    };
    const stopFindRequest = {
      tabId: "browser:a",
      action: "clearSelection" as const,
    };

    expect(Object.keys(api.browser).sort()).toEqual([
      "attach",
      "detach",
      "evaluate",
      "findInPage",
      "focus",
      "getControl",
      "getTarget",
      "goBack",
      "goForward",
      "importCookies",
      "listImportSources",
      "listThreadIdsWithTabs",
      "logins",
      "navigate",
      "onControl",
      "onFindResult",
      "onFocus",
      "onOpenTab",
      "onPageMessage",
      "onReveal",
      "onScopedOpenTab",
      "onSnapshot",
      "onState",
      "openFullDiskAccessSettings",
      "releaseControl",
      "reload",
      "setBounds",
      "setChromeFocus",
      "setThreadDiscarded",
      "setVisible",
      "setVisibleWithoutFocus",
      "stop",
      "stopFindInPage",
    ]);
    expect(api.browser).not.toHaveProperty("send");
    expect(api.browser).not.toHaveProperty("invoke");

    api.browser.attach(attachRequest);
    api.browser.detach("browser:a");
    api.browser.setThreadDiscarded?.({ threadId: "thread-1", discarded: true });
    await expect(api.browser.listThreadIdsWithTabs?.()).resolves.toEqual([
      "thread-1",
      "thread-2",
    ]);
    api.browser.navigate(navigateRequest);
    api.browser.goBack("browser:a");
    api.browser.goForward("browser:a");
    api.browser.reload("browser:a");
    api.browser.stop("browser:a");
    api.browser.focus?.("browser:a");
    api.browser.setBounds(boundsRequest);
    api.browser.setVisible(visibleRequest);
    api.browser.setVisibleWithoutFocus?.(visibleRequest);
    api.browser.findInPage?.(findRequest);
    api.browser.stopFindInPage?.(stopFindRequest);
    expect(api.focusWindow).toBeTypeOf("function");
    api.focusWindow?.();
    api.setTheme("dark");
    await api.checkForUpdates();
    await expect(api.getWindowState?.()).resolves.toEqual({
      isFullScreen: false,
      isFocused: true,
    });
    await expect(api.installUpdate("1.2.3", "ru")).resolves.toBe("started");

    expect(electronMock.sendCalls).toEqual([
      { channel: PULT_DESKTOP_BROWSER_ATTACH_CHANNEL, payload: attachRequest },
      {
        channel: PULT_DESKTOP_BROWSER_DETACH_CHANNEL,
        payload: { tabId: "browser:a" },
      },
      {
        channel: PULT_DESKTOP_BROWSER_SET_THREAD_DISCARDED_CHANNEL,
        payload: { threadId: "thread-1", discarded: true },
      },
      {
        channel: PULT_DESKTOP_BROWSER_NAVIGATE_CHANNEL,
        payload: navigateRequest,
      },
      {
        channel: PULT_DESKTOP_BROWSER_GO_BACK_CHANNEL,
        payload: { tabId: "browser:a" },
      },
      {
        channel: PULT_DESKTOP_BROWSER_GO_FORWARD_CHANNEL,
        payload: { tabId: "browser:a" },
      },
      {
        channel: PULT_DESKTOP_BROWSER_RELOAD_CHANNEL,
        payload: { tabId: "browser:a" },
      },
      {
        channel: PULT_DESKTOP_BROWSER_STOP_CHANNEL,
        payload: { tabId: "browser:a" },
      },
      {
        channel: PULT_DESKTOP_BROWSER_FOCUS_CHANNEL,
        payload: { tabId: "browser:a" },
      },
      {
        channel: PULT_DESKTOP_BROWSER_SET_BOUNDS_CHANNEL,
        payload: boundsRequest,
      },
      {
        channel: PULT_DESKTOP_BROWSER_SET_VISIBLE_CHANNEL,
        payload: visibleRequest,
      },
      {
        channel: PULT_DESKTOP_BROWSER_SET_VISIBLE_WITHOUT_FOCUS_CHANNEL,
        payload: visibleRequest,
      },
      {
        channel: PULT_DESKTOP_BROWSER_FIND_IN_PAGE_CHANNEL,
        payload: findRequest,
      },
      {
        channel: PULT_DESKTOP_BROWSER_STOP_FIND_IN_PAGE_CHANNEL,
        payload: stopFindRequest,
      },
      { channel: PULT_DESKTOP_FOCUS_WINDOW_CHANNEL, payload: undefined },
      { channel: PULT_DESKTOP_SET_THEME_CHANNEL, payload: "dark" },
    ]);
    expect(electronMock.invokeCalls).toContain(PULT_DESKTOP_GET_INFO_CHANNEL);
    expect(electronMock.invokeCalls).toContain(
      PULT_DESKTOP_CHECK_FOR_UPDATES_CHANNEL,
    );
    expect(electronMock.invokeCalls).toContain(
      PULT_DESKTOP_GET_WINDOW_STATE_CHANNEL,
    );
    expect(electronMock.invokeCalls).toContain(
      PULT_DESKTOP_INSTALL_UPDATE_CHANNEL,
    );
  }, 10_000);

  it("converts zoomed renderer bounds to native window coordinates", () => {
    electronMock.setZoomFactor(1.25);

    api.browser.attach({
      threadId: "thread-1",
      tabId: "browser:zoomed",
      url: "https://example.com/",
      bounds: { x: 800, y: 40, width: 400, height: 600 },
      visible: false,
    });
    api.browser.setBounds({
      tabId: "browser:zoomed",
      bounds: { x: 801, y: 41, width: 399, height: 599 },
    });

    expect(electronMock.sendCalls).toEqual([
      {
        channel: PULT_DESKTOP_BROWSER_ATTACH_CHANNEL,
        payload: {
          threadId: "thread-1",
          tabId: "browser:zoomed",
          url: "https://example.com/",
          bounds: { x: 1000, y: 50, width: 500, height: 750 },
          visible: false,
        },
      },
      {
        channel: PULT_DESKTOP_BROWSER_SET_BOUNDS_CHANNEL,
        payload: {
          tabId: "browser:zoomed",
          bounds: { x: 1001, y: 51, width: 499, height: 749 },
        },
      },
    ]);
  });

  it("replays the latest validated tab state after listeners remount and bounds retained tabs", () => {
    const state: PultDesktopBrowserState = {
      tabId: "browser:0",
      url: "https://example.com",
      title: null,
      faviconUrl: "https://example.com/icon.png",
      isLoading: false,
      canGoBack: false,
      canGoForward: false,
      errorText: null,
    };
    const first = vi.fn();
    const unsubscribe = api.browser.onState(first);
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_STATE_CHANNEL,
      payload: state,
    });
    unsubscribe();
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_STATE_CHANNEL,
      payload: { ...state, faviconUrl: null },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_STATE_CHANNEL,
      payload: { ...state, extra: true },
    });
    const restored = vi.fn();
    const stop = api.browser.onState(restored);
    expect(restored).toHaveBeenCalledExactlyOnceWith({
      ...state,
      faviconUrl: null,
    });
    expect(first).toHaveBeenCalledExactlyOnceWith(state);
    stop();
    for (let index = 1; index <= 100; index++) {
      emitIpcPayload({
        channel: PULT_DESKTOP_BROWSER_STATE_CHANNEL,
        payload: { ...state, tabId: `browser:${index}` },
      });
    }
    const retained: PultDesktopBrowserState[] = [];
    api.browser.onState((value) => retained.push(value))();
    expect(retained).toHaveLength(100);
    expect(retained.some((value) => value.tabId === "browser:0")).toBe(false);
    expect(retained.at(-1)?.tabId).toBe("browser:100");
  });

  it("validates browser event payloads before notifying renderer listeners", () => {
    const states: PultDesktopBrowserState[] = [];
    const openTabs: PultDesktopBrowserOpenTabRequest[] = [];
    const scopedOpenTabs: PultDesktopBrowserScopedOpenTabRequest[] = [];
    const focusedTabs: string[] = [];
    const snapshots: PultDesktopBrowserSnapshot[] = [];
    const findResults: PultDesktopBrowserFindResult[] = [];
    let closeWindowRequestCount = 0;
    let openNewTabCount = 0;
    const appCommands: AppCommandId[] = [];
    const windowStates: PultDesktopWindowState[] = [];
    const state: PultDesktopBrowserState = {
      tabId: "browser:a",
      url: "https://example.com/",
      title: "Example",
      isLoading: false,
      canGoBack: false,
      canGoForward: true,
      errorText: null,
    };
    const openTab: PultDesktopBrowserOpenTabRequest = {
      url: "https://example.com/popup",
    };
    const scopedOpenTab: PultDesktopBrowserScopedOpenTabRequest = {
      tabId: "browser:a",
      url: "https://example.com/scoped-popup",
    };
    const snapshot: PultDesktopBrowserSnapshot = {
      tabId: "browser:a",
      dataUrl: null,
    };
    const findResult: PultDesktopBrowserFindResult = {
      tabId: "browser:a",
      requestId: 3,
      activeMatchOrdinal: 1,
      matches: 4,
      finalUpdate: true,
    };

    api.browser.onState((nextState) => {
      states.push(nextState);
    });
    api.browser.onOpenTab((request) => {
      openTabs.push(request);
    });
    api.browser.onScopedOpenTab?.((request) => {
      scopedOpenTabs.push(request);
    });
    api.browser.onFocus?.((tabId) => {
      focusedTabs.push(tabId);
    });
    api.browser.onSnapshot?.((nextSnapshot) => {
      snapshots.push(nextSnapshot);
    });
    api.browser.onFindResult?.((result) => {
      findResults.push(result);
    });
    api.onOpenNewTab?.(() => {
      openNewTabCount += 1;
    });
    api.onAppCommand?.((command) => {
      appCommands.push(command);
    });
    api.onCloseWindowRequest?.(() => {
      closeWindowRequestCount += 1;
      return true;
    });
    api.onWindowStateChange?.((windowState) => {
      windowStates.push(windowState);
    });

    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_STATE_CHANNEL,
      payload: { ...state, extra: true },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_OPEN_TAB_CHANNEL,
      payload: { url: "" },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_SCOPED_OPEN_TAB_CHANNEL,
      payload: { tabId: "", url: "https://example.com/scoped-popup" },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_FOCUSED_CHANNEL,
      payload: { tabId: "", extra: true },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_SNAPSHOT_CHANNEL,
      payload: { tabId: "browser:a", dataUrl: 42 },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_FIND_RESULT_CHANNEL,
      payload: { ...findResult, matches: -1 },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_FIND_RESULT_CHANNEL,
      payload: { ...findResult, selectionArea: {} },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_WINDOW_STATE_CHANGED_CHANNEL,
      payload: { isFullScreen: false, extra: true },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_STATE_CHANNEL,
      payload: state,
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_OPEN_TAB_CHANNEL,
      payload: openTab,
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_SCOPED_OPEN_TAB_CHANNEL,
      payload: scopedOpenTab,
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_FOCUSED_CHANNEL,
      payload: { tabId: "browser:a" },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_SNAPSHOT_CHANNEL,
      payload: snapshot,
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_BROWSER_FIND_RESULT_CHANNEL,
      payload: findResult,
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_WINDOW_STATE_CHANGED_CHANNEL,
      payload: { isFullScreen: true, isFocused: false },
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_OPEN_NEW_TAB_CHANNEL,
      payload: null,
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_APP_COMMAND_CHANNEL,
      payload: "not-a-command",
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_APP_COMMAND_CHANNEL,
      payload: "thread.new",
    });
    emitIpcPayload({
      channel: PULT_DESKTOP_CLOSE_WINDOW_REQUEST_CHANNEL,
      payload: null,
    });

    expect(states).toEqual([state]);
    expect(openTabs).toEqual([openTab]);
    expect(scopedOpenTabs).toEqual([scopedOpenTab]);
    expect(focusedTabs).toEqual(["browser:a"]);
    expect(snapshots).toEqual([snapshot]);
    expect(findResults).toEqual([findResult]);
    expect(windowStates).toEqual([{ isFullScreen: true, isFocused: false }]);
    expect(closeWindowRequestCount).toBe(1);
    expect(openNewTabCount).toBe(1);
    expect(appCommands).toEqual(["thread.new"]);
    expect(electronMock.sendCalls).toContainEqual({
      channel: PULT_DESKTOP_CLOSE_WINDOW_RESPONSE_CHANNEL,
      payload: { handled: true, language: "en" },
    });
  });

  it("routes the log viewer request to main and mirrors its availability", async () => {
    await api.openServerDaemonLogs?.();
    expect(electronMock.invokeCalls).toContain(
      PULT_DESKTOP_OPEN_SERVER_DAEMON_LOGS_CHANNEL,
    );

    expect(api.serverDaemonLogsAvailable).toBeUndefined();
    emitIpcPayload({
      channel: PULT_DESKTOP_INFO_CHANGED_CHANNEL,
      payload: {
        lastCheckedAt: null,
        latestVersion: null,
        pendingVersion: null,
        platform: "macos",
        serverDaemonLogsAvailable: true,
        updateAvailable: false,
        updateDownloaded: false,
        version: "0.0.0-test",
      },
    });
    expect(api.serverDaemonLogsAvailable).toBe(true);
  });

  it.each(["ru", "en"])(
    "сообщает main, что закрывать нечего, и язык интерфейса: %s",
    (language) => {
      document.documentElement.lang = language;
      emitIpcPayload({
        channel: PULT_DESKTOP_CLOSE_WINDOW_REQUEST_CHANNEL,
        payload: null,
      });

      expect(electronMock.sendCalls).toContainEqual({
        channel: PULT_DESKTOP_CLOSE_WINDOW_RESPONSE_CHANNEL,
        payload: { handled: false, language },
      });
    },
  );
});
