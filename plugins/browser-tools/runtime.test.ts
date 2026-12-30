import { EventEmitter } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chromium, type Browser } from "playwright-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, type RuntimeSession } from "./runtime.js";

const target = {
  hostId: "host",
  instanceId: "instance",
  generation: "generation",
  tabId: "tab",
};
const wsEndpoint = "ws://127.0.0.1:1234/private/secret?token=hidden";
const sessions: RuntimeSession[] = [];

function fixture(pageCount = 1) {
  let references = new Set<string>();
  const page = Object.assign(new EventEmitter(), {
    url: () => "https://example.test/",
    title: async () => "Пример",
    ariaSnapshotJSON: vi.fn(async (): Promise<unknown> => {
      references = new Set(["e1", "f1e1", "e3", "e4"]);
      return [
        { role: "button", name: "Отправить", ref: "e1" },
        {
          role: "iframe",
          ref: "e2",
          children: [{ role: "textbox", name: "Имя", ref: "f1e1" }],
        },
      ];
    }),
    frames: () => [main, child],
    reload: vi.fn(async (_options?: unknown): Promise<null> => null),
    consoleMessages: vi.fn(async (): Promise<unknown[]> => []),
    pageErrors: vi.fn(async (): Promise<Error[]> => []),
    waitForLoadState: vi.fn(async () => {}),
    getByRef: vi.fn((ref: string) => {
      if (!references.has(ref))
        throw new Error(`Unknown ref ${ref} ${wsEndpoint}`);
      return locator;
    }),
  });
  const mainValues = vi.fn(async (): Promise<string[]> => []);
  const childValues = vi.fn(async (): Promise<string[]> => []);
  const main = {
    name: () => "",
    url: page.url,
    parentFrame: () => null,
    evaluate: mainValues,
    locator: () => ({ evaluateAll: mainValues }),
  };
  const child = {
    name: () => "external",
    url: () => "https://other.test/frame",
    parentFrame: () => main,
    evaluate: childValues,
    locator: () => ({ evaluateAll: childValues }),
  };
  const locator = {
    ariaSnapshot: vi.fn(async () => {
      references = new Set();
      return '- textbox "Имя"';
    }),
    isVisible: async () => true,
    isEnabled: async () => true,
    isEditable: vi.fn(async () => true),
    boundingBox: async () => ({ x: 1, y: 2, width: 30, height: 40 }),
    evaluate: vi.fn(async (fn: (element: unknown) => unknown) =>
      fn({
        tagName: "INPUT",
        textContent: "Подсказка",
        attributes: [
          { name: "type", value: "password" },
          { name: "value", value: "never-return-me" },
          { name: "aria-label", value: "Пароль" },
          { name: "onclick", value: "secret()" },
          { name: "data-secret", value: "hidden" },
        ],
        getAttribute: (name: string) => (name === "type" ? "password" : null),
      }),
    ),
    click: vi.fn(async () => {}),
    fill: vi.fn(async (_value: string) => {}),
  };
  const browser = Object.assign(new EventEmitter(), {
    contexts: () => [
      { pages: () => Array.from({ length: pageCount }, () => page) },
    ],
    close: vi.fn(async () => {
      browser.emit("disconnected");
    }),
  });
  const connect = vi
    .spyOn(chromium, "connectOverCDP")
    .mockResolvedValue(browser as unknown as Browser);
  return { page, browser, connect, locator, main, child, mainValues };
}

async function open() {
  const runtime = await createRuntime({
    target,
    wsEndpoint,
    tempDir: "/test/browser-tools-worker",
    signal: new AbortController().signal,
  });
  sessions.push(runtime);
  return runtime;
}

afterEach(async () => {
  await Promise.all(sessions.splice(0).map((runtime) => runtime.close()));
  vi.restoreAllMocks();
});

describe("сессия встроенного браузера", () => {
  it("сохраняет одно соединение и возвращает дерево с внешним фреймом", async () => {
    const { connect, page } = fixture();
    const runtime = await open();
    const first = await runtime.snapshot(7, new AbortController().signal);
    const second = await runtime.snapshot(4, new AbortController().signal);
    expect(connect).toHaveBeenCalledExactlyOnceWith(wsEndpoint, {
      noDefaults: true,
      timeout: 15_000,
    });
    expect(page.ariaSnapshotJSON).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "ai", depth: 7 }),
    );
    expect(first.tree).toContain("f1e1");
    expect(first.frames).toEqual([
      {
        id: expect.any(String),
        parentId: null,
        name: "",
        url: "https://example.test/",
      },
      {
        id: expect.any(String),
        parentId: first.frames[0]!.id,
        name: "external",
        url: "https://other.test/frame",
      },
    ]);
    expect(second.snapshotId).not.toBe(first.snapshotId);
    await expect(
      runtime.frames(first.snapshotId, new AbortController().signal),
    ).rejects.toThrow(/snapshot/i);
  });

  it("отказывается подключаться к соединению с несколькими страницами", async () => {
    const { browser } = fixture(2);
    await expect(open()).rejects.toThrow(/leased page/i);
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it("проверяет свежесть до поиска элемента и не угадывает неизвестную ссылку", async () => {
    const { page, locator } = fixture();
    const runtime = await open();
    const first = await runtime.snapshot(12, new AbortController().signal);
    await runtime.snapshot(12, new AbortController().signal);
    await expect(
      runtime.click(first.snapshotId, "e1", new AbortController().signal),
    ).rejects.toThrow(/snapshot/i);
    expect(page.getByRef).not.toHaveBeenCalled();
    const fresh = await runtime.snapshot(12, new AbortController().signal);
    await expect(
      runtime.click(fresh.snapshotId, "missing", new AbortController().signal),
    ).rejects.toThrow(/reference/i);
    expect(locator.click).not.toHaveBeenCalled();
  });

  it("сбрасывает ссылки при навигации фрейма и отключении", async () => {
    const { page, browser, child } = fixture();
    const runtime = await open();
    const first = await runtime.snapshot(12, new AbortController().signal);
    page.emit("framenavigated", child);
    await expect(
      runtime.inspect(first.snapshotId, "f1e1", new AbortController().signal),
    ).rejects.toThrow(/snapshot/i);
    const second = await runtime.snapshot(12, new AbortController().signal);
    browser.emit("disconnected");
    await expect(
      runtime.click(second.snapshotId, "e1", new AbortController().signal),
    ).rejects.toThrow(/closed/i);
  });

  it("повторяет чтение после позднего события фрейма в том же соединении и не повторяет клик", async () => {
    const { page, child, locator } = fixture();
    const original = page.ariaSnapshotJSON.getMockImplementation()!;
    let navigating = true;
    page.ariaSnapshotJSON.mockImplementation(async () => {
      const tree = await original();
      if (navigating) {
        navigating = false;
        page.emit("framenavigated", child);
      }
      return tree;
    });
    const runtime = await open();
    const first = await runtime.snapshot(12, new AbortController().signal);
    expect(page.ariaSnapshotJSON).toHaveBeenCalledTimes(2);
    navigating = true;
    const next = await runtime.click(
      first.snapshotId,
      "e1",
      new AbortController().signal,
    );
    expect(next.snapshotId).not.toBe(first.snapshotId);
    expect(locator.click).toHaveBeenCalledOnce();
    expect(page.ariaSnapshotJSON).toHaveBeenCalledTimes(4);
    await expect(
      runtime.frames(first.snapshotId, new AbortController().signal),
    ).rejects.toThrow(/snapshot/i);
  });

  it("ограничивает повторное чтение при непрерывной навигации и не возвращает нестабильный снимок", async () => {
    const { page, child } = fixture();
    const original = page.ariaSnapshotJSON.getMockImplementation()!;
    page.ariaSnapshotJSON.mockImplementation(async () => {
      const tree = await original();
      page.emit("framenavigated", child);
      return tree;
    });
    const runtime = await open();
    await expect(
      runtime.snapshot(12, new AbortController().signal),
    ).rejects.toThrow(/Page changed/);
    expect(page.ariaSnapshotJSON).toHaveBeenCalledTimes(3);
  });

  it("после ввода с SPA-навигацией возвращает свежий снимок и отвергает старый", async () => {
    const { page, locator } = fixture();
    const runtime = await open();
    const first = await runtime.snapshot(8, new AbortController().signal);
    locator.fill.mockImplementation(async () => {
      page.emit("framenavigated");
    });
    const result = await runtime.fill(
      first.snapshotId,
      "f1e1",
      "Ника",
      new AbortController().signal,
    );
    expect(result.snapshotId).not.toBe(first.snapshotId);
    expect(locator.fill).toHaveBeenCalledWith("Ника", expect.any(Object));
    await expect(
      runtime.inspect(first.snapshotId, "f1e1", new AbortController().signal),
    ).rejects.toThrow(/snapshot/i);
    expect(
      (
        await runtime.inspect(
          result.snapshotId,
          "f1e1",
          new AbortController().signal,
        )
      ).visible,
    ).toBe(true);
  });

  it("сериализует действия и отвергает второй клик по уже использованному снимку", async () => {
    const { locator } = fixture();
    let complete!: () => void;
    locator.click.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          complete = resolve;
        }),
    );
    const runtime = await open();
    const first = await runtime.snapshot(12, new AbortController().signal);
    const click = runtime.click(
      first.snapshotId,
      "e1",
      new AbortController().signal,
    );
    await vi.waitFor(() => expect(locator.click).toHaveBeenCalledOnce());
    const second = runtime.click(
      first.snapshotId,
      "e1",
      new AbortController().signal,
    );
    const rejected = expect(second).rejects.toThrow(/snapshot/i);
    complete();
    await click;
    await rejected;
    expect(locator.click).toHaveBeenCalledOnce();
  });

  it("читает ошибки страницы без перезагрузки и сохраняет снимок", async () => {
    const { page, mainValues } = fixture();
    mainValues.mockResolvedValue(["typed-password"]);
    const runtime = await open();
    const first = await runtime.snapshot(12, new AbortController().signal);
    page.emit("console", {
      type: () => "error",
      text: () => "Не принят typed-password",
      location: () => ({ url: "https://example.test/app.js?v=1" }),
    });
    const result = await runtime.errors(
      first.snapshotId,
      false,
      new AbortController().signal,
    );
    expect(result).toEqual({
      snapshotId: first.snapshotId,
      url: "https://example.test/",
      errors: [
        {
          kind: "console",
          text: "Не принят [redacted]",
          url: "https://example.test/app.js",
          status: null,
          count: 1,
        },
      ],
      truncated: false,
    });
    expect(page.reload).not.toHaveBeenCalled();
    await expect(
      runtime.frames(first.snapshotId, new AbortController().signal),
    ).resolves.toMatchObject({ snapshotId: first.snapshotId });
  });

  it("показывает ошибки, случившиеся до подключения", async () => {
    const { page } = fixture();
    page.pageErrors.mockResolvedValue([new Error("Ранняя ошибка")]);
    const runtime = await open();
    const first = await runtime.snapshot(12, new AbortController().signal);
    const result = await runtime.errors(
      first.snapshotId,
      false,
      new AbortController().signal,
    );
    expect(result.errors).toMatchObject([
      { kind: "exception", text: expect.stringContaining("Ранняя ошибка") },
    ]);
  });

  it("перезагрузка собирает только новые ошибки, выдаёт новый снимок и отклоняет старый", async () => {
    const { page } = fixture();
    const runtime = await open();
    const first = await runtime.snapshot(12, new AbortController().signal);
    page.emit("pageerror", new Error("До перезагрузки"));
    page.reload.mockImplementation(async () => {
      page.emit("pageerror", new Error("При загрузке"));
      return null;
    });
    const result = await runtime.errors(
      first.snapshotId,
      true,
      new AbortController().signal,
    );
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.text).toContain("При загрузке");
    expect(result.snapshotId).not.toBe(first.snapshotId);
    await expect(
      runtime.frames(result.snapshotId, new AbortController().signal),
    ).resolves.toMatchObject({ snapshotId: result.snapshotId });
    await expect(
      runtime.errors(first.snapshotId, false, new AbortController().signal),
    ).rejects.toThrow(/snapshot/i);
  });

  it("сообщает о странице, которая не загрузилась, и не выдаёт пустой список", async () => {
    const { page } = fixture();
    const runtime = await open();
    const first = await runtime.snapshot(12, new AbortController().signal);
    page.reload.mockRejectedValue(
      Object.assign(new Error("Timeout"), { name: "TimeoutError" }),
    );
    const result = await runtime.errors(
      first.snapshotId,
      true,
      new AbortController().signal,
    );
    expect(result.errors).toMatchObject([
      {
        kind: "request",
        text: "The page did not finish loading in 15 seconds",
      },
    ]);
  });

  it("ограничивает инспекцию и исключает значение пароля и небезопасные атрибуты", async () => {
    fixture();
    const runtime = await open();
    const snapshot = await runtime.snapshot(12, new AbortController().signal);
    const result = await runtime.inspect(
      snapshot.snapshotId,
      "f1e1",
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      tagName: "input",
      text: "Подсказка",
      visible: true,
      enabled: true,
      editable: true,
      attributes: { type: "password", "aria-label": "Пароль" },
    });
    expect(JSON.stringify(result)).not.toContain("never-return-me");
    expect(result.attributes).not.toHaveProperty("value");
    expect(result.attributes).not.toHaveProperty("onclick");
    expect(result.attributes).not.toHaveProperty("data-secret");
  });

  it("ограничивает размер снимка и списка фреймов", async () => {
    const { page, child } = fixture();
    page.ariaSnapshotJSON.mockResolvedValue([
      { role: "text", text: "x".repeat(61_000) },
    ]);
    page.frames = () => Array.from({ length: 130 }, () => child);
    const runtime = await open();
    const result = await runtime.snapshot(12, new AbortController().signal);
    expect(result.tree).toHaveLength(60_000);
    expect(result.frames).toHaveLength(128);
    expect(result.truncated).toBe(true);
  });

  it("инспекция элемента сохраняет ссылки на остальные элементы текущего снимка", async () => {
    fixture();
    const runtime = await open();
    const snapshot = await runtime.snapshot(12, new AbortController().signal);
    const inspected = await runtime.inspect(
      snapshot.snapshotId,
      "f1e1",
      new AbortController().signal,
    );
    expect(inspected.aria).toContain("Имя");
    const result = await runtime.click(
      snapshot.snapshotId,
      "e1",
      new AbortController().signal,
    );
    expect(result.snapshotId).not.toBe(snapshot.snapshotId);
  });

  it("инспекция обычной кнопки возвращает editable false и сохраняет сессию", async () => {
    const { locator } = fixture();
    locator.evaluate.mockResolvedValue({
      tagName: "button",
      text: "Отправить",
      attributes: {},
    });
    locator.isEditable.mockRejectedValue(
      new Error(
        "locator.isEditable: Element is not an <input>, <textarea>, <select> or [contenteditable] and does not have a role allowing [aria-readonly]",
      ),
    );
    const runtime = await open();
    const snapshot = await runtime.snapshot(12, new AbortController().signal);
    const result = await runtime.inspect(
      snapshot.snapshotId,
      "e1",
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      tagName: "button",
      editable: false,
      visible: true,
      enabled: true,
    });
    expect(
      (await runtime.frames(snapshot.snapshotId, new AbortController().signal))
        .frames,
    ).toHaveLength(2);
  });

  it("отмена прерывает зависшее действие и освобождает соединение без закрытия вкладки", async () => {
    const { locator, browser } = fixture();
    locator.click.mockImplementation(() => new Promise(() => {}));
    const runtime = await open();
    const snapshot = await runtime.snapshot(12, new AbortController().signal);
    const abort = new AbortController();
    const pending = runtime.click(snapshot.snapshotId, "e1", abort.signal);
    const rejected = expect(pending).rejects.toThrow(/cancelled/i);
    await vi.waitFor(() => expect(locator.click).toHaveBeenCalledOnce());
    abort.abort(new Error(wsEndpoint));
    await rejected;
    expect(browser.close).toHaveBeenCalledOnce();
    await expect(
      runtime.snapshot(12, new AbortController().signal),
    ).rejects.toThrow(/closed/i);
  });

  it("скрывает адрес и секреты из ошибки Playwright", async () => {
    const { connect } = fixture();
    connect.mockRejectedValue(new Error(`WebSocket failed ${wsEndpoint}`));
    await expect(open()).rejects.toThrow("Browser connection failed");
    try {
      await open();
    } catch (error) {
      expect(String(error)).not.toMatch(/127\.0\.0\.1|secret|hidden/);
    }
  });

  it("явное закрытие во время клика разрывает соединение ровно один раз и отменяет очередь", async () => {
    const { locator, browser, page } = fixture();
    locator.click.mockImplementation(() => new Promise(() => {}));
    const runtime = await open();
    const snapshot = await runtime.snapshot(12, new AbortController().signal);
    const pending = runtime.click(
      snapshot.snapshotId,
      "e1",
      new AbortController().signal,
    );
    const rejected = expect(pending).rejects.toThrow(/cancelled/i);
    await vi.waitFor(() => expect(locator.click).toHaveBeenCalledOnce());
    const queued = runtime.snapshot(12, new AbortController().signal);
    const queueRejected = expect(queued).rejects.toThrow(/closed/i);
    await runtime.close();
    await rejected;
    await queueRejected;
    expect(browser.close).toHaveBeenCalledOnce();
    expect(page.ariaSnapshotJSON).toHaveBeenCalledOnce();
  });

  it("отмена при загрузке Playwright не начинает подключение к браузеру", async () => {
    const { browser, connect } = fixture();
    const abort = new AbortController();
    const opening = createRuntime({
      target,
      wsEndpoint,
      tempDir: "/test/browser-tools-worker",
      signal: abort.signal,
    });
    const rejected = expect(opening).rejects.toThrow(/cancelled/i);
    abort.abort();
    await rejected;
    expect(connect).not.toHaveBeenCalled();
    expect(browser.close).not.toHaveBeenCalled();
  });

  it("отмена одновременно с подключением освобождает позднее соединение ровно один раз", async () => {
    const { browser, connect } = fixture();
    let connected!: (browser: Browser) => void;
    connect.mockReturnValue(
      new Promise<Browser>((resolve) => {
        connected = resolve;
      }),
    );
    const abort = new AbortController();
    const opening = createRuntime({
      target,
      wsEndpoint,
      tempDir: "/test/browser-tools-worker",
      signal: abort.signal,
    });
    const rejected = expect(opening).rejects.toThrow(/cancelled/i);
    await vi.waitFor(() => expect(connect).toHaveBeenCalledOnce());
    connected(browser as unknown as Browser);
    abort.abort();
    await rejected;
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it("скрывает пароли основного документа, iframe и shadow DOM в снимке, инспекции и результате ввода", async () => {
    const { page, locator } = fixture();
    let password = 'p@ss: "quoted" \\ slash [ref=e4]';
    const attributes = [
      { name: "type", value: "password" },
      { name: "value", value: password },
    ];
    const input = {
      tagName: "INPUT",
      textContent: "",
      attributes,
      getAttribute: (name: string) => (name === "type" ? "password" : null),
    };
    locator.evaluate.mockImplementation(async (fn) => fn(input));
    const json = () => [
      { role: "textbox", name: "Пароль", ref: "e1", text: password },
      {
        role: "iframe",
        ref: "e2",
        children: [
          {
            role: "textbox",
            name: "Пароль iframe",
            ref: "f1e1",
            text: password,
          },
        ],
      },
      { role: "textbox", name: "Пароль shadow", ref: "e3", text: password },
      { role: "button", name: "Открыть [ref=e4]", ref: "e4" },
    ];
    const originalJson = page.ariaSnapshotJSON.getMockImplementation()!;
    page.ariaSnapshotJSON.mockImplementation(async () => {
      await originalJson();
      return json();
    });
    locator.fill.mockImplementation(async (value) => {
      password = value;
    });
    const runtime = await open();
    const first = await runtime.snapshot(12, new AbortController().signal);
    expect(first.tree).not.toContain("p@ss");
    expect(first.tree).not.toContain("quoted");
    expect(first.tree).toContain("Открыть [ref=e4]");
    for (const ref of ["e1", "f1e1", "e3"])
      expect(
        (
          await runtime.inspect(
            first.snapshotId,
            ref,
            new AbortController().signal,
          )
        ).aria,
      ).not.toContain("p@ss");
    const next = await runtime.fill(
      first.snapshotId,
      "f1e1",
      'new: "escaped" \\ password',
      new AbortController().signal,
    );
    expect(next.tree).not.toContain("escaped");
    expect(next.tree).toContain("[ref=f1e1]");
    expect(next.tree).toContain("[ref=e3]");
    expect(attributes).toEqual([
      { name: "type", value: "password" },
      { name: "value", value: 'p@ss: "quoted" \\ slash [ref=e4]' },
    ]);
    const refValue = await runtime.fill(
      next.snapshotId,
      "e1",
      "e4",
      new AbortController().signal,
    );
    expect(refValue.tree).toContain('button "Открыть [ref=e4]" [ref=e4]');
    expect(refValue.tree).not.toContain('[ref=e1]: "e4"');
    expect(
      (
        await runtime.click(
          refValue.snapshotId,
          "e4",
          new AbortController().signal,
        )
      ).snapshotId,
    ).not.toBe(refValue.snapshotId);
  });

  it.each(["textbox", "button", "heading", "generic"])(
    "скрывает значение password-поля без ref с ролью %s",
    async (role) => {
      const { page, locator, main, child } = fixture();
      main.evaluate.mockResolvedValue([
        'private "value" \\ escaped',
        "shadow-private-value",
      ]);
      child.evaluate.mockResolvedValue(["iframe-private-value"]);
      locator.evaluate.mockImplementation(async (fn) =>
        fn({ tagName: "DIV", getAttribute: () => null }),
      );
      const originalJson = page.ariaSnapshotJSON.getMockImplementation()!;
      page.ariaSnapshotJSON.mockImplementation(async () => {
        await originalJson();
        return [
          {
            role,
            name: "Недоступное поле",
            text: 'private "value" \\ escaped',
          },
          {
            role: "iframe",
            ref: "e2",
            children: [
              { role, name: "Поле iframe", text: "iframe-private-value" },
            ],
          },
          {
            role,
            name: "Поле shadow",
            children: [
              "shadow-private-value",
              { role: "button", name: "Продолжить", ref: "e1" },
            ],
          },
          { role: "text", text: "Видимая инструкция" },
        ];
      });
      const runtime = await open();
      const snapshot = await runtime.snapshot(12, new AbortController().signal);
      expect(snapshot.tree).not.toMatch(/private|escaped/);
      expect(snapshot.tree).toContain("Недоступное поле");
      expect(snapshot.tree).toContain("Видимая инструкция");
      expect(snapshot.tree).toContain("[ref=e1]");
      const clicked = await runtime.click(
        snapshot.snapshotId,
        "e1",
        new AbortController().signal,
      );
      expect(clicked.tree).not.toMatch(/private|escaped/);
    },
  );

  it("скрывает значение password с ролью generic после переноса текста в узел родителя", async () => {
    const { page, locator, main } = fixture();
    main.evaluate.mockResolvedValue(["flattened-private-value"]);
    locator.evaluate.mockImplementation(async (fn) =>
      fn({ tagName: "DIV", getAttribute: () => null }),
    );
    const originalJson = page.ariaSnapshotJSON.getMockImplementation()!;
    page.ariaSnapshotJSON.mockImplementation(async () => {
      await originalJson();
      return [{ role: "generic", ref: "e1", text: "flattened-private-value" }];
    });
    const runtime = await open();
    const snapshot = await runtime.snapshot(12, new AbortController().signal);
    expect(snapshot.tree).not.toContain("flattened-private-value");
    expect(snapshot.tree).toContain("[ref=e1]");
  });

  it("сохраняет обычный текст body, div, абзаца и заголовка рядом с недоступным password-полем", async () => {
    const { page, locator, main, child } = fixture();
    locator.evaluate.mockImplementation(async (fn) =>
      fn({ tagName: "DIV", getAttribute: () => null }),
    );
    main.evaluate.mockResolvedValue(["hidden-password"]);
    child.evaluate.mockResolvedValue(["frame-password"]);
    const originalJson = page.ariaSnapshotJSON.getMockImplementation()!;
    page.ariaSnapshotJSON.mockImplementation(async () => {
      await originalJson();
      return [
        { role: "generic", ref: "e1", text: "Текст body" },
        { role: "generic", text: "Текст div" },
        { role: "paragraph", text: "Текст абзаца" },
        { role: "heading", name: "Заголовок", text: "Текст заголовка" },
        { role: "textbox", name: "Пароль", text: "hidden-password" },
        {
          role: "iframe",
          ref: "e2",
          children: [{ role: "textbox", text: "frame-password" }],
        },
      ];
    });
    const runtime = await open();
    const snapshot = await runtime.snapshot(12, new AbortController().signal);
    for (const text of [
      "Текст body",
      "Текст div",
      "Текст абзаца",
      "Текст заголовка",
    ])
      expect(snapshot.tree).toContain(text);
    expect(snapshot.tree).not.toMatch(/hidden-password|frame-password/);
  });

  it("выполняет сериализованный сбор паролей без helper-функций tsx в контексте страницы", async () => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        "--conditions=source",
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        String.raw`
      import assert from "node:assert/strict";
      import { EventEmitter } from "node:events";
      import { runInNewContext } from "node:vm";
      import { chromium } from "playwright-core";
      import { createRuntime } from "./runtime.ts";
      class Input { value = "private-fixture-value"; }
      const inputs = [new Input()];
      const execute = (fn, argument) => runInNewContext("(" + fn.toString() + ")(__argument)", {
        __argument: argument, HTMLInputElement: Input, document: { querySelectorAll: () => [] },
      });
      const frame = {
        name: () => "", url: () => "https://example.test", parentFrame: () => null,
        evaluate: async (fn) => execute(fn),
        locator: () => ({ evaluateAll: async (fn) => execute(fn, inputs) }),
      };
      const page = Object.assign(new EventEmitter(), {
        frames: () => [frame], url: frame.url, title: async () => "Тест",
        ariaSnapshotJSON: async () => [{ role: "textbox", name: "Пароль", text: inputs[0].value }],
      });
      chromium.connectOverCDP = async () => Object.assign(new EventEmitter(), {
        contexts: () => [{ pages: () => [page] }], close: async () => {},
      });
      const runtime = await createRuntime({
        target: { hostId: "host", instanceId: "instance", generation: "generation", tabId: "tab" },
        wsEndpoint: "ws://127.0.0.1:1/private", tempDir: "/test/browser-tools-worker", signal: new AbortController().signal,
      });
      try {
        const snapshot = await runtime.snapshot(12, new AbortController().signal);
        assert(!snapshot.tree.includes(inputs[0].value));
        assert(snapshot.tree.includes("Пароль"));
        process.stdout.write("serialized-boundary-ok");
      } finally { await runtime.close(); }
    `,
      ],
      { cwd: import.meta.dirname, timeout: 15_000 },
    );
    expect(stdout).toBe("serialized-boundary-ok");
  });
});
