import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PultBrowserCodeRequest,
  PultBrowserLoginsState,
} from "@pult/desktop-contract";
import {
  KeychainError,
  type KeychainStore,
} from "../src/browser-logins/keychain.js";
import type { KeychainItem } from "../src/browser-logins/keychain-items.js";
import type { SignInResult } from "../src/browser-logins/login-service.js";
import {
  createLoginSettings,
  type LoginSettings,
  type LoginStop,
} from "../src/browser-logins/login-settings.js";
import {
  createLoginStore,
  type LoginStore,
} from "../src/browser-logins/login-store.js";

const password = "s3cret-пароль";
const input = {
  loginUrl: "https://ci.example.test/login",
  allowHttp: false,
  username: "robin",
  password,
};

describe("управление автовходом из настроек", () => {
  let directory: string;
  let store: LoginStore;
  let keychain: KeychainStore;
  let items: Map<string, string>;
  let settings: LoginSettings;
  let running: Set<string>;
  let notifyRunning: () => void;
  let states: PultBrowserLoginsState[];
  let stops: LoginStop[];
  let settled: string[];
  let codeRequests: PultBrowserCodeRequest[];
  const found: KeychainItem = {
    kind: "generic",
    service: "ci.example.test",
    name: "ci.example.test",
    username: "robin",
  };
  const keychainItems = {
    find: vi.fn(async (): Promise<KeychainItem | null> => found),
    readPassword: vi.fn(async () => password),
  };
  const retry = vi.fn(async (): Promise<SignInResult> => "signed-in");
  const signInOnce = vi.fn(async () => ({ ok: true as const }));
  const beginManualSignIn = vi.fn();
  const enterCode = vi.fn();
  const cancelCode = vi.fn(async (_requestId: string) => undefined);
  const onCodeRequest = vi.fn();
  const onCodeSettled = vi.fn();
  const setSessionsEnabled = vi.fn(async () => undefined);

  function start(): LoginSettings {
    return createLoginSettings({
      store,
      keychainItems,
      service: {
        retry,
        signInOnce,
        beginManualSignIn,
        codeRequests: () => codeRequests,
        enterCode,
        cancelCode,
        isSigningIn: (id) => running.has(id),
        subscribe(listener) {
          notifyRunning = listener;
          return () => undefined;
        },
      },
      setSessionsEnabled,
      onChanged: (state) => states.push(state),
      onStopped: (stop) => stops.push(stop),
      onSettled: (id) => settled.push(id),
      onCodeRequest,
      onCodeSettled,
    });
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    directory = await mkdtemp(join(tmpdir(), "pult-login-settings-"));
    items = new Map();
    running = new Set();
    states = [];
    stops = [];
    settled = [];
    codeRequests = [];
    keychain = {
      read: vi.fn(
        async (_service: string, account: string) => items.get(account) ?? null,
      ),
      write: vi.fn(
        async (_service: string, account: string, secret: string) => {
          items.set(account, secret);
        },
      ),
      remove: vi.fn(async (_service: string, account: string) => {
        items.delete(account);
      }),
    };
    store = await createLoginStore({
      file: join(directory, "logins.json"),
      keychain,
      log: () => undefined,
    });
    settings = start();
  });

  afterEach(async () => {
    settings.dispose();
    await rm(directory, { recursive: true, force: true });
  });

  it("отдаёт логин и состояние, но не пароль", async () => {
    await expect(settings.save(input)).resolves.toEqual({ ok: true });
    settings.get();
    await vi.waitFor(() =>
      expect(settings.get().logins[0]?.username).toBe("robin"),
    );
    expect(settings.get()).toEqual({
      persistSessions: true,
      logins: [
        {
          id: expect.any(String),
          origin: "https://ci.example.test",
          loginUrl: input.loginUrl,
          allowHttp: false,
          enabled: true,
          status: { state: "never" },
          username: "robin",
          signingIn: false,
        },
      ],
      codeRequests: [],
    });
    expect(JSON.stringify([settings.get(), states])).not.toContain(password);
  });

  it("читает логин из Keychain один раз и обновляет его после сохранения", async () => {
    await store.save(input);
    settings.get();
    await vi.waitFor(() =>
      expect(settings.get().logins[0]?.username).toBe("robin"),
    );
    const reads = vi.mocked(keychain.read).mock.calls.length;
    settings.get();
    notifyRunning();
    expect(keychain.read).toHaveBeenCalledTimes(reads);

    await settings.save({ ...input, username: "wren" });
    await vi.waitFor(() =>
      expect(states.at(-1)?.logins[0]?.username).toBe("wren"),
    );
  });

  it("не обращается к Keychain, пока раздел не открывали", async () => {
    await store.save(input);
    const login = store.list()[0];
    await store.setEnabled(login.id, false);
    expect(keychain.read).not.toHaveBeenCalled();
  });

  it.each([
    ["ftp://ci.example.test/login", false, "invalid-url"],
    ["ci.example.test", false, "invalid-url"],
    ["https://robin:secret@ci.example.test/", false, "invalid-url"],
    ["http://ci.example.test/login", false, "http-not-allowed"],
  ])(
    "не сохраняет %s и называет причину",
    async (loginUrl, allowHttp, reason) => {
      await expect(
        settings.save({ ...input, loginUrl, allowHttp }),
      ).resolves.toEqual({ ok: false, reason });
      expect(keychain.write).not.toHaveBeenCalled();
      expect(store.list()).toEqual([]);
    },
  );

  it("сохраняет http, когда его разрешили", async () => {
    await expect(
      settings.save({
        ...input,
        loginUrl: "http://ci.example.test/login",
        allowHttp: true,
      }),
    ).resolves.toEqual({ ok: true });
  });

  it("сообщает об отказе Keychain", async () => {
    vi.mocked(keychain.write).mockRejectedValue(new KeychainError("locked"));
    await expect(settings.save(input)).resolves.toEqual({
      ok: false,
      reason: "keychain",
    });
  });

  it("не показывает подробности других сбоев сохранения", async () => {
    vi.mocked(keychain.write).mockRejectedValue(new Error(`disk ${password}`));
    await expect(settings.save(input)).rejects.toThrow(
      /^Could not save the sign-in$/,
    );
  });

  it("находит запись Keychain по адресу и не читает её пароль", async () => {
    await expect(settings.findInKeychain(input.loginUrl)).resolves.toEqual({
      name: "ci.example.test",
      username: "robin",
    });
    keychainItems.find.mockResolvedValueOnce(null);
    await expect(settings.findInKeychain(input.loginUrl)).resolves.toBeNull();
    await expect(settings.findInKeychain("ci.example")).resolves.toBeNull();
    expect(keychainItems.find).toHaveBeenCalledTimes(2);
    expect(keychainItems.readPassword).not.toHaveBeenCalled();
  });

  it.each(["robin", ""])(
    "берёт пароль из найденной записи с логином «%s»",
    async (username) => {
      keychainItems.find.mockResolvedValueOnce({ ...found, username });
      await expect(
        settings.save({ ...input, password: null }),
      ).resolves.toEqual({ ok: true });
      await expect(store.credentials(store.list()[0].id)).resolves.toEqual({
        username: "robin",
        password,
      });
      expect(JSON.stringify([settings.get(), states])).not.toContain(password);
    },
  );

  it("не ищет запись, когда пароль ввели", async () => {
    await settings.save(input);
    expect(keychainItems.find).not.toHaveBeenCalled();
  });

  it("не читает пароль для запрещённого http", async () => {
    await settings.save({
      ...input,
      loginUrl: "http://ci.example.test/login",
      password: null,
    });
    expect(keychainItems.readPassword).not.toHaveBeenCalled();
  });

  it.each([
    ["записи нет", () => keychainItems.find.mockResolvedValueOnce(null)],
    [
      "у записи другой логин",
      () =>
        keychainItems.find.mockResolvedValueOnce({
          ...found,
          username: "wren",
        }),
    ],
    [
      "доступ запрещён",
      () =>
        keychainItems.readPassword.mockRejectedValueOnce(
          new KeychainError("denied"),
        ),
    ],
  ])("ничего не сохраняет, если %s", async (_name, prepare) => {
    prepare();
    await expect(settings.save({ ...input, password: null })).resolves.toEqual({
      ok: false,
      reason: "keychain-item",
    });
    expect(keychain.write).not.toHaveBeenCalled();
    expect(store.list()).toEqual([]);
  });

  it("входит один раз с паролем из формы или Keychain и ничего не сохраняет", async () => {
    await expect(settings.signInOnce(input)).resolves.toEqual({ ok: true });
    await settings.signInOnce({ ...input, password: null });
    expect(signInOnce.mock.calls).toEqual([[input], [input]]);
    await expect(
      settings.signInOnce({ ...input, loginUrl: "http://ci.example.test/" }),
    ).resolves.toEqual({ ok: false, reason: "http-not-allowed" });
    expect(signInOnce).toHaveBeenCalledTimes(2);
    expect(keychain.write).not.toHaveBeenCalled();
    expect(store.list()).toEqual([]);
  });

  it("запоминает отказ от предложений до сохранения сайта", async () => {
    await settings.stopOffering(input.loginUrl);
    await settings.stopOffering("не адрес");
    expect(store.isOffered("https://ci.example.test")).toBe(false);
    expect(store.isOffered("https://wiki.example.test")).toBe(true);
    const reopened = await createLoginStore({
      file: join(directory, "logins.json"),
      keychain,
      log: () => undefined,
    });
    expect(reopened.isOffered("https://ci.example.test")).toBe(false);
    await settings.save(input);
    expect(store.isOffered("https://ci.example.test")).toBe(true);
  });

  it("сообщает о начале и конце входа", async () => {
    const login = await store.save(input);
    running.add(login.id);
    notifyRunning();
    expect(states.at(-1)?.logins[0]?.signingIn).toBe(true);
    running.clear();
    notifyRunning();
    expect(states.at(-1)?.logins[0]?.signingIn).toBe(false);
  });

  it("передаёт повтор и ручной вход сервису", async () => {
    const login = await store.save(input);
    await expect(settings.retry(login.id)).resolves.toBe("signed-in");
    settings.signInManually(login.id);
    expect(retry).toHaveBeenCalledWith(login.id);
    expect(beginManualSignIn).toHaveBeenCalledWith(login.id);
  });

  it("показывает запрос кода в окнах и один раз сообщает о нём", async () => {
    const login = await store.save(input);
    const request: PultBrowserCodeRequest = {
      id: "request",
      loginId: login.id,
      loginUrl: input.loginUrl,
      username: "robin",
      state: "waiting",
    };
    codeRequests = [request];
    notifyRunning();
    codeRequests = [{ ...request, state: "rejected" }];
    notifyRunning();
    expect(states.at(-1)?.codeRequests).toEqual(codeRequests);
    expect(onCodeRequest.mock.calls).toEqual([[request]]);
    settings.enterCode("request", "246802");
    expect(enterCode).toHaveBeenCalledWith("request", "246802");
    expect(onCodeSettled).not.toHaveBeenCalled();
    codeRequests = [];
    notifyRunning();
    expect(onCodeSettled.mock.calls).toEqual([["request"]]);
  });

  it("не присылает уведомление, если пользователь сам отменил ввод кода", async () => {
    const login = await store.save(input);
    const needsCode = {
      state: "needs-user",
      at: 1,
      reason: "extra-step",
    } as const;
    codeRequests = [
      {
        id: "request",
        loginId: login.id,
        loginUrl: input.loginUrl,
        username: "robin",
        state: "waiting",
      },
    ];
    cancelCode.mockImplementationOnce(() =>
      store.setStatus(login.id, needsCode).then(() => undefined),
    );
    await settings.cancelCode("request");
    expect(cancelCode).toHaveBeenCalledWith("request");
    expect(stops).toEqual([]);
    await store.setStatus(login.id, { state: "never" });
    await store.setStatus(login.id, needsCode);
    expect(stops).toHaveLength(1);
  });

  it("выключает и список, и снимок сессий", async () => {
    await settings.setPersistSessions(false);
    expect(settings.get().persistSessions).toBe(false);
    expect(setSessionsEnabled).toHaveBeenCalledWith(false);
  });

  it("сообщает об остановке один раз", async () => {
    const login = await store.save(input);
    await store.setStatus(login.id, {
      state: "needs-user",
      at: 1,
      reason: "rejected",
    });
    await store.setPersistSessions(false);
    notifyRunning();
    expect(stops).toEqual([
      { id: login.id, origin: login.origin, reason: "rejected" },
    ]);

    await store.setStatus(login.id, { state: "never" });
    expect(settled).toEqual([login.id]);
    await store.setStatus(login.id, {
      state: "needs-user",
      at: 2,
      reason: "timeout",
    });
    expect(stops).toHaveLength(2);
  });

  it("молчит об остановках, которые были до запуска", async () => {
    const login = await store.save(input);
    await store.setStatus(login.id, {
      state: "needs-user",
      at: 1,
      reason: "rejected",
    });
    settings.dispose();
    stops = [];
    settings = start();
    await store.setPersistSessions(false);
    await store.setEnabled(login.id, false);
    await store.setEnabled(login.id, true);
    expect(stops).toEqual([]);
  });

  it("снимает сообщение об остановке после удаления сайта", async () => {
    const login = await store.save(input);
    await store.setStatus(login.id, {
      state: "needs-user",
      at: 1,
      reason: "rejected",
    });
    await settings.remove(login.id);
    expect(settled).toEqual([login.id]);
  });
});
