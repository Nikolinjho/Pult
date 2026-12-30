import { EventEmitter } from "node:events";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { cleanText, cleanUrl, createPageErrorLog } from "./page-errors.js";

const main = { parentFrame: () => null };
const child = { parentFrame: () => main };

const message = (
  text: string,
  type = "error",
  url = "https://shop.test/app.js",
) => ({ type: () => type, text: () => text, location: () => ({ url }) });

function setup() {
  const buffered: unknown[] = [];
  const page = Object.assign(new EventEmitter(), {
    consoleMessages: async () => {
      await Promise.resolve();
      return [...buffered];
    },
    pageErrors: async () => [],
  });
  const log = createPageErrorLog(page as unknown as Page);
  const request = (
    url: string,
    options: { navigation?: boolean; frame?: unknown; reason?: string } = {},
  ) => ({
    url: () => url,
    method: () => "GET",
    isNavigationRequest: () => options.navigation ?? false,
    frame: () => options.frame ?? main,
    failure: () => ({ errorText: options.reason ?? "net::ERR_FAILED" }),
  });
  return {
    page,
    log,
    request,
    list: (secrets: string[] = []) => log.list(secrets),
    buffered,
    console: (text: string, type = "error", url = "https://shop.test/app.js") =>
      page.emit("console", message(text, type, url)),
    respond: (
      target: ReturnType<typeof request>,
      status: number,
      statusText = "",
    ) =>
      page.emit("response", {
        status: () => status,
        statusText: () => statusText,
        request: () => target,
      }),
  };
}

describe("журнал ошибок страницы", () => {
  it("собирает ошибки консоли, исключения, ответы от 400 и упавшие запросы", () => {
    const h = setup();
    h.console("Корзина не загрузилась");
    h.console("Просто сообщение", "log");
    const error = new Error("total is not a function");
    error.stack =
      "TypeError: total is not a function\n    at pay (https://shop.test/app.js?v=7:10:5)\n    at run (https://shop.test/b.js:1:1)";
    h.page.emit("pageerror", error);
    h.respond(
      h.request("https://shop.test/api/cart?id=7"),
      500,
      "Server Error",
    );
    h.respond(h.request("https://shop.test/ok"), 200, "OK");
    h.page.emit(
      "requestfailed",
      h.request("https://shop.test/logo.png", {
        reason: "net::ERR_CONNECTION_REFUSED",
      }),
    );
    expect(h.list()).toEqual({
      truncated: false,
      errors: [
        {
          kind: "console",
          text: "Корзина не загрузилась",
          url: "https://shop.test/app.js",
          status: null,
          count: 1,
        },
        {
          kind: "exception",
          text: "total is not a function\nat pay (https://shop.test/app.js:10:5)",
          url: null,
          status: null,
          count: 1,
        },
        {
          kind: "request",
          text: "GET 500 Server Error",
          url: "https://shop.test/api/cart",
          status: 500,
          count: 1,
        },
        {
          kind: "request",
          text: "GET net::ERR_CONNECTION_REFUSED",
          url: "https://shop.test/logo.png",
          status: null,
          count: 1,
        },
      ],
    });
  });

  it("сворачивает повторы и останавливается на ста разных ошибках", () => {
    const h = setup();
    for (let index = 0; index < 300; index++) h.console("Одно и то же");
    expect(h.list().errors).toMatchObject([{ count: 300 }]);
    for (let index = 0; index < 100; index++) h.console(`Ошибка ${index}`);
    h.console("Одно и то же");
    const result = h.list();
    expect(result.errors).toHaveLength(100);
    expect(result.errors[0]?.count).toBe(301);
    expect(result.truncated).toBe(true);
  });

  it("добавляет ошибки до подключения и не считает новые дважды", async () => {
    const h = setup();
    h.buffered.push(message("Ранняя"), message("Ранняя"), message("Новая"));
    const restoring = h.log.restore();
    h.console("Новая");
    await restoring;
    expect(h.list().errors.map(({ text, count }) => [text, count])).toEqual([
      ["Новая", 1],
      ["Ранняя", 2],
    ]);
  });

  it("пропускает запрос, который отменила сама страница", () => {
    const h = setup();
    h.page.emit(
      "requestfailed",
      h.request("https://shop.test/search", { reason: "net::ERR_ABORTED" }),
    );
    expect(h.list().errors).toEqual([]);
  });

  it("не повторяет сообщение Chrome о ресурсе, если есть сам запрос", () => {
    const h = setup();
    const text =
      "Failed to load resource: the server responded with a status of 404 ()";
    h.console(text, "error", "https://shop.test/a.png?x=1");
    expect(h.list().errors).toMatchObject([{ kind: "console" }]);
    h.respond(h.request("https://shop.test/a.png?x=1"), 404);
    expect(h.list().errors).toMatchObject([
      { kind: "request", text: "GET 404", status: 404 },
    ]);
  });

  it("новый документ очищает журнал, но сохраняет ошибку самого документа", () => {
    const h = setup();
    h.console("Старая страница");
    const document = h.request("https://shop.test/pay", { navigation: true });
    h.page.emit("request", document);
    h.respond(document, 500, "Server Error");
    h.page.emit("framenavigated", main);
    expect(h.list().errors).toMatchObject([
      { kind: "request", status: 500, url: "https://shop.test/pay" },
    ]);
  });

  it("переход внутри приложения, фрейма и отменённый переход журнал не очищают", () => {
    const h = setup();
    h.console("Важная ошибка");
    h.page.emit("framenavigated", main);
    h.page.emit(
      "request",
      h.request("https://ads.test/", { navigation: true, frame: child }),
    );
    h.page.emit("framenavigated", child);
    const download = h.request("https://shop.test/file.zip", {
      navigation: true,
      reason: "net::ERR_ABORTED",
    });
    h.page.emit("request", download);
    h.page.emit("requestfailed", download);
    h.page.emit("framenavigated", main);
    expect(h.list().errors).toMatchObject([{ text: "Важная ошибка" }]);
  });

  it("снимает подписки со страницы", () => {
    const h = setup();
    h.log.dispose();
    expect(h.page.eventNames()).toEqual([]);
  });
});

describe("очистка секретов", () => {
  it.each([
    ["https://user:pass@shop.test/a?token=abc#key", "https://shop.test/a"],
    ["data:image/png;base64,AAAA", "data:"],
    ["", null],
    ["не адрес", null],
  ])("адрес %s", (input, expected) => {
    expect(cleanUrl(input)).toBe(expected);
  });

  it.each([
    "GET https://shop.test/a?token=hidden-value failed",
    "Authorization: Bearer hidden-value",
    "Authorization: Basic hidden-value",
    'headers {"authorization":"hidden-value"}',
    "Cookie: session=hidden-value; theme=dark",
    "used Bearer hidden-value here",
    "access_token=hidden-value&next=1",
    '{"password": "hidden-value with spaces"}',
    "apiKey: 'hidden-value'",
    "client-secret = hidden-value",
    "wss://shop.test/ws?auth=hidden-value",
  ])("скрывает секрет в тексте: %s", (text) => {
    expect(cleanText(text)).not.toContain("hidden-value");
  });

  it("оставляет обычный текст ошибки читаемым", () => {
    for (const text of [
      'Each child in a list should have a unique "key" prop.',
      "Unexpected token '<' at /src/cart.ts:14:3",
      "Cannot read properties of undefined (reading 'total')",
    ])
      expect(cleanText(text)).toBe(text);
  });

  it("обрабатывает огромную строку быстро", () => {
    const started = performance.now();
    cleanText("a-".repeat(500_000));
    cleanText("key".repeat(500_000));
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("убирает значения полей пароля со страницы", () => {
    const h = setup();
    h.console("Введено qwerty-42, проверка не прошла");
    expect(h.list(["qwerty-42"]).errors[0]?.text).toBe(
      "Введено [redacted], проверка не прошла",
    );
  });
});
