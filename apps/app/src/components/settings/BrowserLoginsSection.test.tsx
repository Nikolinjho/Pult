// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type {
  PultBrowserCodeRequest,
  PultBrowserLogin,
  PultBrowserLoginInput,
  PultBrowserLoginsState,
  PultDesktopBrowserLoginsApi,
} from "@pult/desktop-contract";
import type { InterfaceLanguage } from "@pult/domain";
import { CompactViewportOverrideProvider } from "@pult/shared-ui/hooks/use-compact-viewport";
import { createStore, Provider } from "jotai";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RouteNavigationProvider } from "@/components/ui/app-route-anchor";
import { appToast } from "@/components/ui/app-toast";
import { LanguageContext } from "@/lib/i18n";
import { pendingComposeBrowserUrlAtom } from "@/lib/compose-browser-tab";
import { createNoopDesktopBrowserApi } from "@/test/pult-desktop-test-utils";
import { BrowserLoginFormHost } from "./BrowserLoginFormHost";
import { BrowserSettingsSectionContent } from "./BrowserSettingsSection";

vi.mock("@/components/ui/app-toast", () => ({
  appToast: { success: vi.fn(), error: vi.fn() },
}));

const password = "s3cret";

function login(overrides: Partial<PultBrowserLogin> = {}): PultBrowserLogin {
  return {
    id: "ci",
    origin: "https://ci.example.test",
    loginUrl: "https://ci.example.test/login",
    allowHttp: false,
    enabled: true,
    status: { state: "never" },
    username: "robin",
    signingIn: false,
    ...overrides,
  };
}

function stopped(
  reason: Extract<
    PultBrowserLogin["status"],
    { state: "needs-user" }
  >["reason"],
): PultBrowserLogin {
  return login({ status: { state: "needs-user", at: 1, reason } });
}

function createLogins(initial: PultBrowserLogin[]) {
  let state: PultBrowserLoginsState = {
    persistSessions: true,
    logins: initial,
  };
  const listeners = new Set<(state: PultBrowserLoginsState) => void>();
  const formListeners = new Set<(loginUrl: string | null) => void>();
  const pageListeners = new Set<(loginUrl: string) => void>();
  const push = (next: Partial<PultBrowserLoginsState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener(state);
  };
  const patch = (id: string, change: Partial<PultBrowserLogin>) =>
    push({
      logins: state.logins.map((entry) =>
        entry.id === id ? { ...entry, ...change } : entry,
      ),
    });
  const api = {
    get: vi.fn(async () => state),
    findInKeychain: vi.fn<
      NonNullable<PultDesktopBrowserLoginsApi["findInKeychain"]>
    >(async () => null),
    save: vi.fn<PultDesktopBrowserLoginsApi["save"]>(async (input) => {
      const { origin } = new URL(input.loginUrl);
      const existing = state.logins.find((entry) => entry.origin === origin);
      const saved = login({
        id: existing?.id ?? origin,
        origin,
        loginUrl: input.loginUrl,
        allowHttp: input.allowHttp,
        username: input.username,
      });
      push({
        logins: existing
          ? state.logins.map((entry) => (entry === existing ? saved : entry))
          : [...state.logins, saved],
      });
      return { ok: true };
    }),
    signInOnce: vi.fn<NonNullable<PultDesktopBrowserLoginsApi["signInOnce"]>>(
      async () => ({ ok: true }),
    ),
    stopOffering: vi.fn(async () => undefined),
    setEnabled: vi.fn(async (id: string, enabled: boolean) =>
      patch(id, { enabled }),
    ),
    remove: vi.fn(async (id: string) =>
      push({ logins: state.logins.filter((entry) => entry.id !== id) }),
    ),
    retry: vi.fn<PultDesktopBrowserLoginsApi["retry"]>(async (id) => {
      patch(id, { status: { state: "signed-in", at: Date.now() } });
      return "signed-in";
    }),
    signInManually: vi.fn(async () => undefined),
    enterCode: vi.fn(async () => undefined),
    cancelCode: vi.fn(async () => push({ codeRequests: [] })),
    setPersistSessions: vi.fn(async (persistSessions: boolean) =>
      push({ persistSessions }),
    ),
    onChanged(listener: (state: PultBrowserLoginsState) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onOpenForm(listener: (loginUrl: string | null) => void) {
      formListeners.add(listener);
      return () => formListeners.delete(listener);
    },
    onSignInForm(listener: (loginUrl: string) => void) {
      pageListeners.add(listener);
      return () => pageListeners.delete(listener);
    },
  } satisfies PultDesktopBrowserLoginsApi;
  return {
    api,
    push,
    patch,
    openForm: (loginUrl: string | null) => {
      for (const listener of formListeners) listener(loginUrl);
    },
    findForm: (loginUrl: string) => {
      for (const listener of pageListeners) listener(loginUrl);
    },
  };
}

function Path() {
  return <span data-testid="path">{useLocation().pathname}</span>;
}

function renderSection(
  initial: PultBrowserLogin[],
  {
    language = "en",
    compact = false,
  }: { language?: InterfaceLanguage; compact?: boolean } = {},
) {
  const logins = createLogins(initial);
  const store = createStore();
  const desktopBrowser = {
    ...createNoopDesktopBrowserApi(),
    logins: logins.api,
  };
  window.pultDesktop = { browser: desktopBrowser } as never;
  render(
    <Provider store={store}>
      <LanguageContext.Provider value={language}>
        <MemoryRouter initialEntries={["/settings/browser"]}>
          <RouteNavigationProvider>
            <CompactViewportOverrideProvider isCompactViewport={compact}>
              <BrowserLoginFormHost />
              <BrowserSettingsSectionContent desktopBrowser={desktopBrowser} />
            </CompactViewportOverrideProvider>
            <Path />
          </RouteNavigationProvider>
        </MemoryRouter>
      </LanguageContext.Provider>
    </Provider>,
  );
  return { ...logins, store };
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function fillForm(input: Partial<PultBrowserLoginInput> = {}) {
  fill(
    "Sign-in page address",
    input.loginUrl ?? "https://wiki.example.test/in",
  );
  fill("Username", input.username ?? "robin");
  fill("Password", input.password ?? password);
}

const saveButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Save and check" });

async function openAddForm() {
  fireEvent.click(await screen.findByRole("button", { name: "Add site" }));
  await screen.findByRole("dialog");
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  delete window.pultDesktop;
});

describe("раздел «Автовход»", () => {
  it("не показывает раздел без API автовхода", () => {
    render(
      <MemoryRouter>
        <BrowserSettingsSectionContent
          desktopBrowser={createNoopDesktopBrowserApi()}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Automatic sign-in")).toBeNull();
  });

  it("предлагает добавить сайт, когда список пуст", async () => {
    renderSection([], { language: "ru" });
    expect(
      await screen.findByText(
        "Сайтов пока нет. Добавь сайт, и Pult будет входить на него сам.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("switch", { name: "Сохранять сессии между запусками" }),
    ).toBeTruthy();
  });

  it("показывает ошибку загрузки и повторяет запрос", async () => {
    const { api } = createLogins([]);
    api.get.mockRejectedValueOnce(new Error("unavailable"));
    render(
      <MemoryRouter>
        <BrowserSettingsSectionContent
          desktopBrowser={{ ...createNoopDesktopBrowserApi(), logins: api }}
        />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/No sites yet/)).toBeTruthy();
  });

  it.each<[string, Partial<PultBrowserLogin>, string, string]>([
    ["не входил", {}, "Not signed in yet", "Ещё не входил"],
    ["выполняет вход", { signingIn: true }, "Signing in…", "Выполняет вход…"],
    ["выключен", { enabled: false }, "Turned off", "Выключен"],
    [
      "вошёл",
      { status: { state: "signed-in", at: Date.now() } },
      "Signed in just now",
      "Вошёл только что",
    ],
  ])("называет состояние «%s»", async (_name, change, english, russian) => {
    renderSection([login(change)]);
    expect((await screen.findByRole("status")).textContent).toBe(english);
    cleanup();
    renderSection([login(change)], { language: "ru" });
    expect((await screen.findByRole("status")).textContent).toBe(russian);
  });

  it.each([
    ["rejected", true, "Нужен ты: пароль не подошёл"],
    ["no-form", false, "Нужен ты: на странице нет формы входа"],
    ["extra-step", false, "Нужен ты: сайт просит код"],
    ["timeout", true, "Нужен ты: не удалось подтвердить вход"],
    ["repeated", true, "Нужен ты: сайт снова попросил войти"],
    ["keychain", true, "Нужен ты: пароль не читается из Keychain"],
  ] as const)(
    "при остановке %s показывает причину и подходящие действия",
    async (reason, canRetry, text) => {
      renderSection([stopped(reason)], { language: "ru" });
      expect((await screen.findByRole("status")).textContent).toBe(text);
      expect(
        screen.getByRole("button", { name: "Войти вручную" }),
      ).toBeTruthy();
      for (const name of ["Обновить пароль", "Повторить"])
        expect(screen.queryByRole("button", { name }) !== null).toBe(canRetry);
    },
  );

  it("связывает кнопки остановленного сайта с его именем", async () => {
    renderSection([
      stopped("rejected"),
      {
        ...stopped("rejected"),
        id: "wiki",
        origin: "https://wiki.example.test",
      },
    ]);
    await screen.findByText("ci.example.test");
    for (const name of ["Update password", "Retry", "Sign in manually"])
      expect(
        screen
          .getAllByRole("button", { name })
          .map(
            (button) =>
              document.getElementById(
                button.getAttribute("aria-describedby") ?? "",
              )?.textContent,
          ),
      ).toEqual(["ci.example.test", "wiki.example.test"]);
  });

  it("обновляет строку, когда состояние меняет главный процесс", async () => {
    const { patch } = renderSection([login()]);
    await screen.findByText("Not signed in yet");
    act(() => patch("ci", { signingIn: true }));
    expect(screen.getByRole("status").textContent).toBe("Signing in…");
  });

  it("переключает сайт и сохранение сессий", async () => {
    const { api } = renderSection([login()]);
    fireEvent.click(
      await screen.findByRole("switch", {
        name: "Automatic sign-in for ci.example.test",
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Turned off"),
    );
    expect(api.setEnabled).toHaveBeenCalledWith("ci", false);
    fireEvent.click(
      screen.getByRole("switch", { name: "Keep sessions between restarts" }),
    );
    expect(api.setPersistSessions).toHaveBeenCalledWith(false);
  });

  it("сообщает о сбое, если вход закончился без нового состояния", async () => {
    const { api } = renderSection([stopped("timeout")]);
    api.retry.mockImplementationOnce(async () => "needs-user");
    api.get.mockResolvedValueOnce({ persistSessions: true, logins: [login()] });
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(appToast.error).toHaveBeenCalledWith(
        "Couldn't sign in to ci.example.test. Check that the site opens, then try again.",
      ),
    );
  });

  it("открывает страницу входа во вкладке для ручного входа", async () => {
    const { api, store } = renderSection([stopped("extra-step")]);
    fireEvent.click(
      await screen.findByRole("button", { name: "Sign in manually" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("path").textContent).toBe("/"),
    );
    expect(api.signInManually).toHaveBeenCalledWith("ci");
    expect(store.get(pendingComposeBrowserUrlAtom)).toBe(
      "https://ci.example.test/login",
    );
  });
});

describe("предложение войти со страницы сайта", () => {
  const page = "https://ci.example.test/login?from=%2Fjob";
  const dialogName = () => screen.getByRole("dialog").textContent;

  it("открывается поверх текущего экрана и не ловит случайный ввод", async () => {
    const { findForm } = renderSection([]);
    act(() => findForm(page));
    const dialog = await screen.findByRole("dialog", {
      name: "Sign in to ci.example.test",
    });
    expect(screen.getByTestId("path").textContent).toBe("/settings/browser");
    await waitFor(() => expect(document.activeElement).toBe(dialog));
  });

  it("сохраняет сайт и входит", async () => {
    const { api, findForm } = renderSection([]);
    act(() => findForm(page));
    await screen.findByRole("dialog");
    fill("Username", "robin");
    fill("Password", password);
    fireEvent.click(screen.getByRole("button", { name: "Save and sign in" }));
    await waitFor(() => expect(api.retry).toHaveBeenCalled());
    expect(api.save).toHaveBeenCalledWith({
      loginUrl: page,
      allowHttp: false,
      username: "robin",
      password,
    });
    expect(api.signInOnce).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("входит без сохранения и показывает причину отказа", async () => {
    const { api, findForm } = renderSection([]);
    api.signInOnce.mockResolvedValueOnce({ ok: false, reason: "rejected" });
    act(() => findForm(page));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("checkbox"));
    expect(
      screen.getByText("Pult signs in once and doesn't keep the password."),
    ).toBeTruthy();
    fill("Username", "robin");
    fill("Password", password);
    const signIn = () => screen.getByRole("button", { name: "Sign in" });
    fireEvent.click(signIn());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The site rejected the username or password.",
    );
    fireEvent.click(signIn());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.signInOnce).toHaveBeenCalledTimes(2);
    expect(api.save).not.toHaveBeenCalled();
    expect(api.retry).not.toHaveBeenCalled();
  });

  it("запоминает отказ, а отмена его не запоминает", async () => {
    const { api, findForm } = renderSection([]);
    act(() => findForm(page));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.stopOffering).not.toHaveBeenCalled();
    act(() => findForm(page));
    fireEvent.click(
      await screen.findByRole("button", { name: "Never for this site" }),
    );
    expect(api.stopOffering).toHaveBeenCalledWith(page);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("показывает сайты по очереди и каждый один раз", async () => {
    const { findForm } = renderSection([]);
    act(() => findForm(page));
    await screen.findByRole("dialog");
    await act(async () => {
      findForm(page);
      findForm("https://wiki.example.test/login");
      findForm("https://wiki.example.test/other");
    });
    expect(dialogName()).toContain("Sign in to ci.example.test");
    fill("Username", "robin");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(dialogName()).toContain("Sign in to wiki.example.test");
    expect(screen.getByLabelText<HTMLInputElement>("Username").value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("молчит, если сайт уже сохранён", async () => {
    const { api, findForm } = renderSection([login()]);
    await screen.findByText("ci.example.test");
    const reads = api.get.mock.calls.length;
    await act(async () => findForm(page));
    expect(api.get.mock.calls.length).toBeGreaterThan(reads);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("одноразовый код", () => {
  const request: PultBrowserCodeRequest = {
    id: "request",
    loginId: "ci",
    loginUrl: "https://ci.example.test/login",
    username: "robin",
    state: "waiting",
  };
  const codeField = () =>
    screen.getByLabelText<HTMLInputElement>("One-time code");
  const signInButton = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: "Sign in" });

  async function renderRequest(change: Partial<PultBrowserCodeRequest> = {}) {
    const section = renderSection([login({ signingIn: true })]);
    await screen.findByText("ci.example.test");
    const ask = (next: Partial<PultBrowserCodeRequest> = {}) =>
      act(() => section.push({ codeRequests: [{ ...request, ...next }] }));
    ask(change);
    await screen.findByRole("dialog", { name: "Code for ci.example.test" });
    return { ...section, ask };
  }

  it("отправляет код и закрывается после входа", async () => {
    const { api, ask, push } = await renderRequest();
    await waitFor(() => expect(document.activeElement).toBe(codeField()));
    expect(signInButton().disabled).toBe(true);
    fill("One-time code", "246802");
    fireEvent.click(signInButton());
    expect(api.enterCode).toHaveBeenCalledWith("request", "246802");

    ask({ state: "checking" });
    expect(codeField().disabled).toBe(true);
    for (const name of ["Signing in…", "Cancel", "Sign in manually"])
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name }).disabled,
      ).toBe(true);
    fireEvent.keyDown(codeField(), { key: "Escape" });
    expect(api.cancelCode).not.toHaveBeenCalled();
    act(() => push({ codeRequests: [] }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("после неверного кода стирает его и просит новый", async () => {
    const { ask } = await renderRequest();
    fill("One-time code", "111111");
    ask({ state: "checking" });
    ask({ state: "rejected" });
    expect(screen.getByRole("alert").textContent).toBe(
      "The code didn't work. Enter a new one.",
    );
    expect(codeField().value).toBe("");
    expect(document.activeElement).toBe(codeField());
  });

  it("не перехватывает текст, который печатают в другом поле", async () => {
    const field = document.createElement("textarea");
    document.body.append(field);
    try {
      const { push } = renderSection([login()]);
      await screen.findByText("ci.example.test");
      field.focus();
      act(() => push({ codeRequests: [request] }));
      const dialog = await screen.findByRole("dialog");
      await waitFor(() => expect(document.activeElement).toBe(dialog));
      act(() => push({ codeRequests: [] }));
      await waitFor(() => expect(document.activeElement).toBe(field));
    } finally {
      field.remove();
    }
  });

  it("отменяет вход кнопкой и клавишей Escape", async () => {
    const { api, ask } = await renderRequest();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    ask();
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.cancelCode.mock.calls).toEqual([["request"], ["request"]]);
  });

  it("сначала отменяет автовход, затем открывает страницу для ручного", async () => {
    const { api, store } = await renderRequest();
    expect(
      screen.getByText(
        "If you sign in manually, Pult remembers the sign-in but not the password.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign in manually" }));
    await waitFor(() =>
      expect(store.get(pendingComposeBrowserUrlAtom)).toBe(request.loginUrl),
    );
    expect(api.signInManually).toHaveBeenCalledWith("ci");
    expect(api.cancelCode.mock.invocationCallOrder[0]).toBeLessThan(
      api.signInManually.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("не предлагает ручной вход для сайта без записи", async () => {
    await renderRequest({ loginId: null });
    expect(
      screen.queryByRole("button", { name: "Sign in manually" }),
    ).toBeNull();
  });

  it("сообщает, если код не дошёл до приложения", async () => {
    const { api } = await renderRequest();
    api.enterCode.mockRejectedValueOnce(new Error("offline"));
    fill("One-time code", "246802");
    fireEvent.click(signInButton());
    await waitFor(() =>
      expect(appToast.error).toHaveBeenCalledWith(
        "Couldn't finish signing in. Try again.",
      ),
    );
  });

  it("переведено на русский", async () => {
    const { push } = renderSection([login()], { language: "ru" });
    await screen.findByText("ci.example.test");
    act(() => push({ codeRequests: [{ ...request, state: "rejected" }] }));
    const dialog = await screen.findByRole("dialog", {
      name: "Код для ci.example.test",
    });
    expect(dialog.textContent).toContain(
      "Сайт просит одноразовый код для robin. Он в приложении, SMS или письме.",
    );
    expect(dialog.textContent).toContain("Код не подошёл. Введи новый.");
    expect(dialog.textContent).toContain(
      "При ручном входе Pult запомнит вход, но не пароль.",
    );
  });

  it("из списка сайтов начинает вход заново", async () => {
    const { api } = renderSection([stopped("extra-step")]);
    fireEvent.click(await screen.findByRole("button", { name: "Enter code" }));
    await waitFor(() => expect(api.retry).toHaveBeenCalledWith("ci"));
  });
});

describe("форма автовхода", () => {
  it("сохраняет сайт, проверяет вход и нигде не оставляет пароль", async () => {
    const { api } = renderSection([]);
    let finish: (() => void) | undefined;
    api.retry.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve("signed-in");
        }),
    );
    await openAddForm();
    expect(saveButton().disabled).toBe(true);
    fillForm();
    fireEvent.click(saveButton());

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Signing in…"),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.save).toHaveBeenCalledWith({
      loginUrl: "https://wiki.example.test/in",
      allowHttp: false,
      username: "robin",
      password,
    });
    expect(api.retry).toHaveBeenCalledWith("https://wiki.example.test");
    await act(async () => finish?.());

    expect(document.body.innerHTML).not.toContain(password);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(password);
    for (const [name, method] of Object.entries(api))
      if (name !== "save" && vi.isMockFunction(method))
        expect(JSON.stringify(method.mock.calls)).not.toContain(password);
    expect(JSON.stringify(vi.mocked(appToast.error).mock.calls)).not.toContain(
      password,
    );
  });

  it("требует согласия для http и сбрасывает его для другого адреса", async () => {
    const { api } = renderSection([]);
    await openAddForm();
    fillForm({ loginUrl: "http://ci.example.test/login" });
    expect(
      screen.getByText(/anyone on the network can intercept/),
    ).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(saveButton().disabled).toBe(false);
    fill("Sign-in page address", "http://wiki.example.test/login");
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(api.save).toHaveBeenCalledWith(
        expect.objectContaining({
          loginUrl: "http://wiki.example.test/login",
          allowHttp: true,
        }),
      ),
    );
  });

  it.each([
    ["keychain", "Couldn't save the password to Keychain. Try again."],
    [
      "invalid-url",
      "Check the address: it needs https:// or http:// and no username or password.",
    ],
    ["http-not-allowed", "Allow HTTP to save this site."],
    [
      "keychain-item",
      "Couldn't read the password from Keychain. Allow access or enter the password.",
    ],
  ] as const)(
    "после отказа %s оставляет введённые данные",
    async (reason, text) => {
      const { api } = renderSection([]);
      api.save.mockResolvedValueOnce({ ok: false, reason });
      await openAddForm();
      fillForm();
      fireEvent.click(saveButton());
      expect((await screen.findByRole("alert")).textContent).toBe(text);
      expect(screen.getByLabelText<HTMLInputElement>("Username").value).toBe(
        "robin",
      );
      expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe(
        password,
      );
      expect(api.retry).not.toHaveBeenCalled();
    },
  );

  it("сообщает о непредвиденном сбое сохранения", async () => {
    const { api } = renderSection([]);
    api.save.mockRejectedValueOnce(new Error(password));
    await openAddForm();
    fillForm();
    fireEvent.click(saveButton());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't save the site. Try again.",
    );
  });

  it.each([
    ["закрывается после успеха", { ok: true } as const, null],
    [
      "показывает ошибку после отказа",
      { ok: false, reason: "keychain" } as const,
      "Couldn't save the password to Keychain. Try again.",
    ],
  ])(
    "не закрывается во время сохранения и %s",
    async (_name, result, error) => {
      const { api } = renderSection([]);
      let finish: (() => void) | undefined;
      api.save.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve(result);
          }),
      );
      await openAddForm();
      fillForm();
      fireEvent.click(saveButton());

      const dialog = await screen.findByRole("dialog", { name: "Saving…" });
      const cancel = within(dialog).getByRole<HTMLButtonElement>("button", {
        name: "Cancel",
      });
      expect(cancel.disabled).toBe(true);
      expect(
        within(dialog).queryByRole("button", { name: "Close" }),
      ).toBeNull();
      fireEvent.click(cancel);
      fireEvent.keyDown(dialog, { key: "Escape" });
      fireEvent.pointerDown(document.body);
      fireEvent.click(document.body);
      expect(screen.getByRole("dialog")).toBe(dialog);
      expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe(
        password,
      );

      await act(async () => finish?.());
      if (error === null) {
        expect(screen.queryByRole("dialog")).toBeNull();
        return;
      }
      expect(screen.getByRole("alert").textContent).toBe(error);
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    },
  );

  it("возвращает форму на узком экране, если её смахнули во время сохранения", async () => {
    const { api } = renderSection([], { compact: true });
    let fail: (() => void) | undefined;
    api.save.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          fail = () => resolve({ ok: false, reason: "keychain" });
        }),
    );
    await openAddForm();
    await screen.findByLabelText("Password");
    fillForm();
    fireEvent.click(saveButton());

    const drawer = await screen.findByRole("dialog", { name: "Saving…" });
    const handle = drawer.querySelector(
      "[data-persistent-drawer-handle]",
    ) as HTMLElement;
    handle.setPointerCapture = vi.fn();
    fireEvent.pointerDown(handle, { button: 0, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 330, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientY: 330, pointerId: 1 });

    const expectVisible = () => {
      expect(drawer.dataset.state).toBe("open");
      expect(drawer.style.transform).toBe("translate3d(0, 0px, 0)");
      expect(
        document.querySelector<HTMLElement>(
          "[data-persistent-drawer-backdrop][data-state=open]",
        )?.style.opacity,
      ).toBe("1");
    };
    expectVisible();
    await act(async () => fail?.());
    expect(within(drawer).getByRole("alert").textContent).toBe(
      "Couldn't save the password to Keychain. Try again.",
    );
    expectVisible();
  });

  it("стирает пароль при закрытии и просит его заново при изменении", async () => {
    renderSection([stopped("rejected")]);
    const update = await screen.findByRole("button", {
      name: "Update password",
    });
    fireEvent.click(update);
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByLabelText<HTMLInputElement>("Username").value,
    ).toBe("robin");
    fill("Password", password);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(update));
    fireEvent.click(update);
    expect(
      (await screen.findByLabelText<HTMLInputElement>("Password")).value,
    ).toBe("");
    expect(saveButton().disabled).toBe(true);
  });

  it("заменяет сайт, если при изменении указали другой адрес", async () => {
    const { api } = renderSection([stopped("rejected")]);
    fireEvent.click(
      await screen.findByRole("button", { name: "Update password" }),
    );
    fillForm();
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith("ci"));
    await screen.findByText("wiki.example.test");
    expect(screen.queryByText("ci.example.test")).toBeNull();
  });

  it("включает сайт перед проверкой, если он выключен", async () => {
    const { api } = renderSection([login({ enabled: false })]);
    api.save.mockResolvedValueOnce({ ok: true });
    await openAddForm();
    fillForm({ loginUrl: "https://ci.example.test/login" });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.retry).toHaveBeenCalledWith("ci"));
    expect(api.setEnabled).toHaveBeenCalledWith("ci", true);
  });

  it.each<[InterfaceLanguage, string]>([
    [
      "en",
      "The password is stored in Keychain on this Mac. An agent with terminal access can read it from there. Don't save passwords for email, banks or Google.",
    ],
    [
      "ru",
      "Пароль хранится в Keychain на этом Mac. Агент с доступом к терминалу может прочитать его оттуда. Не сохраняй пароли от почты, банков и Google.",
    ],
  ])(
    "предупреждает, что агент может прочитать пароль: %s",
    async (language, text) => {
      renderSection([], { language });
      fireEvent.click(
        await screen.findByRole("button", {
          name: language === "ru" ? "Добавить сайт" : "Add site",
        }),
      );
      expect(
        within(await screen.findByRole("dialog")).getByText(text),
      ).toBeTruthy();
    },
  );

  it("подставляет логин, который пришёл после открытия формы", async () => {
    const { openForm, patch } = renderSection([login({ username: null })]);
    await screen.findByText("ci.example.test");
    act(() => openForm("https://ci.example.test/login"));
    const field = await screen.findByLabelText<HTMLInputElement>("Username");
    expect(field.value).toBe("");
    act(() => patch("ci", { username: "robin" }));
    expect(field.value).toBe("robin");
  });

  it.each(["sam", ""])(
    "не заменяет логин, который пользователь уже изменил: «%s»",
    async (typed) => {
      const { openForm, patch } = renderSection([login({ username: null })]);
      await screen.findByText("ci.example.test");
      act(() => openForm("https://ci.example.test/login"));
      const field = await screen.findByLabelText<HTMLInputElement>("Username");
      fill("Username", "s");
      fill("Username", typed);
      act(() => patch("ci", { username: "robin" }));
      expect(field.value).toBe(typed);
    },
  );

  it("берёт пароль из записи Keychain только после подтверждения", async () => {
    const { api, openForm } = renderSection([]);
    api.findInKeychain.mockResolvedValue({
      name: "ci.example.test",
      username: "robin",
    });
    await screen.findByText(/No sites yet/);
    act(() => openForm("https://ci.example.test/login?next=%2F"));
    await screen.findByText(/Found in Keychain: “ci\.example\.test”/);
    expect(api.findInKeychain).toHaveBeenCalledWith("https://ci.example.test");
    expect(screen.getByLabelText<HTMLInputElement>("Username").value).toBe(
      "robin",
    );
    expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe("");
    expect(api.save).not.toHaveBeenCalled();

    let finish: (() => void) | undefined;
    api.save.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: true });
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save and sign in" }));
    expect(
      await screen.findByText("If macOS asks, allow access to Keychain."),
    ).toBeTruthy();
    expect(api.save).toHaveBeenCalledWith({
      loginUrl: "https://ci.example.test/login?next=%2F",
      allowHttp: false,
      username: "robin",
      password: null,
    });
    await act(async () => finish?.());
  });

  it("предпочитает введённый пароль записи Keychain", async () => {
    const { api, openForm } = renderSection([]);
    api.findInKeychain.mockResolvedValue({ name: "ci", username: "robin" });
    await screen.findByText(/No sites yet/);
    act(() => openForm("https://ci.example.test/login"));
    await screen.findByText(/Found in Keychain/);
    fill("Password", password);
    fireEvent.click(screen.getByRole("button", { name: "Save and sign in" }));
    await waitFor(() =>
      expect(api.save).toHaveBeenCalledWith(
        expect.objectContaining({ password }),
      ),
    );
  });

  it("не предлагает запись Keychain для другого логина и другого сайта", async () => {
    const { api, openForm } = renderSection([]);
    api.findInKeychain.mockImplementation(async (loginUrl) =>
      loginUrl === "https://ci.example.test"
        ? { name: "ci.example.test", username: "robin" }
        : null,
    );
    await screen.findByText(/No sites yet/);
    act(() => openForm("https://ci.example.test/login"));
    await screen.findByText(/Found in Keychain/);
    fill("Username", "wren");
    expect(screen.queryByText(/Found in Keychain/)).toBeNull();
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Save and sign in",
      }).disabled,
    ).toBe(true);
    fill("Username", "robin");
    expect(screen.getByText(/Found in Keychain/)).toBeTruthy();
    fill("Sign-in page address", "https://wiki.example.test/login");
    expect(screen.queryByText(/Found in Keychain/)).toBeNull();
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Save and sign in",
      }).disabled,
    ).toBe(true);
    await waitFor(() =>
      expect(api.findInKeychain).toHaveBeenCalledWith(
        "https://wiki.example.test",
      ),
    );
  });

  it("оставляет ручной ввод, если поиск в Keychain не удался", async () => {
    const { api } = renderSection([]);
    api.findInKeychain.mockRejectedValue(new Error("unavailable"));
    await openAddForm();
    fillForm();
    await waitFor(() => expect(api.findInKeychain).toHaveBeenCalled());
    expect(saveButton().disabled).toBe(false);
  });

  it("открывается по запросу из CLI с адресом и не теряет начатый ввод", async () => {
    const { openForm } = renderSection([login()]);
    await screen.findByText("ci.example.test");
    act(() => openForm("https://wiki.example.test/in"));
    const address = await screen.findByLabelText<HTMLInputElement>(
      "Sign-in page address",
    );
    expect(address.value).toBe("https://wiki.example.test/in");
    fill("Password", password);
    act(() => openForm("https://stats.example.test/"));
    expect(address.value).toBe("https://wiki.example.test/in");
    expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe(
      password,
    );
  });
});
