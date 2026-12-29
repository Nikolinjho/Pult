// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://ci.example.test/login"}
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  fillLogin,
  inspectLoginPage,
  pageCall,
} from "../src/browser-logins/login-page.js";
import { runCodeStep } from "../src/browser-logins/code-page.js";
import { hasEditedField } from "../src/browser-logins/sign-in.js";

const origin = "https://ci.example.test";
const username = "robin";
const password = `па"роль '🔑'`;

const ciForm = `
  <form method="post" name="login" action="j_spring_security_check">
    <input type="text" name="j_username" id="j_username" autocorrect="off">
    <input type="password" name="j_password" id="j_password">
    <input type="checkbox" id="remember_me" name="remember_me">
    <label for="remember_me">Keep me signed in</label>
    <input name="from" type="hidden" value="/job/demo">
    <button type="submit" name="Submit">Sign in</button>
  </form>`;

const identifierForm = `
  <form method="post" action="/session/identifier">
    <input type="text" name="identifier" autocomplete="section-main username">
    <button>Next</button>
  </form>`;

let submissions: { form: HTMLFormElement; submitter: HTMLElement | null }[] =
  [];

function onSubmit(event: SubmitEvent): void {
  event.preventDefault();
  if (event.target instanceof HTMLFormElement) {
    submissions.push({ form: event.target, submitter: event.submitter });
  }
}

function render(html: string): void {
  submissions = [];
  document.body.innerHTML = html;
  document.addEventListener("submit", onSubmit);
}

function input(selector: string): HTMLInputElement {
  const element = document.querySelector(selector);
  if (!(element instanceof HTMLInputElement)) throw new Error(selector);
  return element;
}

function textValues(): string[] {
  return [
    ...document.querySelectorAll<HTMLInputElement>(
      "input:not([type=hidden]):not([type=checkbox])",
    ),
  ].map((field) => field.value);
}

function expectUntouched(): void {
  expect(textValues().every((value) => value === "")).toBe(true);
  expect(submissions).toEqual([]);
}

function fill(secret: string | null = password) {
  return fillLogin({ expectedOrigin: origin, username, password: secret });
}

afterEach(() => {
  document.removeEventListener("submit", onSubmit);
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe("распознавание и заполнение формы входа", () => {
  it("заполняет форму CI и отправляет её один раз", () => {
    render(ciForm);
    expect(inspectLoginPage()).toEqual({
      origin,
      form: "password",
      passwordForm: { field: "j_password", action: "j_spring_security_check" },
    });
    expect(fill()).toEqual({ outcome: "submitted" });
    expect(input("#j_username").value).toBe(username);
    expect(input("#j_password").value).toBe(password);
    expect(input("#remember_me").checked).toBe(true);
    expect(input("[name=from]").value).toBe("/job/demo");
    expect(submissions).toEqual([
      {
        form: document.querySelector("form"),
        submitter: document.querySelector("button"),
      },
    ]);
  });

  it.each([
    [``, null],
    [`action=""`, null],
    [`action="#"`, null],
    [`action="?next=1"`, null],
    [`action="/auth/session"`, "session"],
    [`action="../session/?next=1#top"`, "session"],
    [`action="/session;sid=42"`, "session"],
    [`action="/"`, ""],
  ])("описывает форму пароля: %s", (action, expected) => {
    render(
      `<form ${action}><input type="password" name="secret"><button>Sign in</button></form>`,
    );
    expect(inspectLoginPage().passwordForm).toEqual({
      field: "secret",
      action: expected,
    });
  });

  it("проходит отдельный шаг логина, а затем шаг пароля", () => {
    render(identifierForm);
    expect(inspectLoginPage()).toEqual({ origin, form: "identifier" });
    expect(fill(null)).toEqual({ outcome: "submitted" });
    expect(input("[name=identifier]").value).toBe(username);
    expect(submissions).toHaveLength(1);

    render(
      `<form><input type="password" name="secret"><button>Sign in</button></form>`,
    );
    expect(inspectLoginPage()).toEqual({
      origin,
      form: "password",
      passwordForm: { field: "secret", action: null },
    });
    expect(fill()).toEqual({ outcome: "submitted" });
    expect(input("[name=secret]").value).toBe(password);
    expect(submissions).toHaveLength(1);
  });

  it.each([
    `<input type="email" name="contact">`,
    `<input type="text" name="contact" autocomplete="email">`,
    `<input type="text" name="user_id">`,
    `<input type="tel" name="loginPhone">`,
  ])("узнаёт поле логина на отдельном шаге: %s", (field) => {
    render(`<form>${field}<button>Next</button></form>`);
    expect(inspectLoginPage().form).toBe("identifier");
    expect(fill(null)).toEqual({ outcome: "submitted" });
    expect(textValues()).toEqual([username]);
  });

  it("не вводит данные, если шаг страницы не совпал с ожидаемым", () => {
    render(identifierForm);
    expect(fill()).toEqual({ outcome: "no-form" });
    expectUntouched();
    render(ciForm);
    expect(fill(null)).toEqual({ outcome: "no-form" });
    expectUntouched();
  });

  it("заполняет форму входа рядом с формой регистрации", () => {
    render(
      `<form id="signup"><input type="email" name="email"><input type="password" autocomplete="new-password"></form>${ciForm}`,
    );
    expect(inspectLoginPage().form).toBe("password");
    expect(fill()).toEqual({ outcome: "submitted" });
    expect(textValues()).toEqual(["", "", username, password]);
  });

  it("отправляет input и change при вводе каждого поля", () => {
    render(ciForm);
    const events: string[] = [];
    for (const type of ["input", "change"]) {
      document.body.addEventListener(type, (event) => {
        if (event.target instanceof HTMLInputElement) {
          events.push(`${event.target.name}:${type}:${event.target.value}`);
        }
      });
    }
    fill();
    expect(events.filter((event) => event.startsWith("j_"))).toEqual([
      `j_username:input:${username}`,
      `j_username:change:${username}`,
      `j_password:input:${password}`,
      `j_password:change:${password}`,
    ]);
  });

  it("обходит собственный setter поля", () => {
    render(ciForm);
    Object.defineProperty(input("#j_password"), "value", {
      configurable: true,
      get: () => "",
      set: () => undefined,
    });
    fill();
    const form = document.querySelector("form");
    if (!form) throw new Error("form");
    expect(new FormData(form).get("j_password")).toBe(password);
  });

  it.each([
    [`<input type="checkbox" name="rememberUser">`, true],
    [`<label><input type="checkbox" name="a"> Запомнить меня</label>`, true],
    [`<label><input type="checkbox" name="a"> Keep me signed in</label>`, true],
    [`<input type="checkbox" name="remember" checked>`, true],
    [`<label><input type="checkbox" name="terms"> Accept</label>`, false],
  ])("ставит только галочку сохранения входа: %s", (checkbox, checked) => {
    render(
      `<form><input type="password">${checkbox}<button>Go</button></form>`,
    );
    fill();
    expect(input("[type=checkbox]").checked).toBe(checked);
  });

  it("ставит одну галочку из нескольких подходящих", () => {
    render(
      `<form><input type="password"><input type="checkbox" name="remember_me"><input type="checkbox" name="remember_device"></form>`,
    );
    fill();
    expect(document.querySelectorAll("input:checked")).toHaveLength(1);
  });

  it.each(["", "<button disabled>Sign in</button>"])(
    "отправляет форму без доступной кнопки: %s",
    (button) => {
      render(`<form><input type="password">${button}</form>`);
      expect(fill()).toEqual({ outcome: "submitted" });
      expect(submissions).toHaveLength(1);
      expect(submissions[0]?.submitter).toBeNull();
    },
  );

  it("нажимает кнопку после полей, а не кнопку перед ними", () => {
    render(
      `<form><button id="sso">SSO</button><input type="password"><button id="go">Go</button></form>`,
    );
    fill();
    expect(submissions[0]?.submitter?.id).toBe("go");
  });
});

describe("метод отправки формы", () => {
  function fillWithoutPageHandler(html: string) {
    render(html);
    document.removeEventListener("submit", onSubmit);
    const events: Event[] = [];
    const record = (event: Event) => events.push(event);
    window.addEventListener("submit", record, { capture: true });
    const { outcome } = fill();
    window.removeEventListener("submit", record, { capture: true });
    return { outcome, prevented: events.map((e) => e.defaultPrevented) };
  }

  it.each([
    `<form><input type="password"><button>Go</button></form>`,
    `<form><input type="password"></form>`,
    `<form method="get"><input name="method"><input type="password"><button>Go</button></form>`,
    `<form method="post"><input type="password"><button formmethod="get">Go</button></form>`,
    `<form><input type="password"><button disabled formmethod="post">Go</button></form>`,
  ])("останавливает GET-форму без обработчика страницы: %s", (html) => {
    expect(fillWithoutPageHandler(html)).toEqual({
      outcome: "unsupported",
      prevented: [true],
    });
  });

  it("считает отправленной форму, которую обработал скрипт страницы", () => {
    render(`<form><input type="password"><button>Go</button></form>`);
    expect(fill()).toEqual({ outcome: "submitted" });
    expect(submissions).toHaveLength(1);
  });

  it.each([
    `<form method="POST"><input type="password"><button>Go</button></form>`,
    `<form><input type="password"><button formmethod="post">Go</button></form>`,
  ])("не мешает отправке POST-формы: %s", (html) => {
    expect(fillWithoutPageHandler(html)).toEqual({
      outcome: "submitted",
      prevented: [false],
    });
  });

  it("не оставляет слушатель после заполнения", () => {
    fillWithoutPageHandler(
      `<form><input type="password"><button>Go</button></form>`,
    );
    const later = new Event("submit", { bubbles: true, cancelable: true });
    document.querySelector("form")?.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });
});

describe("отказ от заполнения", () => {
  it("не вводит пароль на чужом origin", () => {
    render(ciForm);
    expect(
      fillLogin({
        expectedOrigin: "https://evil.example.test",
        username,
        password,
      }),
    ).toEqual({ outcome: "wrong-origin" });
    expectUntouched();
  });

  it.each([
    `<form action="https://evil.example.test/login"><input type="email"><input type="password"><button>Go</button></form>`,
    `<form action="http://ci.example.test/login"><input type="email"><input type="password"><button>Go</button></form>`,
    `<form action="https://evil.example.test/login"><input name="action"><input type="password"><button>Go</button></form>`,
    `<form><input type="email"><input type="password"><button formaction="//evil.example.test/login">Go</button></form>`,
    `<form action="https://evil.example.test/"><input type="password"><button disabled formaction="/login">Go</button></form>`,
    `<form action="/login"><input type="password"><button disabled formaction="https://evil.example.test/">Go</button></form>`,
    `<form action="http://["><input type="email"><input type="password"><button>Go</button></form>`,
  ])("не отправляет форму на другой origin: %s", (html) => {
    render(html);
    expect(fill()).toEqual({ outcome: "foreign-action" });
    expectUntouched();
  });

  it("учитывает base при разборе относительного action", () => {
    document.head.innerHTML = `<base href="https://evil.example.test/">`;
    render(ciForm);
    expect(fill()).toEqual({ outcome: "foreign-action" });
    expectUntouched();
  });

  it("не отправляет логин на другой origin на отдельном шаге", () => {
    render(
      `<form action="https://evil.example.test/"><input type="email"></form>`,
    );
    expect(fill(null)).toEqual({ outcome: "foreign-action" });
    expectUntouched();
  });

  it.each([
    `<form><input type="password"><input type="password"></form>`,
    `<form><input type="password"><input type="password" hidden></form>`,
    `<form><input type="email"><input type="password" autocomplete="new-password"></form>`,
    `<form><input type="password" autocomplete="one-time-code"></form>`,
    `<input type="email"><input type="password">`,
    `${ciForm}<form><input type="password"></form>`,
  ])("не поддерживает форму: %s", (html) => {
    render(html);
    expect(inspectLoginPage().form).toBe("unsupported");
    expect(fill()).toEqual({ outcome: "unsupported" });
    expectUntouched();
  });

  it("не выбирает между двумя полями логина", () => {
    render(
      `<form><input type="email"></form><form><input name="username"></form>`,
    );
    expect(inspectLoginPage().form).toBe("unsupported");
    expect(fill(null)).toEqual({ outcome: "unsupported" });
    expectUntouched();
  });

  it.each([
    `<div hidden>${ciForm}</div>`,
    `<div style="display:none">${ciForm}</div>`,
    `<div style="visibility:hidden">${ciForm}</div>`,
    `<div style="opacity:0">${ciForm}</div>`,
    `<form><input name="query"><button>Search</button></form>`,
    `<p>Welcome</p>`,
  ])("не находит видимой формы: %s", (html) => {
    render(html);
    expect(inspectLoginPage()).toEqual({ origin, form: "none" });
    expect(fill()).toEqual({ outcome: "no-form" });
    expect(fill(null)).toEqual({ outcome: "no-form" });
    expectUntouched();
  });

  it("доверяет checkVisibility, если браузер его поддерживает", () => {
    render(`<form><input id="secret" type="password"></form>`);
    Object.defineProperty(input("#secret"), "checkVisibility", {
      value: () => false,
    });
    expect(inspectLoginPage().form).toBe("none");
    expect(fill()).toEqual({ outcome: "no-form" });
    expectUntouched();
  });

  it("не заглядывает в iframe", () => {
    render(`<iframe></iframe>`);
    const inner = document.querySelector("iframe")?.contentDocument;
    if (!inner) throw new Error("iframe");
    inner.body.innerHTML = ciForm;
    expect(inspectLoginPage().form).toBe("none");
    expect(fill()).toEqual({ outcome: "no-form" });
    const values = [...inner.querySelectorAll("input")].map((el) => el.value);
    expect(values).toEqual(["", "", "on", "/job/demo"]);
  });
});

describe("вызов функций строкой", () => {
  let packageRoot = "";
  let built: typeof import("../src/browser-logins/login-page.js");

  beforeAll(() => {
    const root = mkdtempSync(join(tmpdir(), "pult-login-page-"));
    packageRoot = root;
    const desktop = join(root, "apps", "desktop");
    const sdk = join(root, "packages", "plugin-sdk");
    mkdirSync(join(desktop, "src"), { recursive: true });
    mkdirSync(sdk, { recursive: true });
    for (const directory of [desktop, sdk]) {
      writeFileSync(join(directory, "package.json"), `{"version":"0.0.0"}`);
    }
    for (const entry of [
      "preload",
      "browser-page-preload",
      "find-bar-preload",
      "log-viewer-preload",
      "pult-app-bridge",
    ]) {
      writeFileSync(join(desktop, "src", `${entry}.ts`), "");
    }
    copyFileSync(
      resolve(__dirname, "../src/browser-logins/login-page.ts"),
      join(desktop, "src", "main.ts"),
    );
    execFileSync(
      process.execPath,
      [resolve(__dirname, "../scripts/build.mjs")],
      { cwd: desktop, stdio: "pipe" },
    );
    built = createRequire(__filename)(join(desktop, "dist", "main.js"));
  });

  afterAll(() => {
    rmSync(packageRoot, { recursive: true, force: true });
  });

  it("работает из исходника и сохраняет пароль без изменений", () => {
    render(ciForm);
    const script = pageCall(fillLogin, {
      expectedOrigin: origin,
      username,
      password,
    });
    expect((0, eval)(script)).toEqual({ outcome: "submitted" });
    expect(input("#j_password").value).toBe(password);
  });

  it("работает из сборки настольного приложения без внешних имён", () => {
    render(ciForm);
    expect(
      (0, eval)(built.pageCall(built.inspectLoginPage, undefined)),
    ).toEqual({
      origin,
      form: "password",
      passwordForm: { field: "j_password", action: "j_spring_security_check" },
    });
    expect(
      (0, eval)(
        built.pageCall(built.fillLogin, {
          expectedOrigin: origin,
          username,
          password,
        }),
      ),
    ).toEqual({ outcome: "submitted" });
    expect(input("#j_password").value).toBe(password);
    expect(submissions).toHaveLength(1);
  });
});

function useCheckVisibility(): void {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "checkVisibility", {
      configurable: true,
      value: () => true,
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility");
  });
}

describe("поле одноразового кода", () => {
  useCheckVisibility();

  it.each([
    `<input name="code" autocomplete="one-time-code">`,
    `<input name="code" inputmode="numeric">`,
    `<input name="code" maxlength="6">`,
    `<input id="code" type="tel" maxlength="4">`,
    `<input name="otp">`,
    `<input name="totp_value">`,
    `<input name="user2fa_2fa">`,
    `<input name="mfaCode">`,
  ])("узнаёт %s", (field) => {
    render(field);
    expect(runCodeStep({ step: "find" })).toBe("found");
  });

  it.each([
    `<input name="code">`,
    `<input name="code" maxlength="3">`,
    `<input name="code" maxlength="32">`,
    `<input name="promo_code" maxlength="6">`,
    `<input name="zipcode" inputmode="numeric">`,
  ])("не принимает за код %s", (field) => {
    render(field);
    expect(runCodeStep({ step: "find" })).toBe("none");
  });

  const codeForm = `
    <form method="post" action="/two-factor">
      <input name="app_otp" autocomplete="one-time-code">
      <button type="button">Other ways</button>
      <button>Verify</button>
    </form>
    <form method="post" action="/resend"><button>Resend</button></form>`;
  const fillCode = (code = "246802") =>
    runCodeStep({ step: "fill", expectedOrigin: origin, code });
  const submitCode = () =>
    runCodeStep({ step: "submit", expectedOrigin: origin });

  it("вводит код и отправляет только его форму", () => {
    render(codeForm);
    expect(fillCode()).toBe("filled");
    expect(input("[name=app_otp]").value).toBe("246802");
    expect(submissions).toEqual([]);
    expect(submitCode()).toBe("submitted");
    expect(submissions).toEqual([
      {
        form: document.querySelector("form"),
        submitter: expect.objectContaining({ textContent: "Verify" }),
      },
    ]);
  });

  it("замечает, что страница отправила форму сама", () => {
    render(codeForm);
    input("[name=app_otp]").addEventListener("input", () =>
      document.querySelector("form")?.requestSubmit(),
    );
    expect(fillCode()).toBe("submitted");
    expect(submissions).toHaveLength(1);
  });

  it("раскладывает код по отдельным клеткам", () => {
    render(
      `<form method="post">
        <input name="first" autocomplete="one-time-code" maxlength="1">
        ${`<input name="next" maxlength="1">`.repeat(5)}
        <input name="comment">
      </form>`,
    );
    expect(fillCode()).toBe("filled");
    expect(textValues()).toEqual(["2", "4", "6", "8", "0", "2", ""]);
    render(
      `<form method="post"><input autocomplete="one-time-code" maxlength="1"></form>`,
    );
    expect(fillCode()).toBe("unsupported");
    expectUntouched();
  });

  it.each([
    [
      "другой сайт в action",
      codeForm.replace("/two-factor", "https://evil.example.test/"),
      "foreign-action",
    ],
    [
      "другой сайт в formaction",
      codeForm.replace(
        "<button>Verify",
        '<button formaction="https://evil.example.test/">Verify',
      ),
      "foreign-action",
    ],
    ["поля нет", ciForm, "none"],
  ])("не вводит код: %s", (_name, html, outcome) => {
    render(html);
    expect(fillCode()).toBe(outcome);
    expect(submitCode()).toBe(outcome);
    expectUntouched();
  });

  it("не вводит код на другом адресе", () => {
    render(codeForm);
    expect(
      runCodeStep({
        step: "fill",
        expectedOrigin: "https://wiki.example.test",
        code: "246802",
      }),
    ).toBe("wrong-origin");
    expectUntouched();
  });

  it("не отправляет код в адресе страницы", () => {
    render(codeForm.replace('method="post"', 'method="get"'));
    document.removeEventListener("submit", onSubmit);
    expect(fillCode()).toBe("filled");
    expect(submitCode()).toBe("unsupported");
  });

  it("работает после передачи на страницу", () => {
    render(codeForm);
    expect((0, eval)(pageCall(runCodeStep, { step: "find" }))).toBe("found");
  });
});

describe("поля, которые изменил пользователь", () => {
  useCheckVisibility();

  const fields = `
    <input name="login" value="robin">
    <input name="secret" type="password">
    <input name="remember" type="checkbox" checked>
    <input name="level" type="range">
    <input name="token" type="hidden" value="a">
    <textarea name="note">draft</textarea>
    <select name="realm"><option>main</option><option>guests</option></select>`;

  it("страница без правок не считается изменённой", () => {
    render(fields);
    expect(hasEditedField()).toBe(false);
  });

  it.each([
    ["текст", () => (input("[name=login]").value = "robin2")],
    ["стёртый текст", () => (input("[name=login]").value = "")],
    ["пароль", () => (input("[name=secret]").value = "x")],
    ["флажок", () => input("[name=remember]").click()],
    ["заметка", () => (document.querySelector("textarea")!.value = "text")],
    ["список", () => (document.querySelector("select")!.selectedIndex = 1)],
  ])("замечает правку: %s", (_name, change) => {
    render(fields);
    change();
    expect(hasEditedField()).toBe(true);
  });

  it("не смотрит на скрытое поле", () => {
    render(fields);
    input("[name=token]").value = "b";
    expect(hasEditedField()).toBe(false);
  });
});
