import type { WebContents } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCodeStep, type CodeStep } from "../src/browser-logins/code-page.js";
import { KeychainError } from "../src/browser-logins/keychain.js";
import {
  fillLogin,
  inspectLoginPage,
  type FillOutcome,
  type PasswordForm,
} from "../src/browser-logins/login-page.js";
import {
  createLoginService,
  type SignInForm,
} from "../src/browser-logins/login-service.js";
import {
  createLoginStore,
  type LoginStore,
} from "../src/browser-logins/login-store.js";
import {
  hasEditedField,
  type PageForm,
  type SignInPage,
} from "../src/browser-logins/sign-in.js";

const files = vi.hoisted(() => new Map<string, string>());

vi.mock("node:fs/promises", () => ({
  mkdir: async () => undefined,
  readFile: async (file: string) => {
    const text = files.get(file);
    if (text === undefined)
      throw Object.assign(new Error("missing"), { code: "ENOENT" });
    return text;
  },
  rename: async (from: string, to: string) => {
    files.set(to, files.get(from) ?? "");
    files.delete(from);
  },
  rm: async (file: string) => {
    files.delete(file);
  },
  writeFile: async (file: string, text: string) => {
    files.set(file, text);
  },
}));

const origin = "https://ci.example.test";
const loginUrl = `${origin}/login`;
const password = 'п"а р🔑';

type Form = PageForm["form"];

interface FakeAddress {
  url: string;
  form: Form;
}

function createSite() {
  const site = {
    session: false,
    keepsSession: true,
    reachable: true,
    hangs: false,
    twoSteps: false,
    asksForCode: false,
    code: "246802",
    codes: [] as string[],
    codeOutcome: null as "unsupported" | "foreign-action" | null,
    submitsCodeItself: false,
    password,
    fillOutcome: null as FillOutcome | null,
    navigation: "navigated" as "navigated" | "idle" | "hangs",
    answerStatus: 200,
    blocks: null as "page" | "frame" | null,
    rejection: null as FakeAddress | null,
    afterSubmit: null as (() => void) | null,
    pages: new Map<string, Form>(),
    passwordForms: new Map<string, PasswordForm>(),
    posts: [] as Array<{ username: string; password: string }>,
    open(url: string): FakeAddress {
      const target = new URL(url);
      const fixed = site.pages.get(target.pathname);
      if (fixed) return { url, form: fixed };
      if (site.session) return { url, form: "none" };
      return {
        url: `${loginUrl}?from=${encodeURIComponent(target.pathname)}`,
        form: site.twoSteps ? "identifier" : "password",
      };
    },
  };
  return site;
}

type Site = ReturnType<typeof createSite>;

function answerInspection(address: FakeAddress, site: Site) {
  const { origin: pageOrigin, pathname } = new URL(address.url);
  return {
    origin: pageOrigin,
    form: address.form === "code" ? "none" : address.form,
    ...(address.form === "password"
      ? {
          passwordForm: site.passwordForms.get(pathname) ?? {
            field: "password",
            action: null,
          },
        }
      : {}),
  };
}

const never = () => new Promise<never>(() => {});

function createHiddenPages(site: Site) {
  const opened: Array<{ loads: string[]; closed: boolean }> = [];
  const origins: string[] = [];
  function openPage(pageOrigin: string): SignInPage {
    const record = { loads: [] as string[], closed: false };
    const blocked = { page: 0, frame: 0 };
    opened.push(record);
    origins.push(pageOrigin);
    let address: FakeAddress = { url: "about:blank", form: "none" };
    let typedCode = "";
    let navigated = false;
    function sendCode(): "submitted" {
      site.codes.push(typedCode);
      navigated = true;
      if (typedCode === site.code) {
        site.session = true;
        address = { url: `${origin}/welcome`, form: "none" };
      }
      return "submitted";
    }
    function answerCodeStep(input: CodeStep) {
      navigated = false;
      if (input.step === "find")
        return address.form === "code" ? "found" : "none";
      if (site.codeOutcome) return site.codeOutcome;
      if (input.step === "submit") return sendCode();
      typedCode = input.code;
      return site.submitsCodeItself ? sendCode() : "filled";
    }
    function answer(fn: unknown, input: unknown): unknown {
      if (fn === inspectLoginPage) return answerInspection(address, site);
      if (fn === runCodeStep) return answerCodeStep(input as CodeStep);
      if (fn !== fillLogin) throw new Error("unexpected page function");
      const values = input as Parameters<typeof fillLogin>[0];
      if (site.fillOutcome) return { outcome: site.fillOutcome };
      if (values.password === null) {
        address = { ...address, form: "password" };
        return { outcome: "submitted" };
      }
      site.posts.push({
        username: values.username,
        password: values.password,
      });
      if (site.blocks) {
        blocked[site.blocks] += 1;
        return { outcome: "submitted" };
      }
      if (site.asksForCode) address = { url: `${origin}/2fa`, form: "code" };
      else if (values.password === site.password) {
        site.session = site.keepsSession;
        address = { url: `${origin}/welcome`, form: "none" };
      } else if (site.rejection) address = site.rejection;
      site.afterSubmit?.();
      return { outcome: "submitted" };
    }
    return {
      async load(url) {
        record.loads.push(url);
        if (site.hangs) return never();
        if (!site.reachable) return "unreachable";
        address = site.open(url);
        return "loaded";
      },
      url: () => address.url,
      run: async <TInput, TResult>(
        fn: (input: TInput) => TResult,
        input: TInput,
      ) => answer(fn, input) as TResult,
      async waitForNavigation(timeoutMs) {
        if (site.navigation === "hangs") return never();
        if (typedCode !== "" && !navigated) {
          await new Promise((resolve) => setTimeout(resolve, timeoutMs));
          return "idle";
        }
        if (site.navigation === "navigated" && site.blocks === null)
          return "navigated";
        await new Promise((resolve) => setTimeout(resolve, timeoutMs));
        return "idle";
      },
      answerStatus: () => site.answerStatus,
      blockedRequests: () => ({ ...blocked }),
      close() {
        record.closed = true;
      },
    };
  }
  return { opened, origins, openPage };
}

describe("автовход на сохранённые сайты", () => {
  let site: Site;
  let hidden: ReturnType<typeof createHiddenPages>;
  let store: LoginStore;
  let service: ReturnType<typeof createLoginService>;
  let log: ReturnType<typeof vi.fn<(message: string) => void>>;
  let onSignInForm: ReturnType<typeof vi.fn<(form: SignInForm) => void>>;
  let keychainFails: boolean;
  let keychainDelay: number;
  let tabs: Map<WebContents, { loads: string[]; open(url: string): void }>;

  function createTab() {
    let address: FakeAddress = { url: "about:blank", form: "none" };
    const loads: string[] = [];
    const inspections: string[] = [];
    let edited = false;
    const webContents = {
      getURL: () => address.url,
      isDestroyed: () => false,
      executeJavaScriptInIsolatedWorld: async (
        _world: number,
        [script]: Array<{ code: string }>,
      ) => {
        if (script?.code.startsWith(`(${inspectLoginPage.toString()})`)) {
          inspections.push(address.url);
          return answerInspection(address, site);
        }
        if (script?.code.startsWith(`(${hasEditedField.toString()})`))
          return edited;
        if (script?.code.startsWith(`(${runCodeStep.toString()})`))
          return address.form === "code" ? "found" : "none";
        throw new Error("unexpected page function");
      },
    } as unknown as WebContents;
    const tab = {
      webContents,
      loads,
      inspections,
      url: () => address.url,
      request(url: string) {
        service.handleMainFrame({
          webContents,
          hostWebContentsId: 7,
          kind: "requested",
          url,
        });
      },
      settle(next: FakeAddress) {
        address = next;
        service.handleMainFrame({
          webContents,
          hostWebContentsId: 7,
          kind: "settled",
          url: next.url,
        });
      },
      type() {
        edited = true;
      },
      open(url: string) {
        tab.request(url);
        tab.settle(site.open(url));
      },
    };
    tabs.set(webContents, tab);
    return tab;
  }

  const save = (value = password, address = loginUrl) =>
    store.save({
      loginUrl: address,
      allowHttp: false,
      username: "robin",
      password: value,
    });
  const status = () => store.findByOrigin(origin)?.status;
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T12:00:00Z") });
    files.clear();
    site = createSite();
    hidden = createHiddenPages(site);
    log = vi.fn<(message: string) => void>();
    onSignInForm = vi.fn<(form: SignInForm) => void>();
    keychainFails = false;
    keychainDelay = 0;
    tabs = new Map();
    const items = new Map<string, string>();
    store = await createLoginStore({
      file: "/profile/browser-logins.json",
      log,
      keychain: {
        async read(_service, account) {
          if (keychainFails) throw new KeychainError("Keychain read failed");
          if (keychainDelay > 0)
            await new Promise((resolve) => setTimeout(resolve, keychainDelay));
          return items.get(account) ?? null;
        },
        async write(_service, account, secret) {
          items.set(account, secret);
        },
        async remove(_service, account) {
          items.delete(account);
        },
      },
    });
    service = createLoginService({
      store,
      openPage: hidden.openPage,
      loadInTab(webContents, url) {
        const tab = tabs.get(webContents);
        tab?.loads.push(url);
        tab?.open(url);
      },
      onSignInForm,
      now: Date.now,
      log,
    });
  });

  afterEach(() => {
    service.dispose();
    vi.useRealTimers();
  });

  describe("форма входа на несохранённом сайте", () => {
    const once = (value = password) =>
      service.signInOnce({
        loginUrl,
        allowHttp: false,
        username: "robin",
        password: value,
      });

    it("предлагает вход один раз за посещение и снова после выхода с сайта", async () => {
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(1_000);
      expect(onSignInForm.mock.calls).toEqual([
        [{ hostWebContentsId: 7, loginUrl: tab.url() }],
      ]);
      tab.open(loginUrl);
      await wait(1_000);
      expect(onSignInForm).toHaveBeenCalledTimes(1);

      tab.settle({ url: "https://wiki.example.test/", form: "none" });
      await wait(6_000);
      tab.open(loginUrl);
      await wait(1_000);
      expect(onSignInForm).toHaveBeenCalledTimes(2);
      expect(site.posts).toEqual([]);
    });

    it.each([
      ["страницы без формы", `${origin}/about`, "none"],
      ["формы регистрации", `${origin}/register`, "unsupported"],
      ["поля почты вне страницы входа", `${origin}/news`, "identifier"],
      ["внутренней страницы", "about:blank", "password"],
    ] as const)("молчит для %s", async (_name, url, form) => {
      createTab().settle({ url, form });
      await wait(6_000);
      expect(onSignInForm).not.toHaveBeenCalled();
    });

    it("предлагает вход, когда страница входа сначала просит только логин", async () => {
      createTab().settle({ url: loginUrl, form: "identifier" });
      await wait(1_000);
      expect(onSignInForm).toHaveBeenCalledTimes(1);
    });

    it("не мешает тому, кто уже заполняет форму", async () => {
      const tab = createTab();
      tab.type();
      tab.open(loginUrl);
      await wait(1_000);
      expect(onSignInForm).not.toHaveBeenCalled();
    });

    it("молчит для сохранённых сайтов и после отказа от предложений", async () => {
      await store.stopOffering(origin);
      createTab().open(loginUrl);
      await wait(1_000);
      await save("wrong");
      await store.setEnabled(store.list()[0].id, false);
      createTab().open(loginUrl);
      await wait(1_000);
      expect(onSignInForm).not.toHaveBeenCalled();
    });

    it("после сохранения и входа возвращает вкладку на запрошенный адрес", async () => {
      const tab = createTab();
      tab.request(`${origin}/job/42`);
      tab.request(loginUrl);
      tab.settle({ url: loginUrl, form: "password" });
      await wait(1_000);
      const login = await save();
      const result = service.retry(login.id);
      await wait(20_000);
      await expect(result).resolves.toBe("signed-in");
      expect(tab.loads).toEqual([`${origin}/job/42`]);
    });

    it("входит один раз без сохранения и возвращает вкладку", async () => {
      const tab = createTab();
      const other = createTab();
      tab.open(`${origin}/job/42`);
      other.settle({
        url: "https://wiki.example.test/login",
        form: "password",
      });
      await wait(1_000);
      const result = once();
      await wait(20_000);
      await expect(result).resolves.toEqual({ ok: true });
      expect(site.posts).toEqual([{ username: "robin", password }]);
      expect(tab.loads).toEqual([`${origin}/job/42`]);
      expect(other.loads).toEqual([]);
      expect(store.list()).toEqual([]);
      expect(hidden.opened.every((page) => page.closed)).toBe(true);
      expect(JSON.stringify([...files.values()])).not.toContain("robin");
    });

    it("открывает главную, если вкладку открыли прямо на странице входа", async () => {
      const tab = createTab();
      site.pages.set("/login", "password");
      tab.open(loginUrl);
      await wait(1_000);
      const result = once();
      await wait(20_000);
      await expect(result).resolves.toEqual({ ok: true });
      expect(tab.loads).toEqual([`${origin}/`]);
    });

    it("после выхода с сайта не возвращает вкладку на адрес выхода", async () => {
      const tab = createTab();
      tab.request(`${origin}/logout`);
      tab.settle({ url: loginUrl, form: "password" });
      await wait(1_000);
      const result = once();
      await wait(20_000);
      await expect(result).resolves.toEqual({ ok: true });
      expect(tab.loads).toHaveLength(1);
      expect(tab.loads[0]).not.toContain("logout");
    });

    it("называет причину неудачного разового входа и не трогает вкладку", async () => {
      const tab = createTab();
      tab.open(loginUrl);
      await wait(1_000);
      const rejected = once("wrong");
      await wait(20_000);
      await expect(rejected).resolves.toEqual({
        ok: false,
        reason: "rejected",
      });
      site.asksForCode = true;
      const code = once();
      await wait(6 * 60_000);
      await expect(code).resolves.toEqual({ ok: false, reason: "extra-step" });
      site.hangs = true;
      const hanging = once();
      await wait(40_000);
      await expect(hanging).resolves.toEqual({
        ok: false,
        reason: "not-confirmed",
      });
      expect(tab.loads).toEqual([]);
    });
  });

  describe("успешный вход", () => {
    it("сообщает подписчикам, пока идёт вход", async () => {
      await save();
      const [login] = store.list();
      const seen: boolean[] = [];
      const unsubscribe = service.subscribe(() =>
        seen.push(service.isSigningIn(login.id)),
      );
      expect(service.isSigningIn(login.id)).toBe(false);
      const result = service.signIn(origin);
      expect(service.isSigningIn(login.id)).toBe(true);
      await wait(20_000);
      await expect(result).resolves.toBe("signed-in");
      expect(seen).toEqual([true, false]);
      unsubscribe();
    });

    it("возвращает вкладку на запрошенный адрес после одной отправки", async () => {
      await save();
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(20_000);

      expect(site.posts).toEqual([{ username: "robin", password }]);
      expect(tab.loads).toEqual([`${origin}/job/42`]);
      expect(tab.url()).toBe(`${origin}/job/42`);
      expect(hidden.opened).toEqual([
        {
          loads: [
            `${origin}/job/42`,
            `${origin}/`,
            loginUrl,
            `${origin}/job/42`,
          ],
          closed: true,
        },
      ]);
      expect(hidden.origins).toEqual([origin]);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it("не принимает за запрошенный адрес страницу входа, на которую сайт перевёл скриптом", async () => {
      await save();
      const tab = createTab();
      tab.request(`${origin}/job/42`);
      tab.settle({ url: `${origin}/job/42`, form: "none" });
      await wait(1_000);
      tab.request(`${loginUrl}?from=%2Fjob%2F42`);
      tab.settle({ url: `${loginUrl}?from=%2Fjob%2F42`, form: "password" });
      await wait(20_000);

      expect(tab.loads).toEqual([`${origin}/job/42`]);
    });

    it("открывает корень сайта, если адрес запросили больше 15 секунд назад", async () => {
      await save();
      const tab = createTab();
      tab.request(`${origin}/job/42`);
      await wait(16_000);
      tab.settle({ url: loginUrl, form: "password" });
      await wait(20_000);

      expect(tab.loads).toEqual([`${origin}/`]);
    });

    it("отправляет форму один раз для двух вкладок в разных окнах", async () => {
      await save();
      const first = createTab();
      const second = createTab();
      first.open(`${origin}/job/42`);
      second.open(`${origin}/job/43`);
      await wait(20_000);

      expect(site.posts).toHaveLength(1);
      expect(first.loads).toEqual([`${origin}/job/42`]);
      expect(second.loads).toEqual([`${origin}/job/43`]);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it("не считает повтором вкладку, которая запросила страницу ещё до входа", async () => {
      await save();
      const slow = createTab();
      slow.request(`${origin}/job/43`);
      createTab().open(`${origin}/job/42`);
      await wait(14_000);
      expect(status()).toMatchObject({ state: "signed-in" });
      slow.settle({ url: `${loginUrl}?from=%2Fjob%2F43`, form: "password" });
      await wait(5_000);

      expect(slow.loads).toEqual([`${origin}/job/43`]);
      expect(site.posts).toHaveLength(1);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it("не трогает вкладку, которая ушла с формы во время входа", async () => {
      await save();
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(1_000);
      tab.request("https://news.example.test/");
      tab.settle({ url: "https://news.example.test/", form: "none" });
      await wait(20_000);

      expect(status()).toMatchObject({ state: "signed-in" });
      expect(tab.loads).toEqual([]);
    });

    it("проходит форму из двух шагов", async () => {
      await save();
      site.twoSteps = true;
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(20_000);

      expect(site.posts).toHaveLength(1);
      expect(tab.loads).toEqual([`${origin}/job/42`]);
    });

    it("отвечает агенту signed-in и второй раз в ту же минуту не отправляет форму", async () => {
      await save();
      const result = service.signIn(origin);
      await wait(20_000);
      await expect(result).resolves.toBe("signed-in");
      await expect(service.signIn(origin)).resolves.toBe("signed-in");
      await expect(service.signIn("https://other.example.test")).resolves.toBe(
        "not-saved",
      );
      expect(site.posts).toHaveLength(1);
    });
  });

  describe("отказ", () => {
    it("отправляет неверный пароль один раз и не трогает вкладку", async () => {
      await save("wrong");
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(20_000);
      expect(status()).toMatchObject({
        state: "needs-user",
        reason: "rejected",
      });

      tab.open(`${origin}/job/42`);
      createTab().open(`${origin}/`);
      await expect(service.signIn(origin)).resolves.toBe("needs-user");
      await wait(120_000);

      expect(site.posts).toHaveLength(1);
      expect(hidden.opened).toHaveLength(1);
      expect(tab.loads).toEqual([]);
    });

    it("считает отказом форму на запрошенном адресе после отправки", async () => {
      await save();
      site.keepsSession = false;
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(20_000);

      expect(site.posts).toHaveLength(1);
      expect(tab.loads).toEqual([]);
      expect(status()).toMatchObject({ reason: "rejected" });
    });

    it("зовёт пользователя, если код не ввели за 5 минут", async () => {
      await save();
      site.asksForCode = true;
      createTab().open(`${origin}/job/42`);
      await wait(6 * 60_000);

      expect(status()).toMatchObject({ reason: "extra-step" });
    });

    it.each(["no-form", "unsupported", "wrong-origin", "foreign-action"])(
      "останавливает вход, если форма не заполнена: %s",
      async (outcome) => {
        await save();
        site.fillOutcome = outcome as FillOutcome;
        createTab().open(`${origin}/job/42`);
        await wait(20_000);

        expect(status()).toMatchObject({
          state: "needs-user",
          reason: "no-form",
        });
        expect(site.posts).toHaveLength(0);
      },
    );

    it("не передаёт данные странице на другом адресе", async () => {
      await save();
      site.open = () => ({
        url: "https://ci.example.test:8443/login",
        form: "password",
      });
      const result = service.signIn(origin);
      await wait(20_000);

      await expect(result).resolves.toBe("needs-user");
      expect(site.posts).toHaveLength(0);
      expect(status()).toMatchObject({ reason: "no-form" });
    });

    it("зовёт пользователя, если Keychain не отдал пароль", async () => {
      await save();
      keychainFails = true;
      createTab().open(`${origin}/job/42`);
      await wait(1_000);

      expect(status()).toMatchObject({ reason: "keychain" });
      expect(hidden.opened).toHaveLength(0);
    });

    it.each([
      ["страница не сменилась", () => (site.navigation = "idle"), 20_000],
      ["вышло время", () => (site.navigation = "hangs"), 31_000],
      [
        "сайт пропал",
        () => (site.afterSubmit = () => (site.reachable = false)),
        20_000,
      ],
    ])(
      "останавливает вход после отправки пароля: %s",
      async (_name, prepare, ms) => {
        await save();
        prepare();
        const tab = createTab();
        tab.open(`${origin}/job/42`);
        await wait(ms);

        expect(site.posts).toHaveLength(1);
        expect(status()).toMatchObject({
          state: "needs-user",
          reason: "timeout",
        });
        expect(hidden.opened[0]?.closed).toBe(true);
        expect(tab.loads).toEqual([]);
      },
    );
  });

  describe("одноразовый код", () => {
    beforeEach(() => {
      site.asksForCode = true;
    });

    const request = () => service.codeRequests()[0];

    it("ждёт код дольше обычного предела, входит и возвращает вкладку", async () => {
      const login = await save();
      const changes = vi.fn();
      service.subscribe(changes);
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(4 * 60_000);

      expect(service.codeRequests()).toEqual([
        {
          id: expect.any(String),
          loginId: login.id,
          loginUrl,
          username: "robin",
          state: "waiting",
        },
      ]);
      expect(status()).toEqual({ state: "never" });
      expect(service.isSigningIn(login.id)).toBe(true);
      changes.mockClear();
      service.enterCode(request()?.id ?? "", " 246 802 ");
      await wait(0);
      expect(request()?.state).toBe("checking");
      expect(changes).toHaveBeenCalled();
      await wait(20_000);

      expect(site.codes).toEqual(["246802"]);
      expect(site.posts).toHaveLength(1);
      expect(service.codeRequests()).toEqual([]);
      expect(status()).toMatchObject({ state: "signed-in" });
      expect(tab.loads).toEqual([`${origin}/job/42`]);
      expect(hidden.opened.every((page) => page.closed)).toBe(true);
    });

    it("после неверного кода просит новый в том же запросе", async () => {
      await save();
      const result = service.signIn(origin);
      await wait(20_000);
      const id = request()?.id ?? "";
      service.enterCode(id, "111111");
      await wait(20_000);
      expect(request()).toMatchObject({ id, state: "rejected" });
      service.enterCode(id, "246-802");
      await wait(20_000);

      await expect(result).resolves.toBe("signed-in");
      expect(site.codes).toEqual(["111111", "246802"]);
      expect(site.posts).toHaveLength(1);
    });

    it("не отправляет код второй раз, если страница отправила его сама", async () => {
      await save();
      site.submitsCodeItself = true;
      const result = service.signIn(origin);
      await wait(20_000);
      service.enterCode(request()?.id ?? "", site.code);
      await wait(20_000);

      await expect(result).resolves.toBe("signed-in");
      expect(site.codes).toEqual([site.code]);
    });

    it("отмена останавливает вход и освобождает ручной", async () => {
      const login = await save();
      const result = service.signIn(origin);
      await wait(20_000);
      await service.cancelCode(request()?.id ?? "");
      expect(status()).toMatchObject({ reason: "extra-step" });
      await expect(result).resolves.toBe("needs-user");
      expect(service.codeRequests()).toEqual([]);
      expect(hidden.opened[0]?.closed).toBe(true);

      service.beginManualSignIn(login.id);
      createTab().open(loginUrl);
      await wait(20_000);
      expect(site.posts).toHaveLength(1);
      expect(service.codeRequests()).toEqual([]);
    });

    it("считает 5 минут от первого вопроса", async () => {
      await save();
      const result = service.signIn(origin);
      await wait(4 * 60_000);
      service.enterCode(request()?.id ?? "", "111111");
      await wait(20_000);
      expect(request()?.state).toBe("rejected");
      await wait(60_000);

      await expect(result).resolves.toBe("needs-user");
      expect(service.codeRequests()).toEqual([]);
    });

    it.each(["unsupported", "foreign-action"] as const)(
      "останавливает вход, если код некуда ввести: %s",
      async (outcome) => {
        await save();
        site.codeOutcome = outcome;
        const result = service.signIn(origin);
        await wait(20_000);
        service.enterCode(request()?.id ?? "", site.code);
        await wait(20_000);

        await expect(result).resolves.toBe("needs-user");
        expect(status()).toMatchObject({ reason: "extra-step" });
        expect(site.codes).toEqual([]);
      },
    );

    it("не спрашивает код для страницы на другом адресе", async () => {
      await save();
      site.asksForCode = false;
      site.rejection = { url: "https://sso.example.test/2fa", form: "code" };
      site.password = "other";
      const result = service.signIn(origin);
      await wait(20_000);

      await expect(result).resolves.toBe("needs-user");
      expect(service.codeRequests()).toEqual([]);
      expect(status()).toMatchObject({ reason: "extra-step" });
    });

    it("просит код и при разовом входе", async () => {
      const result = service.signInOnce({
        loginUrl,
        allowHttp: false,
        username: "robin",
        password,
      });
      await wait(20_000);
      expect(request()).toMatchObject({ loginId: null, username: "robin" });
      service.enterCode(request()?.id ?? "", site.code);
      await wait(20_000);

      await expect(result).resolves.toEqual({ ok: true });
      expect(store.list()).toEqual([]);
    });

    it("выключение сайта закрывает запрос", async () => {
      const login = await save();
      const result = service.signIn(origin);
      await wait(20_000);
      await store.setEnabled(login.id, false);
      await wait(0);

      await expect(result).resolves.toBe("needs-user");
      expect(service.codeRequests()).toEqual([]);
      expect(hidden.opened[0]?.closed).toBe(true);
    });

    it("не пишет код в журнал", async () => {
      await save();
      void service.signIn(origin);
      await wait(20_000);
      service.enterCode(request()?.id ?? "", "111111");
      await wait(20_000);
      await service.cancelCode(request()?.id ?? "");
      expect(log).toHaveBeenCalled();
      expect(JSON.stringify(log.mock.calls)).not.toContain("111111");
      expect([...files.values()].join()).not.toContain("111111");
    });
  });

  describe("ответ на отправку", () => {
    it.each(["page", "frame"] as const)(
      "отменённая отправка на чужой адрес – это дополнительный шаг: %s",
      async (kind) => {
        await save();
        site.blocks = kind;
        const tab = createTab();
        tab.open(`${origin}/job/42`);
        await wait(20_000);

        expect(site.posts).toHaveLength(1);
        expect(status()).toMatchObject({
          state: "needs-user",
          reason: "extra-step",
        });
        expect(tab.loads).toEqual([]);
      },
    );

    it.each([401, 403])(
      "ответ %s – отказ, даже если формы нет, а корень открыт",
      async (code) => {
        await save("wrong");
        site.pages.set("/", "none");
        site.rejection = { url: `${origin}/session`, form: "none" };
        site.answerStatus = code;
        const result = service.signIn(origin);
        await wait(20_000);

        await expect(result).resolves.toBe("needs-user");
        expect(status()).toMatchObject({ reason: "rejected" });
      },
    );

    it("форма, которая осталась через 10 секунд после отправки, – отказ", async () => {
      await save("wrong");
      site.navigation = "idle";
      const result = service.signIn(origin);
      await wait(10_000);
      expect(site.posts).toHaveLength(1);
      expect(status()).toEqual({ state: "never" });
      await wait(1_000);

      await expect(result).resolves.toBe("needs-user");
      expect(status()).toMatchObject({ reason: "rejected" });
    });
  });

  describe("сайт с открытым корнем и отказом без формы", () => {
    beforeEach(() => {
      site.pages.set("/", "none");
      site.rejection = { url: `${origin}/session`, form: "none" };
    });

    async function signInWithoutEvidence() {
      const result = service.signIn(origin);
      await wait(20_000);
      await expect(result).resolves.toBe("signed-in");
      expect(status()).toMatchObject({ state: "signed-in" });
      await wait(61_000);
    }

    it("без доказательств отправляет пароль один раз, а затем зовёт пользователя", async () => {
      await save("wrong");
      await signInWithoutEvidence();
      const result = service.signIn(origin);
      await wait(20_000);

      await expect(result).resolves.toBe("needs-user");
      expect(status()).toMatchObject({ reason: "repeated" });
      const tab = createTab();
      tab.open(loginUrl);
      await wait(20_000);
      expect(site.posts).toHaveLength(1);
      expect(tab.loads).toEqual([]);
    });

    it("адрес, который привёл вкладку к форме, показывает отказ", async () => {
      await save("wrong");
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(20_000);

      expect(site.posts).toHaveLength(1);
      expect(status()).toMatchObject({ reason: "rejected" });
      expect(tab.loads).toEqual([]);
    });

    it("вход с доказательством снимает отметку", async () => {
      await save();
      await signInWithoutEvidence();
      site.session = false;
      createTab().open(`${origin}/job/42`);
      await wait(70_000);
      expect(site.posts).toHaveLength(2);
      expect(status()).toMatchObject({ state: "signed-in" });

      site.session = false;
      await signInWithoutEvidence();
      expect(site.posts).toHaveLength(3);
    });

    it("retry снимает отметку", async () => {
      const login = await save();
      await signInWithoutEvidence();
      site.session = false;
      const result = service.retry(login.id);
      await wait(20_000);

      await expect(result).resolves.toBe("signed-in");
      expect(site.posts).toHaveLength(2);
    });

    it("новое сохранение снимает отметку", async () => {
      await save();
      await signInWithoutEvidence();
      site.session = false;
      await save();
      await signInWithoutEvidence();

      expect(site.posts).toHaveLength(2);
    });
  });

  describe("форма внутри сервиса, в который уже вошли", () => {
    const connection = `${origin}/connections/new`;

    it("не уводит вкладку с формы пароля одностраничного сервиса", async () => {
      await save();
      site.session = true;
      site.pages.set("/login", "none");
      site.pages.set("/connections/new", "password");
      const tab = createTab();
      tab.open(`${origin}/home`);
      await wait(20_000);
      tab.settle({ url: connection, form: "password" });
      await wait(40_000);

      expect(tab.loads).toEqual([]);
      expect(site.posts).toHaveLength(0);
      expect(hidden.opened.at(-1)?.loads).toEqual([connection]);

      const checks = hidden.opened.length;
      tab.settle({ url: connection, form: "password" });
      await wait(10_000);
      expect(hidden.opened).toHaveLength(checks);
    });

    it("не уводит вкладку с такой формы и после отправки пароля", async () => {
      await save();
      site.pages.set("/connections/new", "password");
      const tab = createTab();
      tab.open(`${origin}/home`);
      await wait(70_000);
      expect(site.posts).toHaveLength(1);
      site.session = false;
      const loads = tab.loads.length;
      tab.settle({ url: connection, form: "password" });
      await wait(30_000);

      expect(site.posts).toHaveLength(2);
      expect(tab.loads).toHaveLength(loads);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it("возвращает вкладку со старой формой, если вход уже выполнен", async () => {
      await save();
      const tab = createTab();
      tab.request(`${origin}/job/42`);
      tab.settle({ url: `${loginUrl}?from=%2Fjob%2F42`, form: "password" });
      site.session = true;
      await wait(20_000);

      expect(site.posts).toHaveLength(0);
      expect(tab.loads).toEqual([`${origin}/job/42`]);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it("не уводит вкладку, которая во время проверки перешла на другую форму", async () => {
      await save();
      site.pages.set("/connections/new", "password");
      const tab = createTab();
      tab.request(`${origin}/job/42`);
      tab.settle({ url: `${loginUrl}?from=%2Fjob%2F42`, form: "password" });
      site.session = true;
      await wait(2_000);
      tab.settle({ url: connection, form: "password" });
      await wait(20_000);

      expect(site.posts).toHaveLength(0);
      expect(tab.loads).toEqual([]);
      expect(tab.url()).toBe(connection);
    });

    it("не уводит вкладку, в которой пользователь печатает", async () => {
      await save();
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(1_000);
      tab.type();
      await wait(20_000);

      expect(site.posts).toHaveLength(1);
      expect(status()).toMatchObject({ state: "signed-in" });
      expect(tab.loads).toEqual([]);
    });
  });

  describe("сайт сохранён по корню, а форма входа видна всегда", () => {
    const rootUrl = `${origin}/`;
    const signInUrl = (from: string) =>
      `${loginUrl}?from=${encodeURIComponent(from)}`;

    beforeEach(async () => {
      site.pages.set("/login", "password");
      await save(password, rootUrl);
    });

    function openWithScript(
      tab: ReturnType<typeof createTab>,
      path: string,
    ): void {
      tab.request(`${origin}${path}`);
      tab.settle({ url: `${origin}${path}`, form: "none" });
      tab.request(signInUrl(path));
      tab.settle({ url: signInUrl(path), form: "password" });
    }

    it.each([
      ["корень", "/"],
      ["запрошенный адрес", "/job/42"],
    ])("прямой переход: вкладка открывает %s", async (_name, path) => {
      const tab = createTab();
      tab.open(`${origin}${path}`);
      await wait(25_000);

      expect(site.posts).toHaveLength(1);
      expect(tab.loads).toEqual([`${origin}${path}`]);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it.each([
      ["корень", "/"],
      ["запрошенный адрес", "/job/42"],
    ])("переход скриптом: вкладка открывает %s", async (_name, path) => {
      const tab = createTab();
      openWithScript(tab, path);
      await wait(25_000);

      expect(site.posts).toHaveLength(1);
      expect(tab.loads).toEqual([`${origin}${path}`]);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it.each([
      ["прямой переход", false],
      ["переход скриптом", true],
    ])(
      "вторая вкладка пользуется недавним входом: %s",
      async (_name, script) => {
        const slow = createTab();
        const second = `${origin}/job/43`;
        slow.request(second);
        if (script) {
          slow.settle({ url: second, form: "none" });
          slow.request(signInUrl("/job/43"));
        }
        createTab().open(`${origin}/job/42`);
        await wait(12_000);
        expect(status()).toMatchObject({ state: "signed-in" });
        slow.settle({ url: signInUrl("/job/43"), form: "password" });
        await wait(8_000);

        expect(site.posts).toHaveLength(1);
        expect(slow.loads).toEqual([second]);
        expect(status()).toMatchObject({ state: "signed-in" });
      },
    );

    it("обновление страницы входа не делает её адресом возврата", async () => {
      const tab = createTab();
      openWithScript(tab, "/job/42");
      tab.request(signInUrl("/job/42"));
      tab.settle({ url: signInUrl("/job/42"), form: "password" });
      await wait(25_000);

      expect(tab.loads).toEqual([`${origin}/job/42`]);
    });

    it("вторая вкладка с корнем пользуется недавним входом", async () => {
      const slow = createTab();
      slow.request(rootUrl);
      createTab().open(`${origin}/job/42`);
      await wait(12_000);
      slow.settle({ url: signInUrl("/"), form: "password" });
      await wait(8_000);

      expect(site.posts).toHaveLength(1);
      expect(slow.loads).toEqual([rootUrl]);
    });

    it("вкладка остаётся на другой форме пароля этого сайта", async () => {
      const connection = `${origin}/connections/new`;
      site.pages.set("/connections/new", "password");
      const inside = createTab();
      const requested = createTab();
      requested.request(connection);
      createTab().open(`${origin}/job/42`);
      await wait(12_000);
      expect(status()).toMatchObject({ state: "signed-in" });
      inside.settle({ url: connection, form: "password" });
      requested.settle({ url: connection, form: "password" });
      await wait(12_000);

      expect(site.posts).toHaveLength(1);
      expect(inside.loads).toEqual([]);
      expect(requested.loads).toEqual([]);
      expect(status()).toMatchObject({ state: "signed-in" });
    });
  });

  describe("страница входа делит путь с другими страницами", () => {
    const page = (query: string) => `${origin}/index.php?${query}`;

    beforeEach(async () => {
      site.open = (url) => {
        if (url === `${origin}/` && !site.session)
          return { url: page("action=login"), form: "password" };
        return {
          url,
          form:
            site.session && !url.includes("action=login") ? "none" : "password",
        };
      };
      await save(password, `${origin}/`);
    });

    it("вкладка возвращается на запрошенную страницу", async () => {
      const tab = createTab();
      tab.open(page("topic=5"));
      await wait(25_000);

      expect(site.posts).toHaveLength(1);
      expect(tab.loads).toEqual([page("topic=5")]);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it("вторая вкладка возвращается на свою страницу после недавнего входа", async () => {
      const slow = createTab();
      slow.request(page("topic=6"));
      createTab().open(page("topic=5"));
      await wait(15_000);
      expect(status()).toMatchObject({ state: "signed-in" });
      slow.settle({ url: page("topic=6"), form: "password" });
      await wait(15_000);

      expect(site.posts).toHaveLength(1);
      expect(slow.loads).toEqual([page("topic=6")]);
    });

    it("вкладка со страницы входа открывает корень", async () => {
      const tab = createTab();
      tab.open(page("action=login"));
      await wait(25_000);

      expect(site.posts).toHaveLength(1);
      expect(tab.loads).toEqual([`${origin}/`]);
    });
  });

  describe("форма пароля на запрошенном адресе", () => {
    const requested = `${origin}/credentials/new`;

    beforeEach(async () => {
      site.session = true;
      site.pages.set("/login", "password");
      site.pages.set("/credentials/new", "password");
      site.passwordForms.set("/login", {
        field: "j_password",
        action: "j_spring_security_check",
      });
      await save();
    });

    it.each<[string, PasswordForm]>([
      [
        "другое имя поля",
        { field: "secret", action: "j_spring_security_check" },
      ],
      ["другой action", { field: "j_password", action: "createCredentials" }],
      ["другое имя поля без action", { field: "secret", action: null }],
    ])(
      "не отправляет пароль и не останавливает вход: %s",
      async (_name, form) => {
        site.passwordForms.set("/credentials/new", form);
        const tab = createTab();
        tab.open(requested);
        await wait(25_000);

        expect(site.posts).toHaveLength(0);
        expect(status()).toEqual({ state: "never" });
        expect(log).not.toHaveBeenCalled();
        expect(tab.loads).toEqual([]);
        expect(hidden.opened).toMatchObject([{ closed: true }]);
      },
    );

    const ownForm = { field: "secret", action: "createCredentials" };

    it("не отправляет пароль после перехода внутри страницы", async () => {
      site.passwordForms.set("/credentials/new", ownForm);
      const tab = createTab();
      tab.open(`${origin}/home`);
      await wait(6_000);
      for (let visit = 0; visit < 2; visit += 1) {
        tab.settle({ url: requested, form: "password" });
        await wait(70_000);
      }

      expect(site.posts).toHaveLength(0);
      expect(status()).toEqual({ state: "never" });
      expect(log).not.toHaveBeenCalled();
      expect(tab.loads).toEqual([]);
    });

    it("не отправляет пароль, если форму в диалоге видно только во вкладке", async () => {
      site.passwordForms.set("/board/7", ownForm);
      const tab = createTab();
      tab.request(`${origin}/board/7`);
      tab.settle({ url: `${origin}/board/7`, form: "password" });
      await wait(25_000);

      expect(site.posts).toHaveLength(0);
      expect(status()).toEqual({ state: "never" });
      expect(tab.loads).toEqual([]);
    });

    it.each([
      ["во время входа", 1_000],
      ["после недавнего входа", 15_000],
    ])(
      "не перезагружает вторую вкладку с другой формой: %s",
      async (_name, delay) => {
        site.session = false;
        site.passwordForms.set("/board/7", ownForm);
        const second = createTab();
        second.request(`${origin}/board/7`);
        const first = createTab();
        first.open(`${origin}/job/42`);
        await wait(delay);
        second.settle({ url: `${origin}/board/7`, form: "password" });
        await wait(25_000);

        expect(site.posts).toHaveLength(1);
        expect(status()).toMatchObject({ state: "signed-in" });
        expect(first.loads).toEqual([`${origin}/job/42`]);
        expect(second.loads).toEqual([]);
      },
    );

    it("не отправляет пароль на втором шаге, если форма другая", async () => {
      site.pages.set("/login", "identifier");
      site.passwordForms.set("/credentials/new", {
        field: "secret",
        action: null,
      });
      createTab().open(requested);
      await wait(25_000);

      expect(site.posts).toHaveLength(0);
      expect(status()).toEqual({ state: "never" });
    });

    it("входит, когда сервис рисует ту же форму на запрошенном адресе", async () => {
      site.session = false;
      site.passwordForms.clear();
      site.open = (url) =>
        site.session ? { url, form: "none" } : { url, form: "password" };
      site.pages.clear();
      const tab = createTab();
      tab.open(`${origin}/board/7`);
      await wait(25_000);

      expect(site.posts).toHaveLength(1);
      expect(status()).toMatchObject({ state: "signed-in" });
      expect(tab.loads).toEqual([`${origin}/board/7`]);
    });

    it("входит, когда action есть только у одной из одинаковых форм", async () => {
      site.session = false;
      site.pages.delete("/credentials/new");
      site.open = (url) =>
        site.session ? { url, form: "none" } : { url, form: "password" };
      site.passwordForms.set("/board/7", { field: "j_password", action: null });
      const tab = createTab();
      tab.open(`${origin}/board/7`);
      await wait(25_000);

      expect(site.posts).toHaveLength(1);
      expect(tab.loads).toEqual([`${origin}/board/7`]);
    });
  });

  describe("выход из сервиса", () => {
    it.each([
      "logout",
      "log-out",
      "signout",
      "sign-out",
      "logoff",
      "log_out",
      "LogOut",
    ])("не открывает /%s после входа", async (segment) => {
      await save();
      const tab = createTab();
      tab.open(`${origin}/account/${segment}`);
      await wait(20_000);

      expect(site.posts).toHaveLength(1);
      expect(status()).toMatchObject({ state: "signed-in" });
      expect(tab.loads).toEqual([`${origin}/`]);
      expect(hidden.opened.flatMap((page) => page.loads)).not.toContain(
        `${origin}/account/${segment}`,
      );
    });

    it("похожий адрес остаётся запрошенным", async () => {
      await save();
      const tab = createTab();
      tab.open(`${origin}/logout-report`);
      await wait(20_000);

      expect(tab.loads).toEqual([`${origin}/logout-report`]);
    });

    it("форму на запрошенном адресе проверяет по корню", async () => {
      await save();
      site.pages.set("/leave", "password");
      const tab = createTab();
      tab.open(`${origin}/leave`);
      await wait(20_000);

      expect(site.posts).toHaveLength(1);
      expect(status()).toMatchObject({ state: "signed-in" });
      expect(tab.loads).toEqual([`${origin}/`]);
    });

    it("без доказательства от корня форма на запрошенном адресе – отказ", async () => {
      await save();
      site.pages.set("/", "none");
      site.pages.set("/leave", "password");
      const tab = createTab();
      tab.open(`${origin}/leave`);
      await wait(20_000);

      expect(site.posts).toHaveLength(1);
      expect(status()).toMatchObject({ reason: "rejected" });
      expect(tab.loads).toEqual([]);
    });
  });

  describe("повтор формы после входа", () => {
    it("через 59 секунд зовёт пользователя", async () => {
      await save();
      const result = service.signIn(origin);
      await wait(4_500);
      await result;
      expect(status()).toMatchObject({ state: "signed-in", at: Date.now() });
      site.session = false;
      await wait(59_000 - 250);
      createTab().open(`${origin}/job/42`);
      await wait(250);

      expect(status()).toMatchObject({
        state: "needs-user",
        reason: "repeated",
      });
      expect(site.posts).toHaveLength(1);
    });

    describe("форма, которая получила пароль, известна", () => {
      const signInForm = { field: "j_password", action: "session" };

      beforeEach(async () => {
        site.passwordForms.set("/login", signInForm);
        site.pages.set("/credentials/new", "password");
        await save();
        const result = service.signIn(origin);
        await wait(20_000);
        await expect(result).resolves.toBe("signed-in");
      });

      it.each<[string, PasswordForm]>([
        ["поле", { field: "secret", action: "session" }],
        ["action", { field: "j_password", action: "createCredentials" }],
      ])(
        "другая форма пароля не останавливает вход: %s",
        async (_name, form) => {
          site.passwordForms.set("/credentials/new", form);
          const before = status();
          const checks = hidden.opened.length;
          const tab = createTab();
          tab.open(`${origin}/credentials/new`);
          await wait(20_000);

          expect(status()).toEqual(before);
          expect(log).not.toHaveBeenCalled();
          expect(site.posts).toHaveLength(1);
          expect(tab.loads).toEqual([]);

          tab.open(`${origin}/credentials/new`);
          await wait(20_000);
          expect(hidden.opened).toHaveLength(checks);
          expect(status()).toEqual(before);
        },
      );

      it("такая же форма на другом адресе зовёт пользователя", async () => {
        site.passwordForms.set("/credentials/new", { ...signInForm });
        createTab().open(`${origin}/credentials/new`);
        await wait(1_000);

        expect(status()).toMatchObject({
          state: "needs-user",
          reason: "repeated",
        });
        expect(site.posts).toHaveLength(1);
      });
    });

    it("через 61 секунду входит снова", async () => {
      await save();
      const result = service.signIn(origin);
      await wait(4_500);
      await result;
      site.session = false;
      await wait(61_000);
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(20_000);

      expect(site.posts).toHaveLength(2);
      expect(tab.loads).toEqual([`${origin}/job/42`]);
      expect(status()).toMatchObject({ state: "signed-in" });
    });
  });

  describe("вход не состоялся по внешней причине", () => {
    it.each([
      ["сайт не отвечает", () => (site.reachable = false)],
      ["загрузка зависла", () => (site.hangs = true)],
    ])("состояние не меняется: %s", async (_name, prepare) => {
      await save();
      prepare();
      const tab = createTab();
      tab.request(`${origin}/job/42`);
      tab.settle({ url: loginUrl, form: "password" });
      await wait(31_000);

      expect(hidden.opened).toMatchObject([{ closed: true }]);
      expect(status()).toEqual({ state: "never" });
      expect(tab.loads).toEqual([]);
    });

    it.each([
      ["до отправки", () => (site.hangs = true)],
      ["после отправки", () => (site.navigation = "hangs")],
    ])("закрытие Pult не меняет состояние: %s", async (_name, prepare) => {
      await save();
      prepare();
      const tab = createTab();
      tab.request(`${origin}/job/42`);
      tab.settle({ url: loginUrl, form: "password" });
      await wait(2_000);
      service.dispose();
      expect(hidden.opened).toMatchObject([{ closed: true }]);
      await wait(60_000);

      expect(status()).toEqual({ state: "never" });
      expect(site.posts).toHaveLength(site.hangs ? 0 : 1);
      await expect(service.signIn(origin)).resolves.toBe("needs-user");
      expect(hidden.opened).toHaveLength(1);
    });

    it("отключение после отправки зовёт пользователя и не даёт отправить пароль снова", async () => {
      const { id } = await save();
      site.navigation = "hangs";
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(2_000);
      expect(site.posts).toHaveLength(1);
      await store.setEnabled(id, false);
      await wait(1_000);
      await store.setEnabled(id, true);

      expect(status()).toMatchObject({
        state: "needs-user",
        reason: "timeout",
      });
      site.navigation = "navigated";
      tab.open(`${origin}/job/42`);
      await wait(20_000);
      await expect(service.signIn(origin)).resolves.toBe("needs-user");
      expect(site.posts).toHaveLength(1);
    });

    it("отключение до отправки не меняет состояние", async () => {
      const { id } = await save();
      site.hangs = true;
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(2_000);
      await store.setEnabled(id, false);
      await wait(1_000);

      expect(hidden.opened).toMatchObject([{ closed: true }]);
      expect(site.posts).toHaveLength(0);
      expect(status()).toEqual({ state: "never" });
    });
  });

  describe("на странице входа нет формы", () => {
    beforeEach(() => {
      site.pages.set("/login", "none");
    });

    it("считает вход выполненным, если формы нет и на запрошенном адресе", async () => {
      await save();
      site.session = true;
      const result = service.signIn(origin);
      await wait(20_000);

      await expect(result).resolves.toBe("signed-in");
      expect(site.posts).toHaveLength(0);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it("не трогает постороннюю форму и минуту не проверяет её адрес", async () => {
      await save();
      site.pages.set("/confirm", "password");
      const tab = createTab();
      tab.open(`${origin}/confirm`);
      await wait(20_000);
      expect(hidden.opened).toHaveLength(1);
      expect(status()).toEqual({ state: "never" });
      expect(tab.loads).toEqual([]);

      tab.open(`${origin}/confirm`);
      await wait(20_000);
      expect(hidden.opened).toHaveLength(1);

      await wait(60_000);
      tab.open(`${origin}/confirm`);
      await wait(20_000);
      expect(hidden.opened).toHaveLength(2);
      expect(site.posts).toHaveLength(0);
    });
  });

  describe("какие страницы начинают вход", () => {
    it("поле логина – только по адресу страницы входа", async () => {
      await save();
      site.pages.set("/subscribe", "identifier");
      site.pages.set("/login", "identifier");
      const tab = createTab();
      tab.open(`${origin}/subscribe`);
      await wait(20_000);
      expect(hidden.opened).toHaveLength(0);

      tab.open(`${loginUrl}?next=1`);
      await wait(1_000);
      expect(hidden.opened).toHaveLength(1);
    });

    it("форма, которую страница показала позже загрузки, тоже считается", async () => {
      await save();
      const tab = createTab();
      const address: FakeAddress = { url: loginUrl, form: "none" };
      tab.request(loginUrl);
      tab.settle(address);
      await wait(2_000);
      address.form = "password";
      await wait(20_000);

      expect(site.posts).toHaveLength(1);
    });

    it("выключенный сайт и сайт без записи не открывают скрытое окно", async () => {
      const login = await save();
      await store.setEnabled(login.id, false);
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      service.beginManualSignIn(login.id);
      tab.settle({ url: `${origin}/`, form: "none" });
      expect(tab.inspections).toEqual([]);
      tab.settle({ url: "https://other.example.test/", form: "password" });
      await expect(service.signIn(origin)).resolves.toBe("needs-user");
      await expect(service.retry(login.id)).resolves.toBe("needs-user");
      await wait(20_000);

      expect(hidden.opened).toHaveLength(0);
    });
  });

  describe("действия пользователя", () => {
    async function stopSite() {
      const login = await save("wrong");
      const result = service.signIn(origin);
      await wait(20_000);
      await result;
      expect(status()).toMatchObject({ reason: "rejected" });
      return login;
    }

    it("retry снимает остановку и входит один раз при двух нажатиях", async () => {
      const login = await stopSite();
      site.password = "wrong";
      const results = [service.retry(login.id), service.retry(login.id)];
      await wait(20_000);

      await expect(Promise.all(results)).resolves.toEqual([
        "signed-in",
        "signed-in",
      ]);
      expect(site.posts).toHaveLength(2);
      expect(status()).toMatchObject({ state: "signed-in" });
      await expect(service.retry("missing")).resolves.toBe("not-saved");
    });

    it("ручной вход снимает остановку без отправки пароля", async () => {
      const login = await stopSite();
      service.beginManualSignIn(login.id);
      const tab = createTab();
      tab.open(loginUrl);
      await wait(10_000);
      expect(status()).toMatchObject({ reason: "rejected" });
      site.session = true;
      tab.open(`${origin}/`);
      await wait(20_000);

      expect(status()).toMatchObject({ state: "signed-in" });
      expect(site.posts).toHaveLength(1);
      expect(hidden.opened.at(-1)).toEqual({
        loads: [`${origin}/`],
        closed: true,
      });
    });

    it("страница сброса пароля остановку не снимает, а вход после неё снимает", async () => {
      const login = await stopSite();
      service.beginManualSignIn(login.id);
      site.pages.set("/reset", "none");
      const tab = createTab();
      tab.open(`${origin}/reset`);
      await wait(6_000);
      expect(status()).toMatchObject({ reason: "rejected" });

      site.session = true;
      tab.open(`${origin}/`);
      await wait(20_000);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it.each([
      ["сразу", 0],
      ["через 61 секунду", 61_000],
    ])(
      "после ручного входа отклонённый пароль не уходит снова: %s",
      async (_name, delay) => {
        site.pages.set("/", "none");
        site.pages.set("/reset", "none");
        const login = await stopSite();
        service.beginManualSignIn(login.id);
        const tab = createTab();
        tab.open(`${origin}/reset`);
        await wait(8_000);
        expect(status()).toMatchObject({ state: "signed-in" });

        await wait(delay);
        tab.open(loginUrl);
        await wait(20_000);

        expect(site.posts).toHaveLength(1);
        expect(status()).toMatchObject({
          state: "needs-user",
          reason: "repeated",
        });
        expect(tab.loads).toEqual([]);
      },
    );

    it("страница с кодом остановку не снимает", async () => {
      const login = await stopSite();
      service.beginManualSignIn(login.id);
      site.pages.set("/2fa", "code");
      createTab().open(`${origin}/2fa`);
      await wait(20_000);

      expect(status()).toMatchObject({ reason: "rejected" });
      expect(hidden.opened).toHaveLength(1);
    });

    it("вход, который закончился во время проверки корня, тоже засчитывается", async () => {
      const login = await stopSite();
      service.beginManualSignIn(login.id);
      site.pages.set("/reset", "none");
      site.hangs = true;
      const tab = createTab();
      tab.open(`${origin}/reset`);
      await wait(6_000);
      expect(hidden.opened).toHaveLength(2);

      site.hangs = false;
      site.session = true;
      tab.open(`${origin}/`);
      await wait(20_000);
      expect(hidden.opened).toHaveLength(2);
      await wait(20_000);

      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it("наблюдение за ручным входом длится 10 минут", async () => {
      const login = await stopSite();
      service.beginManualSignIn(login.id);
      await wait(10 * 60_000);
      site.session = true;
      createTab().open(`${origin}/`);
      await wait(20_000);

      expect(status()).toMatchObject({ reason: "rejected" });
      expect(hidden.opened).toHaveLength(1);
    });
  });

  describe("изменения записи во время входа", () => {
    it("отказ старого пароля не попадает в заново сохранённую запись", async () => {
      const login = await save("wrong");
      site.navigation = "hangs";
      const old = service.signIn(origin);
      await wait(1_000);
      expect(site.posts).toHaveLength(1);
      await save();
      site.navigation = "navigated";
      const fresh = service.retry(login.id);
      await wait(20_000);

      await expect(old).resolves.toBe("needs-user");
      await expect(fresh).resolves.toBe("signed-in");
      expect(site.posts.map((post) => post.password)).toEqual([
        "wrong",
        password,
      ]);
      expect(status()).toMatchObject({ state: "signed-in" });
    });

    it("после удаления записи пароль не отправляется", async () => {
      const login = await save();
      const result = service.signIn(origin);
      await store.remove(login.id);
      await wait(20_000);

      await expect(result).resolves.toBe("needs-user");
      expect(site.posts).toHaveLength(0);
      expect(store.list()).toEqual([]);
    });

    it("выключение во время чтения Keychain отменяет вход", async () => {
      const login = await save();
      keychainDelay = 3_000;
      const tab = createTab();
      tab.open(`${origin}/job/42`);
      await wait(1_500);
      await store.setEnabled(login.id, false);
      await wait(20_000);

      expect(hidden.opened).toHaveLength(0);
      expect(site.posts).toHaveLength(0);
      expect(tab.loads).toEqual([]);
      expect(status()).toEqual({ state: "never" });
    });

    it("выключение во время входа закрывает скрытое окно", async () => {
      const login = await save();
      const result = service.signIn(origin);
      await wait(250);
      expect(hidden.opened).toMatchObject([{ closed: false }]);
      await store.setEnabled(login.id, false);
      await wait(20_000);

      await expect(result).resolves.toBe("needs-user");
      expect(hidden.opened).toMatchObject([{ closed: true }]);
      expect(site.posts).toHaveLength(0);
      expect(status()).toEqual({ state: "never" });
    });

    it("поздний успех не снимает остановку, которую поставили во время входа", async () => {
      const login = await save();
      const result = service.signIn(origin);
      await wait(2_000);
      const stop = { state: "needs-user", at: 1, reason: "repeated" } as const;
      await store.setStatus(login.id, stop);
      await wait(20_000);
      await result;

      expect(status()).toEqual(stop);
    });
  });

  it("пишет в журнал только адрес сайта и причину", async () => {
    await save("wrong");
    createTab().open(`${origin}/job/42`);
    await wait(20_000);

    const messages = log.mock.calls.map(([message]) => message);
    expect(messages).toEqual([`Sign-in to ${origin} needs the user: rejected`]);
  });
});
